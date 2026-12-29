import { getCountryNameZh, normalizeCountryCodeFromName } from "./countries.js";
import {
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  isIPv4,
  isIPv6,
  isPrivateOrLocalIP,
} from "./net-utils.js";

function makeExitRecord({
  ip = "",
  countryCode = "UNKNOWN",
  countryName = "",
  region = "",
  city = "",
  isp = "",
  asn = "",
  provider = "",
  latencyMs = 0,
}) {
  const cc = String(countryCode || "UNKNOWN").toUpperCase();
  return {
    ip: String(ip || "").trim(),
    countryCode: cc,
    countryName: getCountryNameZh(cc, countryName),
    region: String(region || "").trim(),
    city: String(city || "").trim(),
    isp: String(isp || "").trim(),
    asn: String(asn || "").trim(),
    provider,
    latencyMs,
    probedAt: Date.now(),
  };
}

// ---------- Global / Proxy Exit Probes (Overseas endpoints) ----------

const GLOBAL_PROBES = [
  {
    name: "IP.SB",
    async run() {
      const t0 = Date.now();
      const d = await fetchJsonWithTimeout("https://api.ip.sb/geoip", {}, 3800);
      if (!d || !d.ip) throw new Error("empty ip.sb");
      return makeExitRecord({
        ip: d.ip,
        countryCode: d.country_code || "UNKNOWN",
        countryName: d.country || "",
        region: d.region || "",
        city: d.city || "",
        isp: d.isp || d.organization || "",
        asn: d.asn ? `AS${d.asn}` : "",
        provider: "IP.SB",
        latencyMs: Date.now() - t0,
      });
    },
  },
  {
    name: "ipwho.is",
    async run() {
      const t0 = Date.now();
      const d = await fetchJsonWithTimeout("https://ipwho.is/", {}, 3800);
      if (!d || !d.success || !d.ip) throw new Error("empty ipwho.is");
      return makeExitRecord({
        ip: d.ip,
        countryCode: d.country_code || "UNKNOWN",
        countryName: d.country || "",
        region: d.region || "",
        city: d.city || "",
        isp: (d.connection && (d.connection.isp || d.connection.org)) || "",
        asn: d.connection && d.connection.asn ? `AS${d.connection.asn}` : "",
        provider: "ipwho.is",
        latencyMs: Date.now() - t0,
      });
    },
  },
  {
    name: "ipinfo.io",
    async run() {
      const t0 = Date.now();
      const d = await fetchJsonWithTimeout("https://ipinfo.io/json", {}, 3800);
      if (!d || !d.ip) throw new Error("empty ipinfo.io");
      let asn = "";
      let isp = d.org || "";
      const orgMatch = isp.match(/^(AS\d+)\s+(.*)$/);
      if (orgMatch) {
        asn = orgMatch[1];
        isp = orgMatch[2];
      }
      return makeExitRecord({
        ip: d.ip,
        countryCode: d.country || "UNKNOWN",
        region: d.region || "",
        city: d.city || "",
        isp,
        asn,
        provider: "ipinfo.io",
        latencyMs: Date.now() - t0,
      });
    },
  },
  {
    name: "Cloudflare Trace",
    async run() {
      const t0 = Date.now();
      const text = await fetchTextWithTimeout("https://www.cloudflare.com/cdn-cgi/trace", {}, 3500);
      const kv = {};
      for (const line of text.split(/\r?\n/)) {
        const idx = line.indexOf("=");
        if (idx > 0) kv[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
      if (!kv.ip) throw new Error("empty cf trace");
      return makeExitRecord({
        ip: kv.ip,
        countryCode: kv.loc || "UNKNOWN",
        provider: "Cloudflare Trace",
        latencyMs: Date.now() - t0,
      });
    },
  },
];

// ---------- Domestic / Direct Exit Probes (Mainland CN endpoints) ----------

const DOMESTIC_PROBES = [
  {
    name: "网易 126",
    async run() {
      const t0 = Date.now();
      const d = await fetchJsonWithTimeout("https://ipservice.ws.126.net/locate/api/getLocByIp", {}, 3200);
      const r = d && d.result;
      if (!r || !r.ip) throw new Error("empty 126");
      const cc = r.countrySymbol || normalizeCountryCodeFromName(r.country) || "UNKNOWN";
      return makeExitRecord({
        ip: r.ip,
        countryCode: cc,
        countryName: r.country || "",
        region: r.province || "",
        city: r.city || "",
        isp: r.company || "",
        provider: "网易定位",
        latencyMs: Date.now() - t0,
      });
    },
  },
  {
    name: "Bilibili",
    async run() {
      const t0 = Date.now();
      const d = await fetchJsonWithTimeout(
        "https://api.live.bilibili.com/xlive/web-room/v1/index/getIpInfo",
        {},
        3200
      );
      const r = d && d.data;
      if (!r || !r.addr) throw new Error("empty bilibili");
      const cc = normalizeCountryCodeFromName(r.country) || "UNKNOWN";
      return makeExitRecord({
        ip: r.addr,
        countryCode: cc,
        countryName: r.country || "",
        region: r.province || "",
        city: r.city || "",
        isp: r.isp || "",
        provider: "Bilibili",
        latencyMs: Date.now() - t0,
      });
    },
  },
  {
    name: "腾讯定位",
    async run() {
      const t0 = Date.now();
      const d = await fetchJsonWithTimeout("https://r.inews.qq.com/api/ip2city", {}, 3200);
      if (!d || !d.ip) throw new Error("empty qq");
      const cc = normalizeCountryCodeFromName(d.country) || "UNKNOWN";
      return makeExitRecord({
        ip: d.ip,
        countryCode: cc,
        countryName: d.country || "",
        region: d.province || "",
        city: d.city || "",
        isp: d.isp || "",
        provider: "腾讯定位",
        latencyMs: Date.now() - t0,
      });
    },
  },
  {
    name: "IPIP.NET",
    async run() {
      const t0 = Date.now();
      const text = await fetchTextWithTimeout("https://myip.ipip.net/", {}, 3200);
      const ipMatch = text.match(/IP[：:]\s*([0-9a-fA-F.:]+)/);
      if (!ipMatch) throw new Error("empty ipip");
      const locMatch = text.match(/来自于[：:]\s*([^\r\n]+)/);
      const tokens = locMatch ? locMatch[1].trim().split(/\s+/) : [];
      const cc = normalizeCountryCodeFromName(tokens[0]) || "UNKNOWN";
      return makeExitRecord({
        ip: ipMatch[1],
        countryCode: cc,
        countryName: tokens[0] || "",
        region: tokens[1] || "",
        city: tokens[2] || "",
        isp: tokens[3] || "",
        provider: "IPIP.NET",
        latencyMs: Date.now() - t0,
      });
    },
  },
];

async function runProbeChain(chain) {
  for (const probe of chain) {
    try {
      const result = await probe.run();
      if (result && result.ip) {
        return result;
      }
    } catch {
      // try next provider
    }
  }
  return null;
}

/**
 * Looks up GeoIP metadata for an arbitrary public IP address (target server or enrichment).
 */
export async function queryGeoIp(ip) {
  if (!ip || isPrivateOrLocalIP(ip)) {
    return {
      countryCode: "LAN",
      countryName: "本地 / 局域网",
      region: "",
      city: "",
      isp: "内网地址",
      asn: "",
    };
  }

  try {
    const d = await fetchJsonWithTimeout(`https://api.ip.sb/geoip/${encodeURIComponent(ip)}`, {}, 3800);
    if (d && d.country_code) {
      const cc = String(d.country_code).toUpperCase();
      return {
        countryCode: cc,
        countryName: getCountryNameZh(cc, d.country || ""),
        region: d.region || "",
        city: d.city || "",
        isp: d.isp || d.organization || "",
        asn: d.asn ? `AS${d.asn}` : "",
      };
    }
  } catch {
    // fallback
  }

  try {
    const d = await fetchJsonWithTimeout(`https://ipwho.is/${encodeURIComponent(ip)}`, {}, 3800);
    if (d && d.success && d.country_code) {
      const cc = String(d.country_code).toUpperCase();
      return {
        countryCode: cc,
        countryName: getCountryNameZh(cc, d.country || ""),
        region: d.region || "",
        city: d.city || "",
        isp: (d.connection && (d.connection.isp || d.connection.org)) || "",
        asn: d.connection && d.connection.asn ? `AS${d.connection.asn}` : "",
      };
    }
  } catch {
    // fallback
  }

  try {
    const d = await fetchJsonWithTimeout(`https://ipinfo.io/${encodeURIComponent(ip)}/json`, {}, 3800);
    if (d && d.country) {
      const cc = String(d.country).toUpperCase();
      let asn = "";
      let isp = d.org || "";
      const m = isp.match(/^(AS\d+)\s+(.*)$/);
      if (m) {
        asn = m[1];
        isp = m[2];
      }
      return {
        countryCode: cc,
        countryName: getCountryNameZh(cc),
        region: d.region || "",
        city: d.city || "",
        isp,
        asn,
      };
    }
  } catch {
    // all failed
  }

  return {
    countryCode: "UNKNOWN",
    countryName: "未知地区",
    region: "",
    city: "",
    isp: "",
    asn: "",
  };
}

/**
 * Probes both overseas (proxy/global) and domestic (direct/CN) exit endpoints in parallel.
 * Comparing both IPs reveals whether the current network stack is split-tunneling or unified.
 */
export async function probeDualExits() {
  const [globalRes, domesticRes] = await Promise.allSettled([
    runProbeChain(GLOBAL_PROBES),
    runProbeChain(DOMESTIC_PROBES),
  ]);

  let globalExit = globalRes.status === "fulfilled" ? globalRes.value : null;
  let domesticExit = domesticRes.status === "fulfilled" ? domesticRes.value : null;

  // If both succeeded with the same IP, enrich any missing fields from the richer global response
  if (globalExit && domesticExit && globalExit.ip === domesticExit.ip) {
    if (domesticExit.countryCode === "UNKNOWN" && globalExit.countryCode !== "UNKNOWN") {
      domesticExit = {
        ...domesticExit,
        countryCode: globalExit.countryCode,
        countryName: globalExit.countryName,
        region: domesticExit.region || globalExit.region,
        city: domesticExit.city || globalExit.city,
        isp: domesticExit.isp || globalExit.isp,
        asn: domesticExit.asn || globalExit.asn,
      };
    }
  }

  // Enrich missing country code via GeoIP lookup when possible
  if (domesticExit && domesticExit.countryCode === "UNKNOWN" && domesticExit.ip) {
    const geo = await queryGeoIp(domesticExit.ip);
    if (geo.countryCode !== "UNKNOWN") {
      domesticExit = { ...domesticExit, ...geo };
    }
  }
  if (globalExit && globalExit.countryCode === "UNKNOWN" && globalExit.ip) {
    const geo = await queryGeoIp(globalExit.ip);
    if (geo.countryCode !== "UNKNOWN") {
      globalExit = { ...globalExit, ...geo };
    }
  }

  const isSplitTunnel = Boolean(
    globalExit &&
      domesticExit &&
      globalExit.ip &&
      domesticExit.ip &&
      globalExit.ip !== domesticExit.ip
  );

  return {
    globalExit,
    domesticExit,
    isSplitTunnel,
    updatedAt: Date.now(),
  };
}

// ---------- Target Server DNS Resolution (DoH) ----------

const DOH_PROVIDERS = [
  {
    name: "阿里 DNS",
    buildUrl: (domain, type) =>
      `https://dns.alidns.com/resolve?name=${encodeURIComponent(domain)}&type=${type}`,
    headers: { Accept: "application/dns-json" },
  },
  {
    name: "腾讯 DNSPod",
    buildUrl: (domain, type) =>
      `https://doh.pub/resolve?name=${encodeURIComponent(domain)}&type=${type}`,
    headers: { Accept: "application/dns-json" },
  },
  {
    name: "Cloudflare DNS",
    buildUrl: (domain, type) =>
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`,
    headers: { Accept: "application/dns-json" },
  },
];

export async function queryDnsRecords(hostname) {
  if (isIPv4(hostname)) {
    return { ipv4: [hostname], ipv6: [], cnames: [], dnsProvider: "直连 IP" };
  }
  if (isIPv6(hostname)) {
    return { ipv4: [], ipv6: [hostname], cnames: [], dnsProvider: "直连 IP" };
  }

  for (const provider of DOH_PROVIDERS) {
    try {
      const [resA, resAAAA] = await Promise.allSettled([
        fetchJsonWithTimeout(provider.buildUrl(hostname, "A"), { headers: provider.headers }, 3500),
        fetchJsonWithTimeout(provider.buildUrl(hostname, "AAAA"), { headers: provider.headers }, 3500),
      ]);

      const ipv4Set = new Set();
      const ipv6Set = new Set();
      const cnameSet = new Set();
      let gotAnyValid = false;

      const parseAnswers = (res) => {
        if (res.status !== "fulfilled" || !res.value) return;
        gotAnyValid = true;
        for (const ans of res.value.Answer || []) {
          if (!ans || !ans.data) continue;
          const val = String(ans.data).trim().replace(/\.$/, "");
          if (ans.type === 1 && isIPv4(val)) ipv4Set.add(val);
          else if (ans.type === 28 && isIPv6(val)) ipv6Set.add(val);
          else if (ans.type === 5 && val) cnameSet.add(val);
        }
      };

      parseAnswers(resA);
      parseAnswers(resAAAA);

      if (gotAnyValid && (ipv4Set.size > 0 || ipv6Set.size > 0 || cnameSet.size > 0)) {
        return {
          ipv4: Array.from(ipv4Set),
          ipv6: Array.from(ipv6Set),
          cnames: Array.from(cnameSet),
          dnsProvider: provider.name,
        };
      }
    } catch {
      // try next DoH provider
    }
  }

  return { ipv4: [], ipv6: [], cnames: [], dnsProvider: "解析失败" };
}
