import {
  isIPv4,
  isIPv4InCidr,
  isIPv6,
  isIPv6InCidr,
  isLoopbackIP,
  isPrivateOrLocalIP,
  stripBrackets,
} from "./net-utils.js";

const MODE_LABELS_ZH = {
  direct: "直接连接",
  system: "系统代理",
  fixed_servers: "固定代理",
  pac_script: "PAC 自动切换",
  auto_detect: "自动检测 (WPAD)",
};

export function formatProxyServer(server) {
  if (!server || !server.host) return "";
  const scheme = (server.scheme || "http").toLowerCase();
  const host = server.host.includes(":") && !server.host.startsWith("[")
    ? `[${server.host}]`
    : server.host;
  const port = server.port ? `:${server.port}` : "";
  return `${scheme}://${host}${port}`;
}

export function isLocalProxyHost(host) {
  const h = stripBrackets(host).toLowerCase();
  if (!h) return false;
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (isLoopbackIP(h)) return true;
  return isPrivateOrLocalIP(h);
}

function parseFirefoxProxyEndpoint(raw, defaultScheme = "http") {
  const s = String(raw || "").trim();
  if (!s) return null;
  let scheme = defaultScheme;
  let rest = s;
  const schemeMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/);
  if (schemeMatch) {
    scheme = schemeMatch[1].toLowerCase();
    rest = schemeMatch[2].replace(/\/.*$/, "");
  }
  let host = rest;
  let port = null;
  if (rest.startsWith("[")) {
    const closeIdx = rest.indexOf("]");
    if (closeIdx > 0) {
      host = rest.slice(1, closeIdx);
      const after = rest.slice(closeIdx + 1);
      if (after.startsWith(":")) port = Number(after.slice(1)) || null;
    }
  } else {
    const idx = rest.lastIndexOf(":");
    if (idx > 0) {
      host = rest.slice(0, idx);
      port = Number(rest.slice(idx + 1)) || null;
    }
  }
  host = stripBrackets(host).toLowerCase();
  if (!host) return null;
  return { scheme, host, port };
}

function normalizeFirefoxProxyValue(value) {
  const pt = String(value.proxyType || "system");
  const modeMap = {
    none: "direct",
    system: "system",
    manual: "fixed_servers",
    autoConfig: "pac_script",
    autoDetect: "auto_detect",
  };
  const mode = modeMap[pt] || "system";
  const bypassList = String(value.passthrough || "")
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const rules = { bypassList };
  if (mode === "fixed_servers") {
    const socksScheme = Number(value.socksVersion) === 4 ? "socks4" : "socks5";
    const socks = parseFirefoxProxyEndpoint(value.socks, socksScheme);
    const http = parseFirefoxProxyEndpoint(value.http, "http");
    const ssl = parseFirefoxProxyEndpoint(value.ssl, "http");
    if (socks && !http && !ssl) {
      rules.singleProxy = socks;
    } else {
      if (http) rules.proxyForHttp = http;
      if (ssl) rules.proxyForHttps = ssl;
      if (socks) rules.fallbackProxy = socks;
      if (value.httpProxyAll && http) rules.singleProxy = http;
    }
  }

  const pacScript = value.autoConfigUrl ? { url: String(value.autoConfigUrl) } : {};
  return { mode, rules, pacScript };
}

export function normalizeProxyConfig(details) {
  const rawValue = details && details.value ? details.value : details || {};
  const value =
    rawValue && typeof rawValue.proxyType === "string" && !rawValue.mode
      ? normalizeFirefoxProxyValue(rawValue)
      : rawValue;
  const mode = value.mode || "system";
  const levelOfControl = (details && details.levelOfControl) || "unknown";
  const rules = value.rules || {};
  const pacScript = value.pacScript || {};

  const primaryServer =
    rules.singleProxy ||
    rules.proxyForHttps ||
    rules.proxyForHttp ||
    rules.fallbackProxy ||
    null;

  const endpointHost = primaryServer && primaryServer.host
    ? stripBrackets(primaryServer.host).toLowerCase()
    : "";
  const endpointPort = primaryServer && primaryServer.port ? Number(primaryServer.port) : null;
  const endpointScheme = primaryServer && primaryServer.scheme
    ? String(primaryServer.scheme).toLowerCase()
    : "http";

  return {
    mode,
    modeLabel: MODE_LABELS_ZH[mode] || mode,
    levelOfControl,
    controlledByExtension: levelOfControl === "controlled_by_other_extensions" || levelOfControl === "controlled_by_this_extension",
    primaryServer,
    primaryEndpoint: primaryServer ? formatProxyServer(primaryServer) : "",
    endpointHost,
    endpointPort,
    endpointScheme,
    isLocalProxy: endpointHost ? isLocalProxyHost(endpointHost) : false,
    bypassList: Array.isArray(rules.bypassList) ? rules.bypassList : [],
    hasPacScript: mode === "pac_script" && Boolean(pacScript.data || pacScript.url),
    pacData: pacScript.data || "",
    pacUrl: pacScript.url || "",
    rules,
  };
}

function wildcardToRegex(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

function getEffectivePort(urlObj) {
  if (urlObj.port) return Number(urlObj.port);
  return urlObj.protocol === "https:" ? 443 : 80;
}

/**
 * Matches a single Chromium ProxyBypassRules entry against a URL object.
 */
export function matchBypassRule(rawRule, urlObj) {
  if (!rawRule || !urlObj) return false;
  const rule = String(rawRule).trim();
  if (!rule) return false;

  const host = stripBrackets(urlObj.hostname).toLowerCase();
  const scheme = urlObj.protocol.replace(/:$/, "").toLowerCase();
  const port = getEffectivePort(urlObj);

  if (rule.toLowerCase() === "<local>") {
    return (
      !host.includes(".") ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      isLoopbackIP(host)
    );
  }

  if (rule === "*" || rule === "<-loopback>") {
    return rule === "*";
  }

  // Optional scheme prefix (e.g. http://*.example.com)
  let rest = rule;
  const schemeMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/);
  if (schemeMatch) {
    if (schemeMatch[1].toLowerCase() !== scheme) return false;
    rest = schemeMatch[2];
  }

  // CIDR notation (no port allowed in CIDR rules)
  if (rest.includes("/")) {
    if (isIPv4(host) && !rest.includes(":")) {
      return isIPv4InCidr(host, rest);
    }
    if (isIPv6(host) && rest.includes(":")) {
      return isIPv6InCidr(host, rest);
    }
    return false;
  }

  // Extract optional :port while respecting bracketed IPv6 [::1]:8080
  let hostPattern = rest;
  let rulePort = null;
  if (rest.startsWith("[")) {
    const closeIdx = rest.indexOf("]");
    if (closeIdx > 0) {
      hostPattern = rest.slice(1, closeIdx);
      const after = rest.slice(closeIdx + 1);
      if (after.startsWith(":")) {
        rulePort = Number(after.slice(1));
      }
    }
  } else {
    const firstColon = rest.indexOf(":");
    const lastColon = rest.lastIndexOf(":");
    if (firstColon > 0 && firstColon === lastColon) {
      const maybePort = Number(rest.slice(lastColon + 1));
      if (Number.isInteger(maybePort) && maybePort > 0 && maybePort <= 65535) {
        hostPattern = rest.slice(0, lastColon);
        rulePort = maybePort;
      }
    }
  }

  if (rulePort !== null && rulePort !== port) {
    return false;
  }

  const pattern = stripBrackets(hostPattern).toLowerCase();
  if (!pattern) return false;

  // Leading dot (.example.com) matches example.com and *.example.com in Chromium bypassList
  if (pattern.startsWith(".")) {
    const bare = pattern.slice(1);
    return host === bare || host.endsWith(pattern);
  }

  // *.example.com matches subdomains (and in SwitchyOmega commonly example.com too if normalized)
  if (pattern.includes("*")) {
    return wildcardToRegex(pattern).test(host);
  }

  return host === pattern;
}

export function isBypassed(bypassList, urlObj) {
  if (!Array.isArray(bypassList) || bypassList.length === 0 || !urlObj) {
    return false;
  }
  for (const rule of bypassList) {
    if (matchBypassRule(rule, urlObj)) {
      return true;
    }
  }
  return false;
}

/**
 * Parses a PAC FindProxyForURL return string such as:
 * "DIRECT", "PROXY 127.0.0.1:7890; DIRECT", "SOCKS5 127.0.0.1:10808"
 */
export function parsePacReturn(pacStr) {
  const raw = String(pacStr || "").trim();
  if (!raw) {
    return { action: "UNKNOWN", raw: "", endpoint: "", host: "", port: null, scheme: "", isLocalProxy: false };
  }

  const firstDirective = raw.split(";")[0].trim();
  const tokens = firstDirective.split(/\s+/);
  const keyword = (tokens[0] || "").toUpperCase();

  if (keyword === "DIRECT") {
    return { action: "DIRECT", raw, endpoint: "", host: "", port: null, scheme: "direct", isLocalProxy: false };
  }

  const schemeMap = {
    PROXY: "http",
    HTTP: "http",
    HTTPS: "https",
    SOCKS: "socks4",
    SOCKS4: "socks4",
    SOCKS5: "socks5",
  };

  const scheme = schemeMap[keyword];
  const hostPort = tokens[1] || "";
  if (!scheme || !hostPort) {
    return { action: "UNKNOWN", raw, endpoint: hostPort, host: "", port: null, scheme: "", isLocalProxy: false };
  }

  let host = hostPort;
  let port = null;
  if (hostPort.startsWith("[")) {
    const closeIdx = hostPort.indexOf("]");
    if (closeIdx > 0) {
      host = hostPort.slice(1, closeIdx).toLowerCase();
      const after = hostPort.slice(closeIdx + 1);
      if (after.startsWith(":")) port = Number(after.slice(1)) || null;
    }
  } else {
    const idx = hostPort.lastIndexOf(":");
    if (idx > 0) {
      host = hostPort.slice(0, idx).toLowerCase();
      port = Number(hostPort.slice(idx + 1)) || null;
    } else {
      host = hostPort.toLowerCase();
    }
  }

  const endpoint = `${scheme}://${host.includes(":") ? `[${host}]` : host}${port ? `:${port}` : ""}`;
  return {
    action: "PROXY",
    raw,
    scheme,
    host,
    port,
    endpoint,
    isLocalProxy: isLocalProxyHost(host),
  };
}

/**
 * Computes Chrome's own proxy decision for a URL before upstream proxy rules (like Clash) run.
 */
export function describeChromeProxyForUrl(proxyConfig, urlObj, pacEvalResult = null) {
  const mode = (proxyConfig && proxyConfig.mode) || "system";

  if (mode === "direct") {
    return {
      chromeAction: "DIRECT",
      reason: "浏览器设为直接连接",
      endpoint: "",
      host: "",
      isLocalProxy: false,
    };
  }

  if (mode === "fixed_servers") {
    if (urlObj && isBypassed(proxyConfig.bypassList, urlObj)) {
      return {
        chromeAction: "DIRECT",
        reason: "命中代理绕过列表 (Bypass)",
        endpoint: "",
        host: "",
        isLocalProxy: false,
      };
    }
    const rules = proxyConfig.rules || {};
    const scheme = urlObj ? urlObj.protocol.replace(/:$/, "") : "https";
    const server =
      rules.singleProxy ||
      (scheme === "https" ? rules.proxyForHttps : rules.proxyForHttp) ||
      rules.fallbackProxy ||
      proxyConfig.primaryServer;

    if (!server || !server.host) {
      return {
        chromeAction: "DIRECT",
        reason: "未匹配协议代理，回落直连",
        endpoint: "",
        host: "",
        isLocalProxy: false,
      };
    }

    const host = stripBrackets(server.host).toLowerCase();
    return {
      chromeAction: "PROXY",
      reason: `固定代理 (${formatProxyServer(server)})`,
      endpoint: formatProxyServer(server),
      host,
      isLocalProxy: isLocalProxyHost(host),
    };
  }

  if (mode === "pac_script") {
    const parsed = typeof pacEvalResult === "string" ? parsePacReturn(pacEvalResult) : pacEvalResult;
    if (parsed && parsed.action === "DIRECT") {
      return {
        chromeAction: "DIRECT",
        reason: "PAC 规则匹配 DIRECT",
        endpoint: "",
        host: "",
        isLocalProxy: false,
        pacRaw: parsed.raw,
      };
    }
    if (parsed && parsed.action === "PROXY") {
      return {
        chromeAction: "PROXY",
        reason: `PAC 规则匹配 ${parsed.endpoint}`,
        endpoint: parsed.endpoint,
        host: parsed.host,
        isLocalProxy: parsed.isLocalProxy,
        pacRaw: parsed.raw,
      };
    }
    return {
      chromeAction: "PAC_UNKNOWN",
      reason: "PAC 脚本自动路由",
      endpoint: "",
      host: "",
      isLocalProxy: false,
    };
  }

  if (mode === "auto_detect") {
    return {
      chromeAction: "AUTO_DETECT",
      reason: "系统 WPAD 自动检测",
      endpoint: "",
      host: "",
      isLocalProxy: false,
    };
  }

  return {
    chromeAction: "SYSTEM",
    reason: "跟随系统代理设置",
    endpoint: "",
    host: "",
    isLocalProxy: false,
  };
}
