export function stripBrackets(str) {
  return String(str || "").trim().replace(/^\[|\]$/g, "");
}

export function isIPv4(str) {
  const s = stripBrackets(str);
  return /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(s);
}

export function isIPv6(str) {
  const s = stripBrackets(str);
  if (!s.includes(":")) return false;
  if (!/^[0-9a-fA-F:.]+$/.test(s)) return false;
  const parts = s.split("::");
  if (parts.length > 2) return false;
  return true;
}

export function ipv4ToInt(ip) {
  if (!isIPv4(ip)) return null;
  const parts = stripBrackets(ip).split(".").map(Number);
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

export function isIPv4InCidr(ip, cidr) {
  const [net, prefixStr] = String(cidr || "").split("/");
  const prefix = Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const ipInt = ipv4ToInt(ip);
  const netInt = ipv4ToInt(net);
  if (ipInt === null || netInt === null) return false;
  if (prefix === 0) return true;
  const mask = (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

export function expandIPv6ToBigInt(ip) {
  let s = stripBrackets(ip).toLowerCase();
  if (!s.includes(":")) return null;
  // Handle IPv4-mapped IPv6 tail like ::ffff:127.0.0.1
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".") && isIPv4(tail)) {
    const v4 = ipv4ToInt(tail);
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    s = `${s.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8) return null;
  let value = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    value = (value << 16n) | BigInt(parseInt(g, 16));
  }
  return value;
}

export function isIPv6InCidr(ip, cidr) {
  const [net, prefixStr] = String(cidr || "").split("/");
  const prefix = Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
  const ipVal = expandIPv6ToBigInt(ip);
  const netVal = expandIPv6ToBigInt(net);
  if (ipVal === null || netVal === null) return false;
  if (prefix === 0) return true;
  const shift = BigInt(128 - prefix);
  return (ipVal >> shift) === (netVal >> shift);
}

/**
 * Clash / Mihomo / sing-box standard Fake-IP range (RFC 2544: 198.18.0.0/15, IPv6 fc00::/18)
 */
export function isFakeIP(ip) {
  const clean = stripBrackets(ip).toLowerCase();
  if (isIPv4(clean)) {
    return isIPv4InCidr(clean, "198.18.0.0/15");
  }
  if (isIPv6(clean)) {
    return isIPv6InCidr(clean, "fc00::/18");
  }
  return false;
}

export function isLoopbackIP(ip) {
  const clean = stripBrackets(ip).toLowerCase();
  if (clean === "::1" || clean === "0:0:0:0:0:0:0:1") return true;
  if (isIPv4(clean)) {
    return isIPv4InCidr(clean, "127.0.0.0/8");
  }
  if (isIPv6(clean)) {
    return isIPv6InCidr(clean, "::ffff:127.0.0.0/104");
  }
  return false;
}

export function isPrivateOrLocalIP(ip) {
  if (!ip) return true;
  const clean = stripBrackets(ip).toLowerCase();
  if (isIPv4(clean)) {
    return (
      isIPv4InCidr(clean, "127.0.0.0/8") ||
      isIPv4InCidr(clean, "10.0.0.0/8") ||
      isIPv4InCidr(clean, "0.0.0.0/8") ||
      isIPv4InCidr(clean, "192.168.0.0/16") ||
      isIPv4InCidr(clean, "172.16.0.0/12") ||
      isIPv4InCidr(clean, "169.254.0.0/16") ||
      isIPv4InCidr(clean, "100.64.0.0/10") ||
      isIPv4InCidr(clean, "198.18.0.0/15")
    );
  }
  if (isIPv6(clean)) {
    return (
      clean === "::1" ||
      clean === "::" ||
      isIPv6InCidr(clean, "fe80::/10") ||
      isIPv6InCidr(clean, "fc00::/7") ||
      isIPv6InCidr(clean, "::ffff:127.0.0.0/104") ||
      isIPv6InCidr(clean, "::ffff:10.0.0.0/104") ||
      isIPv6InCidr(clean, "::ffff:192.168.0.0/112") ||
      isIPv6InCidr(clean, "::ffff:172.16.0.0/108")
    );
  }
  return false;
}

export function isLocalHostname(hostname) {
  const h = stripBrackets(hostname).toLowerCase();
  if (!h) return false;
  if (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".lan") ||
    h.endsWith(".home.arpa") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  if (isIPv4(h) || isIPv6(h)) {
    return isPrivateOrLocalIP(h);
  }
  // Single-label intranet hostnames (no dot)
  if (!h.includes(".")) {
    return true;
  }
  return false;
}

export function parseUrlSafe(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractHostname(url) {
  const parsed = parseUrlSafe(url);
  if (!parsed) return null;
  return stripBrackets(parsed.hostname).toLowerCase();
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      cache: "no-store",
      ...options,
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return resp;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 4000) {
  const resp = await fetchWithTimeout(url, options, timeoutMs);
  return resp.json();
}

export async function fetchTextWithTimeout(url, options = {}, timeoutMs = 4000) {
  const resp = await fetchWithTimeout(url, options, timeoutMs);
  return resp.text();
}
