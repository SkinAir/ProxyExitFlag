import { getFlagIconPath } from "./lib/countries.js";
import { normalizeOverridePattern } from "./lib/split-rules.js";

const mainView = document.getElementById("mainView");
const settingsView = document.getElementById("settingsView");

const exitFlagImg = document.getElementById("exitFlagImg");
const exitCountryName = document.getElementById("exitCountryName");
const exitCountryCode = document.getElementById("exitCountryCode");
const routeBadge = document.getElementById("routeBadge");
const exitLocationSub = document.getElementById("exitLocationSub");
const exitIpBar = document.getElementById("exitIpBar");
const exitIpText = document.getElementById("exitIpText");
const exitIpActions = document.getElementById("exitIpActions");

const refreshBtn = document.getElementById("refreshBtn");
const settingsBtn = document.getElementById("settingsBtn");
const backBtn = document.getElementById("backBtn");
const statusBox = document.getElementById("statusBox");
const contentArea = document.getElementById("contentArea");

const dualExitSection = document.getElementById("dualExitSection");
const proxyExitCard = document.getElementById("proxyExitCard");
const proxyExitFlag = document.getElementById("proxyExitFlag");
const proxyExitLoc = document.getElementById("proxyExitLoc");
const proxyExitIp = document.getElementById("proxyExitIp");
const proxyExitLatency = document.getElementById("proxyExitLatency");

const directExitCard = document.getElementById("directExitCard");
const directExitFlag = document.getElementById("directExitFlag");
const directExitLoc = document.getElementById("directExitLoc");
const directExitIp = document.getElementById("directExitIp");
const directExitLatency = document.getElementById("directExitLatency");

const unifiedBanner = document.getElementById("unifiedBanner");
const unifiedBannerText = document.getElementById("unifiedBannerText");

const purityCard = document.getElementById("purityCard");
const purityPercent = document.getElementById("purityPercent");
const purityGradePill = document.getElementById("purityGradePill");
const deepPurityBtn = document.getElementById("deepPurityBtn");
const recheckPurityBtn = document.getElementById("recheckPurityBtn");
const purityBarFill = document.getElementById("purityBarFill");
const purityTags = document.getElementById("purityTags");
const puritySources = document.getElementById("puritySources");
const purityHits = document.getElementById("purityHits");

const domainText = document.getElementById("domainText");
const routeReasonText = document.getElementById("routeReasonText");
const chromeProxyText = document.getElementById("chromeProxyText");
const tcpPeerText = document.getElementById("tcpPeerText");
const clashChainRow = document.getElementById("clashChainRow");
const clashChainText = document.getElementById("clashChainText");
const webrtcQuickBtn = document.getElementById("webrtcQuickBtn");
const overrideButtons = Array.from(document.querySelectorAll(".seg-btn[data-override]"));

const targetServerDetails = document.getElementById("targetServerDetails");
const pinTargetBtn = document.getElementById("pinTargetBtn");
const targetFlagImg = document.getElementById("targetFlagImg");
const targetSummaryText = document.getElementById("targetSummaryText");
const cnameBlock = document.getElementById("cnameBlock");
const cnameList = document.getElementById("cnameList");
const ipv4List = document.getElementById("ipv4List");
const ipv6List = document.getElementById("ipv6List");
const targetMetaText = document.getElementById("targetMetaText");

const probeSourceText = document.getElementById("probeSourceText");
const updatedAtText = document.getElementById("updatedAtText");

// Settings controls
const versionTag = document.getElementById("versionTag");
const clashEnabledInput = document.getElementById("clashEnabledInput");
const clashUrlInput = document.getElementById("clashUrlInput");
const clashSecretInput = document.getElementById("clashSecretInput");
const discoverClashBtn = document.getElementById("discoverClashBtn");
const testClashBtn = document.getElementById("testClashBtn");
const clashTestStatus = document.getElementById("clashTestStatus");
const autoRefreshSelect = document.getElementById("autoRefreshSelect");
const showBadgeInput = document.getElementById("showBadgeInput");
const purityEnabledInput = document.getElementById("purityEnabledInput");
const purityProviderSelect = document.getElementById("purityProviderSelect");
const webrtcPolicySelect = document.getElementById("webrtcPolicySelect");
const webrtcSettingHint = document.getElementById("webrtcSettingHint");
const newOverrideDomain = document.getElementById("newOverrideDomain");
const newOverrideMode = document.getElementById("newOverrideMode");
const addOverrideBtn = document.getElementById("addOverrideBtn");
const overrideList = document.getElementById("overrideList");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const saveStatus = document.getElementById("saveStatus");

let currentRouteData = null;
let currentSettings = null;
let currentWebRtcStatus = null;
let draftOverrides = {};
let purityRequestSeq = 0;

// ---------- Helpers ----------

function sendBgMessage(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ status: "error", ok: false, message: "后台服务暂未就绪，请点击刷新重试。" });
        return;
      }
      resolve(resp);
    });
  });
}

function buildPingUrl(target) {
  return target.includes(":") ? `https://ping6.ping.pe/${target}` : `https://ping.pe/${target}`;
}

function buildTcpUrl(target) {
  if (target.includes(":")) {
    const wrapped = target.startsWith("[") ? target : `[${target}]`;
    return `https://tcp6.ping.pe/${wrapped}:443`;
  }
  return `https://tcp.ping.pe/${target}:443`;
}

function createActionButtons(target, { includePingTcp = true } = {}) {
  const group = document.createElement("div");
  group.className = "action-group";

  if (includePingTcp) {
    const pingBtn = document.createElement("button");
    pingBtn.className = "action-btn ping-btn";
    pingBtn.textContent = "PING";
    pingBtn.title = `打开 ${buildPingUrl(target)}`;
    pingBtn.addEventListener("click", () => chrome.tabs.create({ url: buildPingUrl(target) }));

    const tcpBtn = document.createElement("button");
    tcpBtn.className = "action-btn tcp-btn";
    tcpBtn.textContent = "TCP";
    tcpBtn.title = `打开 ${buildTcpUrl(target)}`;
    tcpBtn.addEventListener("click", () => chrome.tabs.create({ url: buildTcpUrl(target) }));

    group.appendChild(pingBtn);
    group.appendChild(tcpBtn);
  }

  const copyBtn = document.createElement("button");
  copyBtn.className = "action-btn";
  copyBtn.textContent = "复制";
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(target);
      copyBtn.textContent = "已复制";
      copyBtn.classList.add("copied");
      setTimeout(() => {
        copyBtn.textContent = "复制";
        copyBtn.classList.remove("copied");
      }, 1100);
    } catch {
      copyBtn.textContent = "失败";
    }
  });

  group.appendChild(copyBtn);
  return group;
}

function formatLocationShort(exit) {
  if (!exit) return "未获取";
  const parts = [exit.countryName || "未知"];
  if (exit.city && exit.city !== exit.countryName) parts.push(exit.city);
  else if (exit.region && exit.region !== exit.countryName) parts.push(exit.region);
  return parts.join(" · ");
}

function formatTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return `更新于 ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function setLoading(loading) {
  refreshBtn.disabled = loading;
  refreshBtn.classList.toggle("spinning", loading);
  if (loading && !currentRouteData) {
    exitCountryName.textContent = "正在检测出口...";
    exitCountryCode.textContent = "";
    routeBadge.textContent = "";
    routeBadge.className = "route-pill";
    exitLocationSub.textContent = "正在并行探测代理与本地出口";
  }
}

// ---------- Purity Monitor Rendering ----------

function setPurityLoading(ip, deepVerify = false) {
  purityCard.classList.remove("hidden");
  recheckPurityBtn.disabled = true;
  deepPurityBtn.disabled = true;
  recheckPurityBtn.textContent = deepVerify ? "重测" : "检测中...";
  deepPurityBtn.textContent = deepVerify ? "核验中..." : "深度核验";
  purityPercent.textContent = "--";
  purityPercent.className = "purity-percent";
  purityGradePill.textContent = deepVerify ? "9源核验中..." : "检测中...";
  purityGradePill.className = "purity-pill";
  purityBarFill.style.width = "0%";
  purityBarFill.className = "purity-bar-fill";
  purityTags.innerHTML = "";
  const tip = document.createElement("span");
  tip.className = "p-tag";
  tip.textContent = deepVerify
    ? `正在对 ${ip} 执行多库交叉深度核验...`
    : `正在向权威免费源检测 ${ip} 的纯净度...`;
  purityTags.appendChild(tip);
  puritySources.innerHTML = "";
  purityHits.classList.add("hidden");
}

function renderPurityReport(report) {
  recheckPurityBtn.disabled = false;
  deepPurityBtn.disabled = false;
  recheckPurityBtn.textContent = "重测";
  deepPurityBtn.textContent = "深度核验";

  if (!report || report.status === "disabled" || report.status === "unsupported") {
    purityCard.classList.add("hidden");
    return;
  }

  purityCard.classList.remove("hidden");

  if (report.status !== "ok" || typeof report.purityScore !== "number") {
    purityPercent.textContent = "--";
    purityPercent.className = "purity-percent";
    purityGradePill.textContent = "暂不可用";
    purityGradePill.className = "purity-pill";
    purityBarFill.style.width = "0%";
    purityBarFill.className = "purity-bar-fill";
    purityTags.innerHTML = "";
    const errTag = document.createElement("span");
    errTag.className = "p-tag warn";
    errTag.textContent = "纯净度接口暂未响应，可点击右侧重测";
    purityTags.appendChild(errTag);
    puritySources.innerHTML = "";
    purityHits.classList.add("hidden");
    return;
  }

  const level = report.level || "unknown";
  purityPercent.textContent = `${report.purityScore}%`;
  purityPercent.className = `purity-percent ${level}`;
  purityGradePill.textContent = report.levelLabel || "";
  purityGradePill.className = `purity-pill ${level}`;

  purityBarFill.style.width = `${Math.max(4, report.purityScore)}%`;
  purityBarFill.className = `purity-bar-fill ${level}`;

  // Attribute tags
  purityTags.innerHTML = "";
  const addTag = (text, cls = "") => {
    const el = document.createElement("span");
    el.className = `p-tag ${cls}`.trim();
    el.textContent = text;
    purityTags.appendChild(el);
  };

  if (report.ipTypeLabel) {
    const typeCls = report.isProxy
      ? "danger"
      : report.isResidential === true
        ? "good"
        : report.isResidential === false
          ? "warn"
          : "";
    addTag(report.ipTypeLabel, typeCls);
  }
  if (report.isNative === true) {
    addTag("原生 IP", "info");
  } else if (report.isNative === false) {
    addTag("广播 IP", "warn");
  }
  if (typeof report.subnetDevices === "number") {
    if (report.subnetDevices === 0) {
      addTag("同段独享", "good");
    } else {
      addTag(`同段活跃 ${report.subnetDevices} 台`, report.subnetDevices >= 20 ? "warn" : "");
    }
  }
  if (report.checkedCount > 0) {
    const hitCount = Array.isArray(report.hits) ? report.hits.length : 0;
    const clearCount = Math.max(0, report.checkedCount - hitCount);
    if (hitCount === 0) {
      addTag(`风控库 ${clearCount}/${report.checkedCount} 通过`, "good");
    } else {
      addTag(`风控库 ${clearCount}/${report.checkedCount} 通过`, "warn");
    }
  }

  // Multi-source comparison chips (all unified to intuitive Purity %)
  puritySources.innerHTML = "";
  for (const s of report.sources || []) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "source-chip";
    chip.title = `${s.rawHint || s.providerName}（点击查看官网详情）`;

    const dot = document.createElement("span");
    dot.className = `src-dot ${s.level || ""}`;

    const nameEl = document.createElement("strong");
    nameEl.textContent = s.providerName;

    const pctEl = document.createElement("span");
    pctEl.textContent = `${s.purityScore}%`;

    chip.appendChild(dot);
    chip.appendChild(nameEl);
    chip.appendChild(pctEl);
    if (s.detailUrl) {
      chip.addEventListener("click", () => chrome.tabs.create({ url: s.detailUrl }));
    }
    puritySources.appendChild(chip);
  }

  // Flagged hits or IPOK multi-engine breakdown
  const hitNames = (report.hits || []).filter(Boolean);
  const contribList = (report.contributors || [])
    .slice(0, 6)
    .map((c) => `${c.source}:${100 - c.risk}%`);
  const detailLines = [];
  if (hitNames.length > 0) {
    detailLines.push(`风险命中：${hitNames.join("、")}`);
  }
  if (contribList.length > 0) {
    detailLines.push(`多库纯净度：${contribList.join(" · ")}`);
  }
  if (detailLines.length > 0) {
    purityHits.classList.remove("hidden");
    purityHits.textContent = detailLines.join(" ｜ ");
  } else {
    purityHits.classList.add("hidden");
  }
}

async function fetchAndRenderPurity(ip, { force = false, deepVerify = false } = {}) {
  if (!ip || (currentSettings && currentSettings.purityEnabled === false)) {
    purityCard.classList.add("hidden");
    return;
  }
  const reqId = ++purityRequestSeq;
  setPurityLoading(ip, deepVerify);
  const report = await sendBgMessage({ type: "GET_IP_PURITY", ip, force, deepVerify });
  if (reqId !== purityRequestSeq) return;
  renderPurityReport(report);
}

// ---------- Render Main Route View ----------

function renderIpItems(container, list, emptyText) {
  container.innerHTML = "";
  if (!list || list.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-tip";
    empty.textContent = emptyText;
    container.appendChild(empty);
    return;
  }
  for (const itemText of list) {
    const row = document.createElement("div");
    row.className = "ip-item";
    const span = document.createElement("span");
    span.className = "ip-text mono";
    span.textContent = itemText;
    row.appendChild(span);
    row.appendChild(createActionButtons(itemText, { includePingTcp: true }));
    container.appendChild(row);
  }
}

function renderDualExits(data) {
  const ps = data.probeState;
  const globalExit = ps && ps.globalExit;
  const domesticExit = ps && ps.domesticExit;

  if (ps && ps.isSplitTunnel && globalExit && domesticExit) {
    dualExitSection.classList.remove("hidden");
    unifiedBanner.classList.add("hidden");

    proxyExitFlag.src = getFlagIconPath(globalExit.countryCode);
    proxyExitLoc.textContent = formatLocationShort(globalExit);
    proxyExitIp.textContent = globalExit.ip || "-";
    proxyExitLatency.textContent = globalExit.latencyMs ? `${globalExit.latencyMs}ms` : "";

    directExitFlag.src = getFlagIconPath(domesticExit.countryCode);
    directExitLoc.textContent = formatLocationShort(domesticExit);
    directExitIp.textContent = domesticExit.ip || "-";
    directExitLatency.textContent = domesticExit.latencyMs ? `${domesticExit.latencyMs}ms` : "";

    proxyExitCard.classList.toggle("active-proxy", data.routeKind === "proxy");
    directExitCard.classList.toggle("active-direct", data.routeKind === "direct");
    return;
  }

  dualExitSection.classList.add("hidden");
  if (ps && (globalExit || domesticExit)) {
    unifiedBanner.classList.remove("hidden");
    if (globalExit && domesticExit && globalExit.ip === domesticExit.ip) {
      unifiedBannerText.textContent =
        data.routeKind === "proxy"
          ? `国内与海外探测均为 ${globalExit.ip}（全局代理模式）`
          : `国内与海外探测均为 ${globalExit.ip}（全流量统一出口）`;
    } else if (globalExit && !domesticExit) {
      unifiedBannerText.textContent = `仅海外出口探测成功 (${globalExit.provider})`;
    } else if (domesticExit && !globalExit) {
      unifiedBannerText.textContent = `仅本地直连探测成功 (${domesticExit.provider})`;
    }
  } else {
    unifiedBanner.classList.add("hidden");
  }
}

function syncPinTargetButton(pinned) {
  const isPinned = Boolean(pinned);
  pinTargetBtn.classList.toggle("pinned", isPinned);
  pinTargetBtn.setAttribute("aria-pressed", String(isPinned));
  pinTargetBtn.title = isPinned
    ? "已固定默认展开目标网站服务器（点击取消固定）"
    : "固定默认展开目标网站服务器";
}

function renderTargetServer(targetInfo) {
  if (!targetInfo) {
    targetServerDetails.classList.add("hidden");
    return;
  }
  targetServerDetails.classList.remove("hidden");
  const isPinned = Boolean(currentSettings && currentSettings.pinTargetServerExpanded);
  syncPinTargetButton(isPinned);
  if (isPinned) {
    targetServerDetails.open = true;
  }
  const geo = targetInfo.geo || {};
  targetFlagImg.src = getFlagIconPath(geo.countryCode);

  const summaryParts = [geo.countryName || "未知地区"];
  if (geo.countryCode && geo.countryCode !== "UNKNOWN") {
    summaryParts[0] += ` (${geo.countryCode})`;
  }
  if (targetInfo.primaryIp) {
    summaryParts.push(targetInfo.primaryIp);
  }
  targetSummaryText.textContent = summaryParts.join(" · ");

  if (targetInfo.cnames && targetInfo.cnames.length > 0) {
    cnameBlock.classList.remove("hidden");
    renderIpItems(cnameList, targetInfo.cnames, "");
  } else {
    cnameBlock.classList.add("hidden");
  }

  renderIpItems(ipv4List, targetInfo.ipv4, "无 IPv4 (A) 记录");
  renderIpItems(ipv6List, targetInfo.ipv6, "无 IPv6 (AAAA) 记录");

  const metaParts = [];
  if (geo.isp) metaParts.push(`运营商：${geo.isp}${geo.asn ? ` (${geo.asn})` : ""}`);
  if (targetInfo.dnsProvider) metaParts.push(`DNS：${targetInfo.dnsProvider}`);
  targetMetaText.textContent = metaParts.join(" · ");
}

function renderWebRtcStatus(status) {
  currentWebRtcStatus = status || null;
  if (!webrtcQuickBtn) return;

  if (!status || !status.available) {
    webrtcQuickBtn.textContent = "不可用";
    webrtcQuickBtn.className = "webrtc-chip";
    webrtcQuickBtn.disabled = true;
    webrtcQuickBtn.title = (status && status.statusHint) || "当前浏览器不支持 WebRTC 隐私策略 API";
    return;
  }

  webrtcQuickBtn.disabled = false;
  if (status.controlledByOther) {
    webrtcQuickBtn.textContent = status.shortLabel || "⚠ 被其他扩展接管";
    webrtcQuickBtn.className = "webrtc-chip warn";
    webrtcQuickBtn.title = status.statusHint || "当前正被其他 WebRTC 扩展接管";
  } else if (status.desiredPolicy && status.desiredPolicy !== "off" && status.controlledByThis) {
    webrtcQuickBtn.textContent = status.shortLabel || "已开启";
    webrtcQuickBtn.className = "webrtc-chip active";
    webrtcQuickBtn.title = `${status.statusHint}（点击关闭，或在设置中切换档位）`;
  } else if (status.externalPolicyActive) {
    webrtcQuickBtn.textContent = status.shortLabel || "外部生效中";
    webrtcQuickBtn.className = "webrtc-chip warn";
    webrtcQuickBtn.title = `${status.statusHint}（点击改由本扩展严格接管）`;
  } else {
    webrtcQuickBtn.textContent = "未开启 · 点击开启";
    webrtcQuickBtn.className = "webrtc-chip";
    webrtcQuickBtn.title = "点击一键开启严格 WebRTC 防 IP 泄漏（禁用非代理 UDP）";
  }

  if (webrtcSettingHint) {
    if (status.controlledByOther || status.externalPolicyActive) {
      webrtcSettingHint.textContent = status.statusHint;
      webrtcSettingHint.className = "hint-text warn";
    } else if (status.desiredPolicy && status.desiredPolicy !== "off" && status.controlledByThis) {
      webrtcSettingHint.textContent = `✓ ${status.statusHint}`;
      webrtcSettingHint.className = "hint-text ok";
    } else {
      webrtcSettingHint.textContent = "基于 Chromium 原生隐私策略，零常驻内存";
      webrtcSettingHint.className = "hint-text";
    }
  }
}

function renderRoute(data) {
  currentRouteData = data;
  if (data && data.settings) {
    currentSettings = data.settings;
  }
  if (data && data.webrtcStatus) {
    renderWebRtcStatus(data.webrtcStatus);
  }

  if (!data || data.status === "unsupported") {
    exitFlagImg.src = "icons/icon48.png";
    exitCountryName.textContent = "非网页标签页";
    exitCountryCode.textContent = "";
    routeBadge.textContent = "";
    routeBadge.className = "route-pill";
    exitLocationSub.textContent = "浏览器内置页面或本地文件";
    exitIpBar.classList.add("hidden");
    contentArea.classList.add("hidden");
    statusBox.classList.remove("hidden");
    statusBox.textContent = (data && data.message) || "当前标签页不是可识别的网站地址。";
    return;
  }

  statusBox.classList.add("hidden");
  contentArea.classList.remove("hidden");

  const exit = data.exit || {};
  exitFlagImg.src = getFlagIconPath(exit.countryCode);
  exitCountryName.textContent = exit.countryName || "未知地区";
  exitCountryCode.textContent =
    exit.countryCode && exit.countryCode !== "UNKNOWN" ? exit.countryCode : "";

  routeBadge.textContent = data.routeBadge || "";
  routeBadge.className = `route-pill ${data.routeKind || "unknown"}`;

  const subParts = [];
  if (exit.region && exit.region !== exit.countryName) subParts.push(exit.region);
  if (exit.city && exit.city !== exit.region && exit.city !== exit.countryName) subParts.push(exit.city);
  if (exit.isp) subParts.push(exit.isp);
  if (exit.asn) subParts.push(exit.asn);
  exitLocationSub.textContent = subParts.length > 0 ? subParts.join(" · ") : data.routeReason || "已识别出站出口";

  // Exit IP bar
  if (exit.ip && data.routeKind !== "lan") {
    exitIpBar.classList.remove("hidden");
    exitIpText.textContent = exit.ip;
    exitIpActions.innerHTML = "";
    exitIpActions.appendChild(createActionButtons(exit.ip, { includePingTcp: true }));
  } else {
    exitIpBar.classList.add("hidden");
  }

  renderDualExits(data);

  // Kick off async IP purity check for current exit IP (cached 30 min per IP)
  if (exit.ip && data.routeKind !== "lan" && (!currentSettings || currentSettings.purityEnabled !== false)) {
    fetchAndRenderPurity(exit.ip, { force: Boolean(data._forcePurity) });
  } else {
    purityCard.classList.add("hidden");
  }

  // Domain & inline override control
  domainText.textContent = data.hostname || "-";
  const activeMode = data.userOverride ? data.userOverride.mode : "auto";
  for (const btn of overrideButtons) {
    btn.classList.toggle("active", btn.dataset.override === activeMode);
    btn.disabled = data.routeKind === "lan";
  }

  routeReasonText.textContent = data.routeReason || "-";

  // Chrome proxy readout
  const pc = data.proxyConfig || {};
  const cr = data.chromeRoute || {};
  let proxySummary = pc.modeLabel || "系统代理";
  if (pc.mode === "fixed_servers" && pc.primaryEndpoint) {
    proxySummary = `${pc.modeLabel} · ${pc.primaryEndpoint}`;
  } else if (pc.mode === "pac_script") {
    proxySummary = cr.pacRaw ? `PAC · ${cr.pacRaw}` : "PAC 自动切换";
  }
  if (pc.controlledByExtension) {
    proxySummary += " (扩展接管)";
  }
  chromeProxyText.textContent = proxySummary;

  tcpPeerText.textContent = (data.peer && data.peer.label) || "未捕获";

  if (data.clashMatch && data.clashMatch.matched) {
    clashChainRow.classList.remove("hidden");
    const chainStr = (data.clashMatch.chains || []).join(" ← ");
    const ruleStr = data.clashMatch.rule
      ? `[${data.clashMatch.rule}${data.clashMatch.rulePayload ? `: ${data.clashMatch.rulePayload}` : ""}] `
      : "";
    clashChainText.textContent = `${ruleStr}${chainStr}`;
  } else {
    clashChainRow.classList.add("hidden");
  }

  renderTargetServer(data.targetInfo);

  // Footer
  const providers = [];
  if (data.probeState && data.probeState.globalExit && data.probeState.globalExit.provider) {
    providers.push(`海外:${data.probeState.globalExit.provider}`);
  }
  if (data.probeState && data.probeState.domesticExit && data.probeState.domesticExit.provider) {
    providers.push(`本地:${data.probeState.domesticExit.provider}`);
  }
  probeSourceText.textContent = providers.length > 0 ? `探测源：${providers.join(" / ")}` : "探测源：-";
  updatedAtText.textContent = formatTime(data.probeState ? data.probeState.updatedAt : data.updatedAt);
}

// ---------- Settings View ----------

function renderOverridesList() {
  overrideList.innerHTML = "";
  const entries = Object.entries(draftOverrides).sort((a, b) => a[0].localeCompare(b[0]));
  if (entries.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-tip";
    empty.textContent = "暂无自定义规则（也可在主页当前域名旁一键切换）";
    overrideList.appendChild(empty);
    return;
  }

  for (const [domain, mode] of entries) {
    const item = document.createElement("div");
    item.className = "override-item";

    const domSpan = document.createElement("span");
    domSpan.className = "mono";
    domSpan.textContent = domain;

    const right = document.createElement("div");
    right.className = "override-item-right";

    const badge = document.createElement("span");
    badge.className = `override-badge ${mode}`;
    badge.textContent = mode === "direct" ? "直连" : "代理";

    const del = document.createElement("button");
    del.className = "del-btn";
    del.textContent = "×";
    del.title = "删除规则";
    del.addEventListener("click", () => {
      delete draftOverrides[domain];
      renderOverridesList();
    });

    right.appendChild(badge);
    right.appendChild(del);
    item.appendChild(domSpan);
    item.appendChild(right);
    overrideList.appendChild(item);
  }
}

async function openSettings() {
  const res = await sendBgMessage({ type: "GET_SETTINGS" });
  const s = (res && res.settings) || currentSettings || {};
  currentSettings = s;

  clashEnabledInput.checked = Boolean(s.clashEnabled);
  clashUrlInput.value = s.clashControllerUrl || "http://127.0.0.1:9090";
  clashSecretInput.value = s.clashSecret || "";
  autoRefreshSelect.value = String(s.autoRefreshSeconds ?? 30);
  showBadgeInput.checked = Boolean(s.showRouteBadge);
  purityEnabledInput.checked = s.purityEnabled !== false;
  const savedProvider = s.purityProvider || "auto";
  purityProviderSelect.value =
    savedProvider === "all" ? "with_blacklist" : savedProvider === "ipok" ? "auto" : savedProvider;
  webrtcPolicySelect.value = s.webrtcPolicy || "off";
  if (res && res.webrtcStatus) {
    renderWebRtcStatus(res.webrtcStatus);
  }
  draftOverrides = { ...(s.domainOverrides || {}) };
  clashTestStatus.textContent = "";
  clashTestStatus.className = "test-status";
  saveStatus.textContent = "";
  renderOverridesList();

  mainView.classList.add("hidden");
  settingsView.classList.remove("hidden");
}

function closeSettings() {
  settingsView.classList.add("hidden");
  mainView.classList.remove("hidden");
}

// ---------- Event Wiring ----------

async function loadTabRoute(force = false) {
  setLoading(true);
  const res = await sendBgMessage({ type: force ? "REFRESH_TAB_ROUTE" : "GET_TAB_ROUTE" });
  setLoading(false);
  renderRoute(res ? { ...res, _forcePurity: force } : res);
}

refreshBtn.addEventListener("click", () => loadTabRoute(true));
pinTargetBtn.addEventListener("click", async (e) => {
  e.preventDefault();
  e.stopPropagation();
  const nextPinned = !(currentSettings && currentSettings.pinTargetServerExpanded);
  syncPinTargetButton(nextPinned);
  targetServerDetails.open = nextPinned;
  const res = await sendBgMessage({
    type: "SAVE_SETTINGS",
    settings: { pinTargetServerExpanded: nextPinned },
  });
  if (res && res.ok && res.settings) {
    currentSettings = res.settings;
  } else {
    currentSettings = { ...(currentSettings || {}), pinTargetServerExpanded: nextPinned };
  }
});
recheckPurityBtn.addEventListener("click", () => {
  const ip = currentRouteData && currentRouteData.exit && currentRouteData.exit.ip;
  if (ip) fetchAndRenderPurity(ip, { force: true, deepVerify: false });
});
deepPurityBtn.addEventListener("click", () => {
  const ip = currentRouteData && currentRouteData.exit && currentRouteData.exit.ip;
  if (ip) fetchAndRenderPurity(ip, { force: true, deepVerify: true });
});
webrtcQuickBtn.addEventListener("click", async () => {
  if (currentWebRtcStatus && currentWebRtcStatus.controlledByOther) {
    openSettings();
    return;
  }
  const active =
    currentWebRtcStatus &&
    currentWebRtcStatus.desiredPolicy &&
    currentWebRtcStatus.desiredPolicy !== "off" &&
    currentWebRtcStatus.controlledByThis;
  const nextPolicy = active ? "off" : "disable_non_proxied_udp";
  const res = await sendBgMessage({ type: "SET_WEBRTC_POLICY", policy: nextPolicy });
  if (res && res.ok) {
    if (res.settings) currentSettings = res.settings;
    if (res.webrtcStatus) renderWebRtcStatus(res.webrtcStatus);
  }
});
settingsBtn.addEventListener("click", () => openSettings());
backBtn.addEventListener("click", () => closeSettings());

for (const btn of overrideButtons) {
  btn.addEventListener("click", async () => {
    if (!currentRouteData || !currentRouteData.hostname) return;
    const mode = btn.dataset.override;
    const res = await sendBgMessage({
      type: "SET_DOMAIN_OVERRIDE",
      hostname: currentRouteData.hostname,
      mode,
    });
    if (res && res.ok && res.route) {
      renderRoute({ ...res.route, settings: res.settings });
    }
  });
}

discoverClashBtn.addEventListener("click", async () => {
  clashTestStatus.textContent = "正在探测本机常用端口...";
  clashTestStatus.className = "test-status";
  const res = await sendBgMessage({ type: "DISCOVER_CLASH" });
  if (res && res.ok && res.found) {
    clashUrlInput.value = res.found.url;
    clashTestStatus.textContent = `已发现 ${res.found.version} (${res.found.mode})`;
    clashTestStatus.className = "test-status ok";
  } else {
    clashTestStatus.textContent = "未发现免密本地控制器，请手动填写地址与密钥";
    clashTestStatus.className = "test-status err";
  }
});

testClashBtn.addEventListener("click", async () => {
  clashTestStatus.textContent = "测试中...";
  clashTestStatus.className = "test-status";
  const res = await sendBgMessage({
    type: "TEST_CLASH",
    controllerUrl: clashUrlInput.value.trim(),
    secret: clashSecretInput.value.trim(),
  });
  if (res && res.ok) {
    clashTestStatus.textContent = `连接成功 · ${res.version} (${res.mode} 模式)`;
    clashTestStatus.className = "test-status ok";
  } else {
    clashTestStatus.textContent = `连接失败：${(res && res.error) || "请检查地址或密钥"}`;
    clashTestStatus.className = "test-status err";
  }
});

addOverrideBtn.addEventListener("click", () => {
  const domain = normalizeOverridePattern(newOverrideDomain.value);
  if (!domain) return;
  draftOverrides[domain] = newOverrideMode.value;
  newOverrideDomain.value = "";
  renderOverridesList();
});

newOverrideDomain.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addOverrideBtn.click();
  }
});

saveSettingsBtn.addEventListener("click", async () => {
  const payload = {
    clashEnabled: clashEnabledInput.checked,
    clashControllerUrl: clashUrlInput.value.trim() || "http://127.0.0.1:9090",
    clashSecret: clashSecretInput.value.trim(),
    autoRefreshSeconds: Number(autoRefreshSelect.value),
    showRouteBadge: showBadgeInput.checked,
    purityEnabled: purityEnabledInput.checked,
    purityProvider: purityProviderSelect.value,
    webrtcPolicy: webrtcPolicySelect.value,
    domainOverrides: { ...draftOverrides },
  };
  const res = await sendBgMessage({ type: "SAVE_SETTINGS", settings: payload });
  if (res && res.ok) {
    currentSettings = res.settings;
    saveStatus.textContent = "已保存并应用";
    setTimeout(() => {
      closeSettings();
      loadTabRoute(false);
    }, 350);
  }
});

// Init
try {
  const manifest = chrome.runtime.getManifest();
  if (manifest && manifest.version) {
    versionTag.textContent = `v${manifest.version}`;
  }
} catch {
  // ignore
}

document.addEventListener("DOMContentLoaded", () => loadTabRoute(false));
