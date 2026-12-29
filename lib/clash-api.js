import { fetchJsonWithTimeout, stripBrackets } from "./net-utils.js";

function normalizeBaseUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function buildHeaders(secret) {
  const headers = { Accept: "application/json" };
  if (secret && String(secret).trim()) {
    headers.Authorization = `Bearer ${String(secret).trim()}`;
  }
  return headers;
}

export async function testClashController(controllerUrl, secret = "", timeoutMs = 2500) {
  const base = normalizeBaseUrl(controllerUrl);
  if (!base) {
    return { ok: false, error: "控制器地址为空" };
  }
  const headers = buildHeaders(secret);
  try {
    const [verRes, cfgRes] = await Promise.allSettled([
      fetchJsonWithTimeout(`${base}/version`, { headers }, timeoutMs),
      fetchJsonWithTimeout(`${base}/configs`, { headers }, timeoutMs),
    ]);

    if (cfgRes.status === "fulfilled" && cfgRes.value) {
      return {
        ok: true,
        controllerUrl: base,
        version: verRes.status === "fulfilled" && verRes.value ? verRes.value.version || "Clash/Mihomo" : "Clash/Mihomo",
        mode: cfgRes.value.mode || "rule",
      };
    }
    const reason =
      (cfgRes.status === "rejected" && cfgRes.reason && cfgRes.reason.message) ||
      (verRes.status === "rejected" && verRes.reason && verRes.reason.message) ||
      "连接失败";
    return { ok: false, error: reason };
  } catch (err) {
    return { ok: false, error: err.message || "连接失败" };
  }
}

export async function fetchClashSnapshot(controllerUrl, secret = "", timeoutMs = 2500) {
  const base = normalizeBaseUrl(controllerUrl);
  if (!base) return null;
  const headers = buildHeaders(secret);
  const [cfgRes, connRes] = await Promise.allSettled([
    fetchJsonWithTimeout(`${base}/configs`, { headers }, timeoutMs),
    fetchJsonWithTimeout(`${base}/connections`, { headers }, timeoutMs),
  ]);

  if (cfgRes.status !== "fulfilled" && connRes.status !== "fulfilled") {
    return null;
  }

  return {
    mode: cfgRes.status === "fulfilled" && cfgRes.value ? String(cfgRes.value.mode || "rule").toLowerCase() : null,
    connections:
      connRes.status === "fulfilled" && connRes.value && Array.isArray(connRes.value.connections)
        ? connRes.value.connections
        : [],
    fetchedAt: Date.now(),
  };
}

/**
 * Finds the best matching active Clash connection for a tab's hostname.
 * Clash chains are ordered [leafNode, ..., topRuleGroup], e.g. ["🇯🇵 日本 01", "Proxy"] or ["DIRECT"].
 */
export function findClashRouteForHost(connections, hostname) {
  if (!Array.isArray(connections) || !hostname) return null;
  const target = stripBrackets(hostname).toLowerCase();

  let exactMatch = null;
  let suffixMatch = null;

  for (const conn of connections) {
    if (!conn || !conn.metadata) continue;
    const metaHost = stripBrackets(conn.metadata.host || conn.metadata.destinationIP || "").toLowerCase();
    if (!metaHost) continue;

    const startTs = conn.start ? Date.parse(conn.start) || 0 : 0;

    if (metaHost === target) {
      if (!exactMatch || startTs >= exactMatch._ts) {
        exactMatch = { conn, _ts: startTs };
      }
    } else if (
      metaHost.endsWith(`.${target}`) ||
      target.endsWith(`.${metaHost}`)
    ) {
      if (!suffixMatch || startTs >= suffixMatch._ts) {
        suffixMatch = { conn, _ts: startTs };
      }
    }
  }

  const chosen = (exactMatch || suffixMatch)?.conn;
  if (!chosen) return null;

  const chains = Array.isArray(chosen.chains) ? chosen.chains : [];
  const leafNode = chains[0] || "";
  const groupNode = chains.length > 1 ? chains[chains.length - 1] : leafNode;
  const upperChains = chains.map((c) => String(c).toUpperCase());

  const isDirect = upperChains.includes("DIRECT");
  const isReject = upperChains.includes("REJECT") || upperChains.includes("REJECT-DROP");

  return {
    matched: true,
    host: chosen.metadata.host || target,
    destinationIP: chosen.metadata.destinationIP || "",
    chains,
    leafNode,
    groupNode,
    rule: chosen.rule || "",
    rulePayload: chosen.rulePayload || "",
    isDirect,
    isReject,
  };
}

export async function autoDiscoverClashController() {
  const candidates = [
    "http://127.0.0.1:9090",
    "http://127.0.0.1:9097",
    "http://127.0.0.1:9091",
    "http://127.0.0.1:6170",
  ];
  const results = await Promise.all(
    candidates.map((url) => testClashController(url, "", 1200).then((res) => ({ url, ...res })))
  );
  const found = results.find((r) => r.ok);
  return found || null;
}
