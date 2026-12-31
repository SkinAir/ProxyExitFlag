import { autoDiscoverClashController, fetchClashSnapshot, testClashController } from "./lib/clash-api.js";
import { BUNDLED_FLAGS, getFlagIconPath } from "./lib/countries.js";
import { extractHostname, isLocalHostname, isPrivateOrLocalIP, parseUrlSafe } from "./lib/net-utils.js";
import { probeDualExits, queryDnsRecords, queryGeoIp } from "./lib/probes.js";
import { describeChromeProxyForUrl, normalizeProxyConfig } from "./lib/proxy-matcher.js";
import { checkIpPurity } from "./lib/purity.js";
import { resolveTabRoute } from "./lib/route-engine.js";
import { findUserOverride, normalizeOverridePattern } from "./lib/split-rules.js";
import { applyWebRtcPolicy, normalizeWebRtcPolicy, readWebRtcStatus } from "./lib/webrtc.js";

const ALARM_NAME = "proxy-exit-flag-refresh";
const TARGET_CACHE_TTL_MS = 10 * 60 * 1000;
const PURITY_CACHE_TTL_MS = 30 * 60 * 1000;
const CLASH_CACHE_TTL_MS = 2500;
const FOCUS_REFRESH_MIN_AGE_MS = 8000;
const NAV_REFRESH_MIN_AGE_MS = 15000;
const OFFSCREEN_IDLE_CLOSE_MS = 12000;

const MAX_TARGET_CACHE = 40;
const MAX_PURITY_CACHE = 16;
const MAX_TAB_PEERS = 50;
const MAX_PAC_CACHE = 40;

const DEFAULT_SETTINGS = {
  autoRefreshSeconds: 30,
  showRouteBadge: false,
  purityEnabled: true,
  purityProvider: "auto",
  pinTargetServerExpanded: false,
  webrtcPolicy: "off",
  clashEnabled: false,
  clashControllerUrl: "http://127.0.0.1:9090",
  clashSecret: "",
  domainOverrides: {},
};

let probeGeneration = 0;
let proxyChangeDebounceTimer = null;
let offscreenIdleTimer = null;
let inflightProbePromise = null;
let inflightClashPromise = null;
let creatingOffscreenPromise = null;

let memSettings = null;
let memProxyConfig = null;
let memProbeState = null;
let memClashSnapshot = null;
let sessionRestored = false;

const tabPeerMap = new Map();       // tabId -> { hostname, ip, ts }
const targetCache = new Map();      // hostname -> { data, ts }
const pendingTargetLookups = new Map();
const purityCache = new Map();      // `${ip}#${provider}` -> { data, ts }
const pendingPurityLookups = new Map();
const pacEvalCache = new Map();     // hostname -> pacResult string

function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
}

// ---------- Settings & Session Persistence ----------

async function loadSettings() {
  if (memSettings) return memSettings;
  try {
    const res = await chrome.storage.local.get("settings");
    memSettings = { ...DEFAULT_SETTINGS, ...(res.settings || {}) };
    if (!memSettings.domainOverrides || typeof memSettings.domainOverrides !== "object") {
      memSettings.domainOverrides = {};
    }
  } catch {
    memSettings = { ...DEFAULT_SETTINGS };
  }
  return memSettings;
}

async function saveSettings(partial) {
  const current = await loadSettings();
  const next = {
    ...current,
    ...partial,
    domainOverrides:
      partial && partial.domainOverrides !== undefined
        ? partial.domainOverrides
        : current.domainOverrides,
  };
  memSettings = next;
  await chrome.storage.local.set({ settings: next });
  await syncRefreshAlarm(next);
  return next;
}

async function restoreSessionState() {
  if (sessionRestored) return;
  sessionRestored = true;
  try {
    const data = await chrome.storage.session.get(["probeState", "tabPeers", "purityCache"]);
    if (data.probeState && !memProbeState) {
      memProbeState = data.probeState;
    }
    if (data.tabPeers && typeof data.tabPeers === "object") {
      for (const [k, v] of Object.entries(data.tabPeers)) {
        const id = Number(k);
        if (Number.isInteger(id) && !tabPeerMap.has(id)) {
          setBoundedMap(tabPeerMap, id, v, MAX_TAB_PEERS);
        }
      }
    }
    if (data.purityCache && typeof data.purityCache === "object") {
      const now = Date.now();
      for (const [k, v] of Object.entries(data.purityCache)) {
        if (v && v.ts && now - v.ts < PURITY_CACHE_TTL_MS && !purityCache.has(k)) {
          setBoundedMap(purityCache, k, v, MAX_PURITY_CACHE);
        }
      }
    }
  } catch {
    // storage.session unavailable
  }
}

async function persistPurityCache() {
  try {
    const entries = Array.from(purityCache.entries())
      .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
      .slice(0, MAX_PURITY_CACHE);
    await chrome.storage.session.set({ purityCache: Object.fromEntries(entries) });
  } catch {
    // ignore
  }
}

async function getIpPurityReport(ip, { force = false, deepVerify = false } = {}) {
  await restoreSessionState();
  const settings = await loadSettings();
  if (!settings.purityEnabled) {
    return { status: "disabled", ip: ip || "" };
  }
  if (!ip) {
    return { status: "unsupported", ip: "" };
  }

  const rawProvider = settings.purityProvider || "auto";
  const provider =
    rawProvider === "all" ? "with_blacklist" : rawProvider === "ipok" ? "auto" : rawProvider;
  const cacheKey = deepVerify ? `${ip}#deep` : `${ip}#${provider}`;

  if (!force) {
    const cached = purityCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < PURITY_CACHE_TTL_MS) {
      return { ...cached.data, fromCache: true, deepVerify };
    }
  }

  const inflightKey = force ? `${cacheKey}#force` : cacheKey;
  if (pendingPurityLookups.has(inflightKey)) {
    return pendingPurityLookups.get(inflightKey);
  }

  const promise = (async () => {
    const report = await checkIpPurity(ip, provider, { deepVerify });
    if (report && report.status === "ok") {
      setBoundedMap(purityCache, cacheKey, { data: report, ts: Date.now() }, MAX_PURITY_CACHE);
      persistPurityCache();
    }
    return { ...report, fromCache: false, deepVerify };
  })();

  pendingPurityLookups.set(inflightKey, promise);
  try {
    return await promise;
  } finally {
    pendingPurityLookups.delete(inflightKey);
  }
}

async function persistSessionProbe(probeState) {
  try {
    await chrome.storage.session.set({ probeState });
  } catch {
    // ignore
  }
}

async function persistTabPeers() {
  try {
    const obj = {};
    for (const [k, v] of tabPeerMap.entries()) {
      obj[String(k)] = v;
    }
    await chrome.storage.session.set({ tabPeers: obj });
  } catch {
    // ignore
  }
}

// ---------- Proxy Config & PAC Evaluation ----------

async function readProxyConfig(force = false) {
  if (!force && memProxyConfig) return memProxyConfig;
  const raw = await chrome.proxy.settings.get({ incognito: false });
  memProxyConfig = normalizeProxyConfig(raw);
  if (memProxyConfig.mode !== "pac_script") {
    pacEvalCache.clear();
    closeOffscreenDocument();
  }
  return memProxyConfig;
}

async function closeOffscreenDocument() {
  if (offscreenIdleTimer) {
    clearTimeout(offscreenIdleTimer);
    offscreenIdleTimer = null;
  }
  if (!chrome.offscreen || typeof chrome.offscreen.closeDocument !== "function") return;
  try {
    if (typeof chrome.runtime.getContexts === "function") {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"],
      });
      if (contexts.length === 0) return;
    }
    await chrome.offscreen.closeDocument();
  } catch {
    // ignore if already closed
  }
}

function scheduleOffscreenIdleClose() {
  if (offscreenIdleTimer) clearTimeout(offscreenIdleTimer);
  offscreenIdleTimer = setTimeout(() => {
    offscreenIdleTimer = null;
    closeOffscreenDocument();
  }, OFFSCREEN_IDLE_CLOSE_MS);
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen) return false;
  if (typeof chrome.runtime.getContexts === "function") {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
    });
    if (contexts.length > 0) return true;
  }

  if (creatingOffscreenPromise) {
    await creatingOffscreenPromise;
    return true;
  }

  creatingOffscreenPromise = chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      reasons: ["IFRAME_SCRIPTING"],
      justification: "Evaluate Chrome active PAC script inside an isolated sandbox iframe for accurate per-tab route detection",
    })
    .catch((err) => {
      // Ignore if already created concurrently
      if (!String(err && err.message).includes("Only a single offscreen")) {
        throw err;
      }
    })
    .finally(() => {
      creatingOffscreenPromise = null;
    });

  try {
    await creatingOffscreenPromise;
    return true;
  } catch {
    return false;
  }
}

async function evaluatePacForUrl(proxyConfig, url, hostname) {
  if (!proxyConfig || proxyConfig.mode !== "pac_script") return null;

  const parsedUrl = parseUrlSafe(url);
  const cacheKey = parsedUrl ? parsedUrl.origin : hostname;
  if (cacheKey && pacEvalCache.has(cacheKey)) {
    return pacEvalCache.get(cacheKey);
  }

  // Only evaluate locally configured inline pacScript.data inside the isolated MV3 sandbox.
  // Never fetch remote PAC URLs (complies strictly with Chrome Web Store MV3 policies);
  // remote PAC URLs automatically fall back to webRequest peer + dual-probe detection.
  const pacData = proxyConfig.pacData || "";
  if (!pacData) return null;

  const ready = await ensureOffscreenDocument();
  if (!ready) return null;

  try {
    const resp = await chrome.runtime.sendMessage({
      target: "offscreen",
      type: "EVAL_PAC",
      pacData,
      url,
      host: hostname,
    });
    scheduleOffscreenIdleClose();
    if (resp && resp.ok && typeof resp.result === "string") {
      if (cacheKey) setBoundedMap(pacEvalCache, cacheKey, resp.result, MAX_PAC_CACHE);
      return resp.result;
    }
  } catch {
    scheduleOffscreenIdleClose();
  }
  return null;
}

// ---------- Dual Exit Probe Management ----------

async function getProbeState({ force = false, maxAgeMs = null } = {}) {
  await restoreSessionState();
  const settings = await loadSettings();
  const effectiveMaxAge =
    maxAgeMs !== null
      ? maxAgeMs
      : settings.autoRefreshSeconds > 0
        ? settings.autoRefreshSeconds * 1000
        : 5 * 60 * 1000;

  if (!force && memProbeState && Date.now() - memProbeState.updatedAt < effectiveMaxAge) {
    return memProbeState;
  }

  if (inflightProbePromise && !force) {
    return inflightProbePromise;
  }

  const gen = ++probeGeneration;
  const run = (async () => {
    const fresh = await probeDualExits();
    if (gen === probeGeneration) {
      memProbeState = fresh;
      await persistSessionProbe(fresh);
    }
    return memProbeState || fresh;
  })();

  inflightProbePromise = run;
  try {
    return await run;
  } finally {
    if (inflightProbePromise === run) {
      inflightProbePromise = null;
    }
  }
}

async function getClashState(settings, force = false) {
  if (!settings || !settings.clashEnabled || !settings.clashControllerUrl) {
    return null;
  }
  if (!force && memClashSnapshot && Date.now() - memClashSnapshot.fetchedAt < CLASH_CACHE_TTL_MS) {
    return memClashSnapshot;
  }
  if (inflightClashPromise && !force) {
    return inflightClashPromise;
  }

  const run = fetchClashSnapshot(settings.clashControllerUrl, settings.clashSecret)
    .then((snap) => {
      if (snap) memClashSnapshot = snap;
      return snap;
    })
    .catch(() => null);

  inflightClashPromise = run;
  try {
    return await run;
  } finally {
    if (inflightClashPromise === run) {
      inflightClashPromise = null;
    }
  }
}

// ---------- Target Server DNS + GeoIP (for Split GeoIP + Secondary Card) ----------

async function resolveTargetInfo(hostname, observedPeerIp = null, { force = false, isProxied = false } = {}) {
  if (!hostname || isLocalHostname(hostname)) {
    return null;
  }

  if (!force) {
    const cached = targetCache.get(hostname);
    if (cached && Date.now() - cached.ts < TARGET_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const key = force ? `${hostname}#force` : hostname;
  if (pendingTargetLookups.has(key)) {
    return pendingTargetLookups.get(key);
  }

  const promise = (async () => {
    const dns = await queryDnsRecords(hostname);
    // When traffic is proxied (especially via a remote public proxy like proxy.example.com:3188),
    // webRequest.details.ip is the proxy server's IP, NOT the target website's server IP!
    const validPeerIp =
      !isProxied && observedPeerIp && !isPrivateOrLocalIP(observedPeerIp)
        ? observedPeerIp
        : null;
    const ipv4 = [...dns.ipv4];
    const ipv6 = [...dns.ipv6];

    if (validPeerIp) {
      if (validPeerIp.includes(":") && !ipv6.includes(validPeerIp)) {
        ipv6.unshift(validPeerIp);
      } else if (!validPeerIp.includes(":") && !ipv4.includes(validPeerIp)) {
        ipv4.unshift(validPeerIp);
      }
    }

    const primaryIp = validPeerIp || ipv4[0] || ipv6[0] || null;
    const geo = primaryIp ? await queryGeoIp(primaryIp) : { countryCode: "UNKNOWN", countryName: "未知地区" };

    const info = {
      hostname,
      primaryIp,
      ipv4,
      ipv6,
      cnames: dns.cnames,
      dnsProvider: dns.dnsProvider,
      geo,
      updatedAt: Date.now(),
    };

    if (primaryIp && geo.countryCode !== "UNKNOWN") {
      setBoundedMap(targetCache, hostname, { data: info, ts: Date.now() }, MAX_TARGET_CACHE);
    }
    return info;
  })();

  pendingTargetLookups.set(key, promise);
  try {
    return await promise;
  } finally {
    pendingTargetLookups.delete(key);
  }
}

// ---------- Toolbar Icon Rendering ----------

function drawFallbackCodeIcon(code) {
  const size = 64;
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = "#1d4ed8";
  ctx.beginPath();
  ctx.roundRect(2, 9, 60, 46, 7);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 28px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(code.slice(0, 2).toUpperCase(), 32, 33);

  return ctx.getImageData(0, 0, size, size);
}

async function setDefaultTabIcon(tabId, title = "代理出口国旗 · ProxyExitFlag") {
  try {
    await chrome.action.setIcon({
      tabId,
      path: {
        16: "icons/icon16.png",
        32: "icons/icon32.png",
        48: "icons/icon48.png",
        128: "icons/icon128.png",
      },
    });
    await chrome.action.setBadgeText({ tabId, text: "" });
    await chrome.action.setTitle({ tabId, title });
  } catch {
    // tab closed
  }
}

async function applyTabActionVisual(tabId, result, settings) {
  if (!result || result.status === "unsupported") {
    await setDefaultTabIcon(tabId, "代理出口国旗（当前页面非网页）");
    return;
  }

  const exit = result.exit || {};
  const code = String(exit.countryCode || "UNKNOWN").toLowerCase();

  const locParts = [exit.countryName || "未知地区"];
  if (exit.city && exit.city !== exit.countryName) locParts.push(exit.city);
  else if (exit.region && exit.region !== exit.countryName) locParts.push(exit.region);

  const titleLines = [
    `出站出口：${locParts.join(" · ")}${exit.countryCode && exit.countryCode !== "UNKNOWN" ? ` (${exit.countryCode})` : ""}`,
    exit.ip ? `出口 IP：${exit.ip}` : result.nodeName ? `分流节点：${result.nodeName}` : "出口 IP：未获取",
    `路由状态：${result.routeBadge}${result.proxyConfig && result.proxyConfig.primaryEndpoint ? ` (${result.proxyConfig.primaryEndpoint})` : ""}`,
    `当前域名：${result.hostname}`,
  ];

  try {
    if (code === "lan") {
      await chrome.action.setIcon({ tabId, path: { 64: "icons/flags/lan.png" } });
    } else if (BUNDLED_FLAGS.has(code)) {
      await chrome.action.setIcon({ tabId, path: { 64: getFlagIconPath(code) } });
    } else if (code !== "unknown" && /^[a-z]{2}$/.test(code)) {
      await chrome.action.setIcon({ tabId, imageData: { 64: drawFallbackCodeIcon(code) } });
    } else {
      await chrome.action.setIcon({ tabId, path: { 64: "icons/flags/unknown.png" } });
    }

    if (settings && settings.showRouteBadge) {
      let badgeText = "";
      let badgeColor = "#475569";
      if (result.routeKind === "direct") {
        badgeText = "D";
        badgeColor = "#059669";
      } else if (result.routeKind === "proxy") {
        badgeText = "P";
        badgeColor = "#2563eb";
      } else if (result.routeKind === "lan") {
        badgeText = "L";
        badgeColor = "#0d9488";
      }
      await chrome.action.setBadgeText({ tabId, text: badgeText });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor });
    } else {
      await chrome.action.setBadgeText({ tabId, text: "" });
    }

    await chrome.action.setTitle({ tabId, title: titleLines.join("\n") });
  } catch {
    // tab may have navigated or closed
  }
}

// ---------- Core Tab Update Pipeline ----------

async function computeTabRoute(tabId, url, { forceProbe = false, forceTarget = false, includeTarget = true, maxProbeAgeMs = null } = {}) {
  const urlObj = parseUrlSafe(url);
  const hostname = extractHostname(url);

  const [settings, proxyConfig] = await Promise.all([
    loadSettings(),
    readProxyConfig(forceProbe),
    restoreSessionState(),
  ]);

  if (!urlObj || !hostname) {
    const unsupported = resolveTabRoute({ url, proxyConfig, probeState: memProbeState, settings });
    await applyTabActionVisual(tabId, unsupported, settings);
    return unsupported;
  }

  const peerEntry = tabPeerMap.get(tabId);
  const observedPeerIp = peerEntry && peerEntry.hostname === hostname ? peerEntry.ip : null;

  // Run probe, PAC eval, and Clash snapshot concurrently
  const [probeState, pacEvalResult, clashSnapshot] = await Promise.all([
    getProbeState({ force: forceProbe, maxAgeMs: maxProbeAgeMs }),
    evaluatePacForUrl(proxyConfig, url, hostname),
    getClashState(settings, forceProbe),
  ]);

  // Determine whether Chrome is sending this tab through a proxy (including remote public domain proxies)
  const chromeRoutePreview = describeChromeProxyForUrl(proxyConfig, urlObj, pacEvalResult);
  const isProxied =
    chromeRoutePreview.chromeAction === "PROXY" ||
    chromeRoutePreview.chromeAction === "PAC_UNKNOWN" ||
    (chromeRoutePreview.chromeAction === "SYSTEM" && Boolean(observedPeerIp && isPrivateOrLocalIP(observedPeerIp)));

  // Need target server info if requested (popup) OR if split-tunnel classification may need server GeoIP
  let targetInfo = null;
  if (includeTarget || (probeState && probeState.isSplitTunnel && !isLocalHostname(hostname))) {
    targetInfo = await resolveTargetInfo(hostname, observedPeerIp, {
      force: forceTarget,
      isProxied,
    });
  }

  const result = resolveTabRoute({
    url,
    proxyConfig,
    pacEvalResult,
    observedPeerIp,
    probeState,
    clashSnapshot,
    targetInfo,
    settings,
  });

  // Ensure tab still matches hostname before updating toolbar icon
  try {
    const currentTab = await chrome.tabs.get(tabId);
    if (extractHostname(currentTab.url) === hostname) {
      await applyTabActionVisual(tabId, result, settings);
    }
  } catch {
    // tab closed
  }

  return result;
}

async function refreshActiveTabs({ forceProbe = false } = {}) {
  if (forceProbe) {
    await Promise.all([
      readProxyConfig(true),
      getProbeState({ force: true }),
    ]);
  }
  const activeTabs = await chrome.tabs.query({ active: true });
  await Promise.allSettled(
    activeTabs.map((tab) => {
      if (!tab || typeof tab.id !== "number") return null;
      return computeTabRoute(tab.id, tab.url || "", {
        forceProbe: false,
        includeTarget: false,
      });
    })
  );
}

// ---------- Alarm Setup ----------

async function syncRefreshAlarm(settings) {
  await chrome.alarms.clear(ALARM_NAME);
  if (settings && settings.autoRefreshSeconds > 0) {
    const periodInMinutes = Math.max(0.5, settings.autoRefreshSeconds / 60);
    chrome.alarms.create(ALARM_NAME, { periodInMinutes });
  }
}

// ---------- Event Listeners ----------

// 1. Instant reaction to Chrome proxy config changes
chrome.proxy.settings.onChange.addListener((details) => {
  memProxyConfig = normalizeProxyConfig(details);
  probeGeneration++;
  memProbeState = null;
  inflightProbePromise = null;
  pacEvalCache.clear();
  chrome.storage.session.remove("probeState").catch(() => {});
  if (memProxyConfig.mode !== "pac_script") {
    closeOffscreenDocument();
  }

  if (proxyChangeDebounceTimer) {
    clearTimeout(proxyChangeDebounceTimer);
  }
  proxyChangeDebounceTimer = setTimeout(() => {
    proxyChangeDebounceTimer = null;
    refreshActiveTabs({ forceProbe: true }).catch(() => {});
  }, 160);
});

// 2. Capture observed TCP peer IP for every main_frame navigation
chrome.webRequest.onResponseStarted.addListener(
  (details) => {
    if (details.tabId < 0 || details.type !== "main_frame") return;
    const hostname = extractHostname(details.url);
    if (!hostname) return;

    if (details.ip) {
      setBoundedMap(tabPeerMap, details.tabId, { hostname, ip: details.ip, ts: Date.now() }, MAX_TAB_PEERS);
      persistTabPeers();
    }

    computeTabRoute(details.tabId, details.url, {
      includeTarget: false,
      maxProbeAgeMs: NAV_REFRESH_MIN_AGE_MS,
    }).catch(() => {});
  },
  { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] }
);

// 3. Tab navigation & activation
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    computeTabRoute(tabId, changeInfo.url, { includeTarget: false }).catch(() => {});
  } else if (changeInfo.status === "complete" && tab && tab.url) {
    computeTabRoute(tabId, tab.url, { includeTarget: false }).catch(() => {});
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.url) {
      await computeTabRoute(tabId, tab.url, { includeTarget: false });
    }
  } catch {
    // ignore
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabPeerMap.delete(tabId)) {
    persistTabPeers();
  }
});

// 4. Refresh when returning to browser window (e.g. right after switching Clash node!)
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  await restoreSessionState();
  const stale = !memProbeState || Date.now() - memProbeState.updatedAt > FOCUS_REFRESH_MIN_AGE_MS;
  if (!stale) return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    if (tab && tab.url && parseUrlSafe(tab.url)) {
      await computeTabRoute(tab.id, tab.url, {
        forceProbe: true,
        includeTarget: false,
      });
    }
  } catch {
    // ignore
  }
});

// 5. Periodic background refresh
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  try {
    const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
    if (windows.length === 0) return;
    await refreshActiveTabs({ forceProbe: true });
  } catch {
    // ignore
  }
});

// 6. Lifecycle init
chrome.runtime.onInstalled.addListener(async () => {
  const settings = await loadSettings();
  if (settings.webrtcPolicy && settings.webrtcPolicy !== "off") {
    await applyWebRtcPolicy(settings.webrtcPolicy);
  }
  await syncRefreshAlarm(settings);
  await refreshActiveTabs({ forceProbe: true });
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await loadSettings();
  if (settings.webrtcPolicy && settings.webrtcPolicy !== "off") {
    await applyWebRtcPolicy(settings.webrtcPolicy);
  }
  await syncRefreshAlarm(settings);
  await refreshActiveTabs({ forceProbe: true });
});

// 7. Popup & UI Messaging
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type || message.target === "offscreen") return;

  (async () => {
    try {
      if (message.type === "GET_TAB_ROUTE" || message.type === "REFRESH_TAB_ROUTE") {
        const force = message.type === "REFRESH_TAB_ROUTE";
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab || typeof tab.id !== "number") {
          sendResponse({ status: "unsupported", message: "无法获取当前标签页信息" });
          return;
        }
        const result = await computeTabRoute(tab.id, tab.url || "", {
          forceProbe: force,
          forceTarget: force,
          includeTarget: true,
        });
        const settings = await loadSettings();
        const webrtcStatus = await readWebRtcStatus(settings.webrtcPolicy);
        sendResponse({ ...result, settings, webrtcStatus });
        return;
      }

      if (message.type === "GET_IP_PURITY") {
        const report = await getIpPurityReport(message.ip, {
          force: Boolean(message.force),
          deepVerify: Boolean(message.deepVerify),
        });
        sendResponse(report);
        return;
      }

      if (message.type === "SET_WEBRTC_POLICY") {
        const policy = normalizeWebRtcPolicy(message.policy);
        const next = await saveSettings({ webrtcPolicy: policy });
        const webrtcStatus = await applyWebRtcPolicy(policy);
        sendResponse({ ok: true, settings: next, webrtcStatus });
        return;
      }

      if (message.type === "GET_SETTINGS") {
        const settings = await loadSettings();
        const webrtcStatus = await readWebRtcStatus(settings.webrtcPolicy);
        sendResponse({ ok: true, settings, webrtcStatus });
        return;
      }

      if (message.type === "SAVE_SETTINGS") {
        const prev = await loadSettings();
        const patch = { ...(message.settings || {}) };
        if ("webrtcPolicy" in patch) {
          patch.webrtcPolicy = normalizeWebRtcPolicy(patch.webrtcPolicy);
        }
        const next = await saveSettings(patch);
        let webrtcStatus = null;
        if ("webrtcPolicy" in patch) {
          webrtcStatus = await applyWebRtcPolicy(next.webrtcPolicy);
        } else {
          webrtcStatus = await readWebRtcStatus(next.webrtcPolicy);
        }
        if (prev.purityProvider !== next.purityProvider) {
          purityCache.clear();
          chrome.storage.session.remove("purityCache").catch(() => {});
        }
        memClashSnapshot = null;
        const onlyUiOrPrivacyChanged =
          patch &&
          Object.keys(patch).every((k) => k === "pinTargetServerExpanded" || k === "webrtcPolicy");
        if (!onlyUiOrPrivacyChanged) {
          await refreshActiveTabs({ forceProbe: false });
        }
        sendResponse({ ok: true, settings: next, webrtcStatus });
        return;
      }

      if (message.type === "SET_DOMAIN_OVERRIDE") {
        const domain = normalizeOverridePattern(message.hostname);
        const mode = message.mode;
        const current = await loadSettings();
        const overrides = { ...(current.domainOverrides || {}) };
        if (!domain || mode === "auto" || !mode) {
          delete overrides[domain];
          const matchedParent = findUserOverride(domain, overrides);
          if (matchedParent) {
            delete overrides[matchedParent.domain];
          }
        } else if (mode === "direct" || mode === "proxy") {
          overrides[domain] = mode;
        }
        const next = await saveSettings({ domainOverrides: overrides });
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        let route = null;
        if (tab && typeof tab.id === "number") {
          route = await computeTabRoute(tab.id, tab.url || "", {
            forceProbe: false,
            includeTarget: true,
          });
        }
        sendResponse({ ok: true, settings: next, route });
        return;
      }

      if (message.type === "TEST_CLASH") {
        const res = await testClashController(message.controllerUrl, message.secret);
        sendResponse(res);
        return;
      }

      if (message.type === "DISCOVER_CLASH") {
        const found = await autoDiscoverClashController();
        sendResponse({ ok: Boolean(found), found });
        return;
      }
    } catch (err) {
      sendResponse({ status: "error", ok: false, message: err && err.message ? err.message : "操作失败" });
    }
  })();

  return true;
});
