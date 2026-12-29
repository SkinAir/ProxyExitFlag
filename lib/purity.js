import { fetchJsonWithTimeout, isPrivateOrLocalIP } from "./net-utils.js";

const IP_TYPE_LABELS_ZH = {
  isp: "住宅宽带",
  residential: "住宅宽带",
  wireless: "移动网络",
  mobile: "移动网络",
  hosting: "机房 / 非住宅",
  datacenter: "机房 / 非住宅",
  business: "商宽 / 企业",
  education: "教育网",
  government: "政府机构",
  infrastructure: "公共基础设施",
  vpn: "VPN 节点",
  proxy: "代理服务器",
  socks: "代理服务器",
  tor: "Tor 出口",
  "compromised server": "高危受控主机",
  "open proxy": "开放代理",
};

export function normalizeIpTypeLabel(rawKey, rawLabel = "") {
  const key = String(rawKey || "").trim().toLowerCase();
  if (IP_TYPE_LABELS_ZH[key]) return IP_TYPE_LABELS_ZH[key];
  if (rawLabel && String(rawLabel).trim()) return String(rawLabel).trim();
  return rawKey ? String(rawKey) : "未知类型";
}

export function classifyPurityLevel(purityScore) {
  if (typeof purityScore !== "number" || Number.isNaN(purityScore)) {
    return { level: "unknown", label: "未知" };
  }
  if (purityScore >= 80) return { level: "excellent", label: "极高纯净" };
  if (purityScore >= 60) return { level: "good", label: "较低风险" };
  if (purityScore >= 40) return { level: "moderate", label: "中等风险" };
  return { level: "high_risk", label: "高风险" };
}

function clampScore(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

// ---------- Pure Parsers (Zero Raw Payload Retention) ----------

export function parseIpPureComResponse(d, targetIp) {
  if (!d || !d.ip || typeof d.fraudScore !== "number") return null;
  // my.ippure.com/v1/info always inspects the caller's egress IP; ignore on IP mismatch
  if (targetIp && String(d.ip).trim().toLowerCase() !== String(targetIp).trim().toLowerCase()) {
    return null;
  }
  const fraudScore = clampScore(d.fraudScore);
  if (fraudScore === null) return null;
  const purityScore = 100 - fraudScore;

  const isResidential = typeof d.isResidential === "boolean" ? d.isResidential : null;
  const isBroadcast = typeof d.isBroadcast === "boolean" ? d.isBroadcast : null;

  return {
    providerKey: "ippure_com",
    providerName: "IPPure.com",
    ip: d.ip,
    purityScore,
    riskScore: fraudScore,
    rawHint: `IPPure.com 原始欺诈风险分 ${fraudScore}/100`,
    ipTypeKey: isResidential === true ? "residential" : isResidential === false ? "hosting" : "",
    ipTypeLabel: isResidential === true ? "住宅宽带" : isResidential === false ? "机房 / 非住宅" : "未知类型",
    isResidential,
    isProxy: null,
    isNative: isBroadcast === null ? null : !isBroadcast,
    subnetDevices: null,
    checkedCount: 0,
    hits: [],
    detailUrl: "https://ippure.com/",
  };
}

export function parseProxyCheckResponse(d, targetIp) {
  if (!d || (d.status !== "ok" && d.status !== "warning")) return null;
  const targetStr = String(targetIp || "").trim();
  const info =
    d[targetStr] ||
    d[targetStr.toLowerCase()] ||
    Object.entries(d).find(
      ([k, v]) =>
        k !== "status" &&
        k !== "node" &&
        k !== "query time" &&
        v &&
        typeof v === "object" &&
        ("risk" in v || "proxy" in v)
    )?.[1];
  if (!info || typeof info !== "object") return null;

  const risk = clampScore(info.risk);
  if (risk === null) return null;
  const purityScore = 100 - risk;

  const typeRaw = String(info.type || "").trim();
  const typeKey = typeRaw.toLowerCase();
  const isProxy = String(info.proxy || "").toLowerCase() === "yes" ||
    ["vpn", "tor", "socks", "open proxy", "compromised server"].includes(typeKey);

  let isResidential = null;
  if (typeKey === "residential" || typeKey === "wireless" || typeKey === "isp") {
    isResidential = true;
  } else if (
    isProxy ||
    typeKey === "hosting" ||
    typeKey === "datacenter" ||
    typeKey === "business"
  ) {
    isResidential = false;
  }

  const subnetDevices =
    info.devices && typeof info.devices.subnet === "number" ? info.devices.subnet : null;

  return {
    providerKey: "proxycheck",
    providerName: "proxycheck",
    ip: targetIp,
    purityScore,
    riskScore: risk,
    rawHint: `proxycheck.io 原始风险分 ${risk}/100 · 类型 ${typeRaw || "Unknown"}`,
    ipTypeKey: typeKey,
    ipTypeLabel: isProxy ? "代理 / VPN 节点" : normalizeIpTypeLabel(typeKey, typeRaw),
    isResidential,
    isProxy,
    isNative: null,
    subnetDevices,
    checkedCount: 0,
    hits: isProxy ? [{ source: `proxycheck (${typeRaw || "Proxy"})`, status: "hit" }] : [],
    detailUrl: `https://proxycheck.io/threats/${encodeURIComponent(targetIp)}`,
  };
}

export function parseIpPureIoResponse(d, targetIp) {
  if (!d || !d.ok || !d.purity) return null;
  const score = clampScore(d.purity.score);
  if (score === null) return null;

  const net = d.network || {};
  const checks = Array.isArray(d.purity.checks) ? d.purity.checks : [];
  let checkedCount = 0;
  const hits = [];

  for (const c of checks) {
    if (!c || !c.status) continue;
    const st = String(c.status).toLowerCase();
    if (st === "clear") {
      checkedCount++;
    } else if (st === "hit" || st === "listed" || st === "flagged") {
      checkedCount++;
      hits.push({ source: c.source || "unknown", status: st });
    }
  }

  const origin = String(net.origin || "").toLowerCase();
  const isNative = origin === "native" ? true : origin === "broadcast" ? false : null;
  const typeKey = String(net.typeKey || "").toLowerCase();
  const isResidential =
    typeKey === "isp" || typeKey === "residential" || typeKey === "mobile"
      ? true
      : typeKey === "hosting" || typeKey === "datacenter" || typeKey === "infrastructure"
        ? false
        : null;

  return {
    providerKey: "ippure_io",
    providerName: "IPPure.io",
    ip: d.ip || targetIp,
    purityScore: score,
    riskScore: 100 - score,
    rawHint: `IPPure.io 纯净度 ${score}/100（${checkedCount} 项风控检查）`,
    ipTypeKey: typeKey,
    ipTypeLabel: normalizeIpTypeLabel(typeKey, net.type),
    isResidential,
    isProxy: null,
    isNative,
    subnetDevices: null,
    checkedCount,
    hits,
    detailUrl: "https://ippure.io/",
  };
}

export function parseIpokResponse(d, targetIp) {
  if (!d || typeof d.risk !== "number") return null;
  const risk = clampScore(d.risk);
  if (risk === null) return null;
  const purityScore = 100 - risk;

  const rawContributors =
    d.riskBreakdown && Array.isArray(d.riskBreakdown.contributors)
      ? d.riskBreakdown.contributors
      : [];

  const contributors = rawContributors
    .filter((c) => c && c.source && typeof c.risk === "number")
    .map((c) => ({ source: c.source, risk: clampScore(c.risk) ?? 0 }));

  const typeKey = String(d.ipType || d.usageType || "").toLowerCase();
  const nativeStr = String(d.nativeType || "").toLowerCase();
  const isNative = nativeStr.includes("native")
    ? true
    : nativeStr.includes("broadcast")
      ? false
      : null;

  return {
    providerKey: "ipok",
    providerName: "IPOK 9源",
    ip: (d.geo && d.geo.ip) || targetIp,
    purityScore,
    riskScore: risk,
    rawHint: `IPOK.io 多库聚合风险分 ${risk}/100（${contributors.length} 源）`,
    ipTypeKey: typeKey,
    ipTypeLabel: normalizeIpTypeLabel(typeKey),
    isResidential:
      typeKey === "residential" || typeKey === "isp" || typeKey === "mobile"
        ? true
        : typeKey === "hosting" || typeKey === "datacenter"
          ? false
          : null,
    isProxy: null,
    isNative,
    subnetDevices: null,
    checkedCount: contributors.length,
    hits: contributors
      .filter((c) => c.risk >= 50)
      .map((c) => ({ source: `${c.source} (风险 ${c.risk})`, status: "hit" })),
    contributors,
    detailUrl: `https://ipok.io/?ip=${encodeURIComponent((d.geo && d.geo.ip) || targetIp || "")}`,
  };
}

/**
 * Authoritative multi-source aggregation:
 * - Score prioritizes IPPure.com + proxycheck.io (55% / 45% weighted when both present).
 * - IP type uses conservative judgment: any authoritative Hosting/Proxy flag prevents false "住宅" labeling.
 * - Keeps output compact (~250 bytes) for low memory footprint.
 */
export function aggregatePurityResults(ip, rawResults) {
  const sources = (rawResults || []).filter(Boolean);
  if (sources.length === 0) {
    return {
      status: "error",
      ip,
      purityScore: null,
      riskScore: null,
      level: "unknown",
      levelLabel: "检测失败",
      ipTypeLabel: "",
      isResidential: null,
      isProxy: false,
      isNative: null,
      subnetDevices: null,
      checkedCount: 0,
      hits: [],
      sources: [],
      contributors: [],
      checkedAt: Date.now(),
    };
  }

  const com = sources.find((s) => s.providerKey === "ippure_com");
  const pc = sources.find((s) => s.providerKey === "proxycheck");
  const ipok = sources.find((s) => s.providerKey === "ipok");
  const io = sources.find((s) => s.providerKey === "ippure_io");

  // 1. Authoritative score computation
  let riskScore;
  if (com && pc) {
    riskScore = Math.round(com.riskScore * 0.55 + pc.riskScore * 0.45);
  } else if (com) {
    riskScore = com.riskScore;
  } else if (pc) {
    riskScore = pc.riskScore;
  } else if (ipok) {
    riskScore = ipok.riskScore;
  } else {
    riskScore = io ? io.riskScore : sources[0].riskScore;
  }
  const purityScore = Math.max(0, Math.min(100, 100 - riskScore));
  const { level, label: levelLabel } = classifyPurityLevel(purityScore);

  // 2. Conservative IP type classification (authoritative sources take precedence)
  const isProxy = Boolean(pc && pc.isProxy === true);
  let isResidential = null;
  let ipTypeLabel = "未知类型";

  if (isProxy) {
    isResidential = false;
    ipTypeLabel = pc.ipTypeLabel || "代理 / VPN 节点";
  } else if ((com && com.isResidential === false) || (pc && pc.isResidential === false)) {
    isResidential = false;
    ipTypeLabel =
      pc && pc.ipTypeKey === "business"
        ? "商宽 / 非住宅"
        : "机房 / 非住宅";
  } else if ((com && com.isResidential === true) || (pc && pc.isResidential === true)) {
    isResidential = true;
    ipTypeLabel = pc && pc.ipTypeKey === "wireless" ? "移动网络" : "住宅宽带";
  } else {
    const fallbackType = ipok || io || sources[0];
    isResidential = fallbackType.isResidential;
    ipTypeLabel = fallbackType.ipTypeLabel || "未知类型";
  }

  // 3. Native vs Broadcast (prefer IPPure.com -> IPPure.io -> IPOK)
  const nativeSource =
    (com && typeof com.isNative === "boolean" && com) ||
    (io && typeof io.isNative === "boolean" && io) ||
    (ipok && typeof ipok.isNative === "boolean" && ipok) ||
    null;
  const isNative = nativeSource ? nativeSource.isNative : null;

  // 4. Subnet neighbors & blacklist hits
  const subnetDevices = pc && typeof pc.subnetDevices === "number" ? pc.subnetDevices : null;
  const checkedCount = io ? io.checkedCount : ipok ? ipok.checkedCount : 0;

  const hitSet = new Set();
  const hits = [];
  for (const s of [pc, io, ipok]) {
    if (!s || !Array.isArray(s.hits)) continue;
    for (const h of s.hits) {
      if (h && h.source && !hitSet.has(h.source)) {
        hitSet.add(h.source);
        hits.push(h.source);
      }
    }
  }

  // Order chips by authority: IPPure.com -> proxycheck -> IPOK -> IPPure.io
  const order = { ippure_com: 1, proxycheck: 2, ipok: 3, ippure_io: 4 };
  const sortedSources = [...sources].sort((a, b) => (order[a.providerKey] || 9) - (order[b.providerKey] || 9));

  return {
    status: "ok",
    ip,
    purityScore,
    riskScore,
    level,
    levelLabel,
    ipTypeLabel,
    isResidential,
    isProxy,
    isNative,
    subnetDevices,
    checkedCount,
    hits: hits.slice(0, 6),
    contributors: ipok ? (ipok.contributors || []).slice(0, 9) : [],
    sources: sortedSources.map((s) => ({
      providerKey: s.providerKey,
      providerName: s.providerName,
      purityScore: s.purityScore,
      riskScore: s.riskScore,
      level: classifyPurityLevel(s.purityScore).level,
      rawHint: s.rawHint,
      detailUrl: s.detailUrl,
    })),
    checkedAt: Date.now(),
  };
}

// ---------- Official Keyless Fetchers ----------

async function fetchIpPureCom(ip) {
  try {
    const d = await fetchJsonWithTimeout("https://my.ippure.com/v1/info", {}, 4200);
    return parseIpPureComResponse(d, ip);
  } catch {
    return null;
  }
}

async function fetchProxyCheck(ip) {
  try {
    const d = await fetchJsonWithTimeout(
      `https://proxycheck.io/v2/${encodeURIComponent(ip)}?vpn=1&asn=1&risk=1`,
      {},
      4500
    );
    return parseProxyCheckResponse(d, ip);
  } catch {
    return null;
  }
}

async function fetchIpPureIo(ip) {
  try {
    const d = await fetchJsonWithTimeout(
      `https://ippure.io/api/ip/${encodeURIComponent(ip)}`,
      {},
      5000
    );
    const parsed = parseIpPureIoResponse(d, ip);
    if (parsed) return parsed;
  } catch {
    // fallback to /api/me if exact IP matches current egress
  }
  try {
    const d = await fetchJsonWithTimeout("https://ippure.io/api/me", {}, 5000);
    if (d && d.ip && String(d.ip).trim().toLowerCase() === String(ip).trim().toLowerCase()) {
      return parseIpPureIoResponse(d, ip);
    }
  } catch {
    // ignore
  }
  return null;
}

async function fetchIpok(ip) {
  try {
    const d = await fetchJsonWithTimeout(
      `https://ipok.io/api/ip?ip=${encodeURIComponent(ip)}`,
      {},
      6500
    );
    return parseIpokResponse(d, ip);
  } catch {
    return null;
  }
}

/**
 * Checks IP purity via official, free, keyless JSON APIs.
 * providerMode:
 *  - "auto":           IPPure.com + proxycheck.io (falls back to IPPure.io if both unavailable)
 *  - "with_blacklist": IPPure.com + proxycheck.io + IPPure.io (adds 18-22 DNSBL/blacklist hits)
 *  - "ippure_com" | "proxycheck" | "ippure_io": single selected source
 * deepVerify = true: also queries IPOK.io (9-source aggregator) on demand.
 */
export async function checkIpPurity(ip, providerMode = "auto", { deepVerify = false } = {}) {
  if (!ip || isPrivateOrLocalIP(ip)) {
    return {
      status: "unsupported",
      ip: ip || "",
      level: "unknown",
      levelLabel: "内网地址",
      sources: [],
      hits: [],
      contributors: [],
      checkedAt: Date.now(),
    };
  }

  const mode = providerMode || "auto";

  if (deepVerify) {
    const settled = await Promise.allSettled([
      fetchIpPureCom(ip),
      fetchProxyCheck(ip),
      fetchIpok(ip),
      fetchIpPureIo(ip),
    ]);
    return aggregatePurityResults(
      ip,
      settled.map((r) => (r.status === "fulfilled" ? r.value : null))
    );
  }

  if (mode === "ippure_com") {
    return aggregatePurityResults(ip, [await fetchIpPureCom(ip)]);
  }
  if (mode === "proxycheck") {
    return aggregatePurityResults(ip, [await fetchProxyCheck(ip)]);
  }
  if (mode === "ippure_io") {
    return aggregatePurityResults(ip, [await fetchIpPureIo(ip)]);
  }
  if (mode === "with_blacklist") {
    const settled = await Promise.allSettled([
      fetchIpPureCom(ip),
      fetchProxyCheck(ip),
      fetchIpPureIo(ip),
    ]);
    return aggregatePurityResults(
      ip,
      settled.map((r) => (r.status === "fulfilled" ? r.value : null))
    );
  }

  // Default "auto": lean & authoritative IPPure.com + proxycheck.io; fallback to IPPure.io only if both fail
  const settled = await Promise.allSettled([fetchIpPureCom(ip), fetchProxyCheck(ip)]);
  const results = settled.map((r) => (r.status === "fulfilled" ? r.value : null)).filter(Boolean);
  if (results.length > 0) {
    return aggregatePurityResults(ip, results);
  }
  return aggregatePurityResults(ip, [await fetchIpPureIo(ip)]);
}
