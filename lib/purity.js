import { fetchJsonWithTimeout, isPrivateOrLocalIP } from "./net-utils.js";

const IP_TYPE_LABELS_ZH = {
  isp: "住宅 / 宽带",
  residential: "住宅网络",
  mobile: "移动网络",
  hosting: "机房 / 数据中心",
  datacenter: "机房 / 数据中心",
  business: "企业宽带",
  education: "教育网",
  government: "政府机构",
  infrastructure: "公共基础设施",
  proxy: "代理服务器",
  vpn: "VPN 节点",
  tor: "Tor 出口",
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
  if (purityScore >= 85) return { level: "excellent", label: "极高纯净" };
  if (purityScore >= 65) return { level: "good", label: "较纯净" };
  if (purityScore >= 40) return { level: "moderate", label: "中等风险" };
  return { level: "high_risk", label: "高风险" };
}

function clampScore(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n)));
}

// ---------- Parser Helpers (pure, unit-testable) ----------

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
      hits.push({
        source: c.source || "unknown",
        dimension: c.dimension || "",
        status: st,
      });
    }
  }

  const origin = String(net.origin || "").toLowerCase();
  const isNative = origin === "native" ? true : origin === "broadcast" ? false : null;
  const typeKey = String(net.typeKey || "").toLowerCase();
  const isResidential = typeKey === "isp" || typeKey === "residential" || typeKey === "mobile"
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
    metricLabel: `纯净 ${score}/100`,
    ipTypeKey: typeKey,
    ipTypeLabel: normalizeIpTypeLabel(typeKey, net.type),
    isResidential,
    isNative,
    checkedCount,
    hits,
    detailUrl: "https://ippure.io/",
  };
}

export function parseIpPureComResponse(d, targetIp) {
  if (!d || !d.ip || typeof d.fraudScore !== "number") return null;
  // my.ippure.com/v1/info always inspects the caller's own egress IP; ignore if mismatched
  if (targetIp && String(d.ip).trim().toLowerCase() !== String(targetIp).trim().toLowerCase()) {
    return null;
  }
  const fraudScore = clampScore(d.fraudScore);
  if (fraudScore === null) return null;

  const isResidential = typeof d.isResidential === "boolean" ? d.isResidential : null;
  const isBroadcast = typeof d.isBroadcast === "boolean" ? d.isBroadcast : null;

  return {
    providerKey: "ippure_com",
    providerName: "IPPure.com",
    ip: d.ip,
    purityScore: 100 - fraudScore,
    riskScore: fraudScore,
    metricLabel: `风险 ${fraudScore}/100`,
    ipTypeKey: isResidential === true ? "residential" : isResidential === false ? "hosting" : "",
    ipTypeLabel: isResidential === true ? "住宅网络" : isResidential === false ? "机房 / 数据中心" : "未知类型",
    isResidential,
    isNative: isBroadcast === null ? null : !isBroadcast,
    checkedCount: 0,
    hits: [],
    detailUrl: "https://ippure.com/",
  };
}

export function parseIpokResponse(d, targetIp) {
  if (!d || typeof d.risk !== "number") return null;
  const risk = clampScore(d.risk);
  if (risk === null) return null;

  const rawContributors =
    d.riskBreakdown && Array.isArray(d.riskBreakdown.contributors)
      ? d.riskBreakdown.contributors
      : [];

  const contributors = rawContributors
    .filter((c) => c && c.source && typeof c.risk === "number")
    .map((c) => ({ source: c.source, risk: clampScore(c.risk) ?? 0 }));

  const hits = contributors
    .filter((c) => c.risk >= 50)
    .map((c) => ({ source: `${c.source} (${c.risk})`, dimension: "risk", status: "hit" }));

  const typeKey = String(d.ipType || d.usageType || "").toLowerCase();
  const nativeStr = String(d.nativeType || "").toLowerCase();
  const isNative = nativeStr.includes("native")
    ? true
    : nativeStr.includes("broadcast")
      ? false
      : null;

  return {
    providerKey: "ipok",
    providerName: "IPOK (9源)",
    ip: (d.geo && d.geo.ip) || targetIp,
    purityScore: 100 - risk,
    riskScore: risk,
    metricLabel: `风险 ${risk}/100`,
    ipTypeKey: typeKey,
    ipTypeLabel: normalizeIpTypeLabel(typeKey),
    isResidential: typeKey === "residential" || typeKey === "isp" || typeKey === "mobile"
      ? true
      : typeKey === "hosting" || typeKey === "datacenter"
        ? false
        : null,
    isNative,
    checkedCount: contributors.length,
    hits,
    contributors,
    detailUrl: `https://ipok.io/?ip=${encodeURIComponent((d.geo && d.geo.ip) || targetIp || "")}`,
  };
}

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
      isNative: null,
      checkedCount: 0,
      hits: [],
      sources: [],
      contributors: [],
      checkedAt: Date.now(),
    };
  }

  // Primary display score prefers ippure.io if available, else ipok, else ippure.com
  const primary =
    sources.find((s) => s.providerKey === "ippure_io") ||
    sources.find((s) => s.providerKey === "ipok") ||
    sources[0];

  const { level, label: levelLabel } = classifyPurityLevel(primary.purityScore);

  // Merge metadata preferring richest fields across sources
  const ipTypeSource =
    sources.find((s) => s.ipTypeLabel && s.ipTypeLabel !== "未知类型") || primary;
  const nativeSource = sources.find((s) => typeof s.isNative === "boolean") || primary;
  const resSource = sources.find((s) => typeof s.isResidential === "boolean") || primary;
  const ipokSource = sources.find((s) => s.providerKey === "ipok");
  const ioSource = sources.find((s) => s.providerKey === "ippure_io");

  const hits = ioSource ? ioSource.hits : primary.hits || [];
  const checkedCount = ioSource ? ioSource.checkedCount : primary.checkedCount || 0;

  return {
    status: "ok",
    ip,
    primaryProvider: primary.providerName,
    primaryDetailUrl: primary.detailUrl,
    purityScore: primary.purityScore,
    riskScore: primary.riskScore,
    level,
    levelLabel,
    ipTypeLabel: ipTypeSource.ipTypeLabel || "未知类型",
    isResidential: resSource.isResidential,
    isNative: nativeSource.isNative,
    checkedCount,
    hits,
    contributors: ipokSource ? ipokSource.contributors || [] : [],
    sources: sources.map((s) => ({
      providerKey: s.providerKey,
      providerName: s.providerName,
      purityScore: s.purityScore,
      riskScore: s.riskScore,
      metricLabel: s.metricLabel,
      detailUrl: s.detailUrl,
    })),
    checkedAt: Date.now(),
  };
}

// ---------- Live Network Fetchers ----------

async function fetchIpPureIo(ip) {
  try {
    const d = await fetchJsonWithTimeout(
      `https://ippure.io/api/ip/${encodeURIComponent(ip)}`,
      {},
      5500
    );
    const parsed = parseIpPureIoResponse(d, ip);
    if (parsed) return parsed;
  } catch {
    // fallback to /api/me if exact IP matches current egress
  }
  try {
    const d = await fetchJsonWithTimeout("https://ippure.io/api/me", {}, 5500);
    if (d && d.ip && String(d.ip).trim().toLowerCase() === String(ip).trim().toLowerCase()) {
      return parseIpPureIoResponse(d, ip);
    }
  } catch {
    // ignore
  }
  return null;
}

async function fetchIpPureCom(ip) {
  try {
    const d = await fetchJsonWithTimeout("https://my.ippure.com/v1/info", {}, 4500);
    return parseIpPureComResponse(d, ip);
  } catch {
    return null;
  }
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
 * Checks IP purity/reputation using official free public JSON APIs.
 * providerMode:
 *  - "auto": IPPure.io + IPPure.com (fallback to IPOK if both unavailable)
 *  - "all":  IPPure.io + IPPure.com + IPOK (9-source breakdown) in parallel
 *  - "ippure_io" | "ippure_com" | "ipok": single selected provider
 */
export async function checkIpPurity(ip, providerMode = "auto") {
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

  if (mode === "ippure_io") {
    return aggregatePurityResults(ip, [await fetchIpPureIo(ip)]);
  }
  if (mode === "ippure_com") {
    return aggregatePurityResults(ip, [await fetchIpPureCom(ip)]);
  }
  if (mode === "ipok") {
    return aggregatePurityResults(ip, [await fetchIpok(ip)]);
  }
  if (mode === "all") {
    const settled = await Promise.allSettled([
      fetchIpPureIo(ip),
      fetchIpPureCom(ip),
      fetchIpok(ip),
    ]);
    return aggregatePurityResults(
      ip,
      settled.map((r) => (r.status === "fulfilled" ? r.value : null))
    );
  }

  // "auto": parallel IPPure.io + IPPure.com (fast, generous); fallback to IPOK if neither succeeded
  const settled = await Promise.allSettled([fetchIpPureIo(ip), fetchIpPureCom(ip)]);
  const results = settled.map((r) => (r.status === "fulfilled" ? r.value : null)).filter(Boolean);
  if (results.length > 0) {
    return aggregatePurityResults(ip, results);
  }
  return aggregatePurityResults(ip, [await fetchIpok(ip)]);
}
