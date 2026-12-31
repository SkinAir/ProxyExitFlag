import assert from "node:assert/strict";
import test from "node:test";
import { findClashRouteForHost } from "../lib/clash-api.js";
import { getCountryNameZh, inferCountryFromNodeName, normalizeCountryCodeFromName } from "../lib/countries.js";
import { isFakeIP, isIPv4InCidr, isIPv6InCidr, isLocalHostname, isPrivateOrLocalIP } from "../lib/net-utils.js";
import { isBypassed, normalizeProxyConfig, parsePacReturn } from "../lib/proxy-matcher.js";
import { resolveTabRoute } from "../lib/route-engine.js";

const JP_EXIT = {
  ip: "203.0.113.88",
  countryCode: "JP",
  countryName: "日本",
  region: "Tokyo",
  city: "Tokyo",
  isp: "Example Transit JP",
  asn: "AS64512",
  provider: "IP.SB",
};

const CN_EXIT = {
  ip: "198.51.100.66",
  countryCode: "CN",
  countryName: "中国",
  region: "江苏省",
  city: "南京市",
  isp: "电信",
  asn: "",
  provider: "网易定位",
};

const SPLIT_PROBES = {
  globalExit: JP_EXIT,
  domesticExit: CN_EXIT,
  isSplitTunnel: true,
  updatedAt: Date.now(),
};

const UNIFIED_JP_PROBES = {
  globalExit: JP_EXIT,
  domesticExit: { ...JP_EXIT, provider: "网易定位" },
  isSplitTunnel: false,
  updatedAt: Date.now(),
};

const UNIFIED_CN_PROBES = {
  globalExit: CN_EXIT,
  domesticExit: CN_EXIT,
  isSplitTunnel: false,
  updatedAt: Date.now(),
};

test("net-utils: CIDR, Fake-IP, private & local host detection", () => {
  assert.equal(isIPv4InCidr("192.168.1.50", "192.168.0.0/16"), true);
  assert.equal(isIPv4InCidr("192.169.1.50", "192.168.0.0/16"), false);
  assert.equal(isIPv6InCidr("fe80::1", "fe80::/10"), true);
  assert.equal(isFakeIP("198.18.0.25"), true);
  assert.equal(isFakeIP("198.19.255.1"), true);
  assert.equal(isFakeIP("1.1.1.1"), false);
  assert.equal(isPrivateOrLocalIP("198.18.0.25"), true);
  assert.equal(isPrivateOrLocalIP("203.0.113.88"), false);
  assert.equal(isLocalHostname("localhost"), true);
  assert.equal(isLocalHostname("127.0.0.1"), true);
  assert.equal(isLocalHostname("router.local"), true);
  assert.equal(isLocalHostname("ip.me"), false);
});

test("proxy-matcher: Chromium bypassList rules & PAC parsing", () => {
  const bypass = ["127.0.0.1", "[::1]", "localhost", "<local>", "*.corp.example.com", ".baidu.com", "10.0.0.0/8"];
  assert.equal(isBypassed(bypass, new URL("http://localhost:8080/")), true);
  assert.equal(isBypassed(bypass, new URL("http://intranet/")), true);
  assert.equal(isBypassed(bypass, new URL("https://api.corp.example.com/")), true);
  assert.equal(isBypassed(bypass, new URL("https://www.baidu.com/")), true);
  assert.equal(isBypassed(bypass, new URL("https://baidu.com/")), true);
  assert.equal(isBypassed(bypass, new URL("http://10.20.30.40/")), true);
  assert.equal(isBypassed(bypass, new URL("https://ip.me/")), false);

  const p1 = parsePacReturn("PROXY 127.0.0.1:7890; DIRECT");
  assert.equal(p1.action, "PROXY");
  assert.equal(p1.endpoint, "http://127.0.0.1:7890");
  assert.equal(p1.isLocalProxy, true);

  const p2 = parsePacReturn("SOCKS5 127.0.0.1:10808");
  assert.equal(p2.action, "PROXY");
  assert.equal(p2.scheme, "socks5");
  assert.equal(p2.port, 10808);

  const p3 = parsePacReturn("DIRECT");
  assert.equal(p3.action, "DIRECT");
});

test("countries: node name country inference & Chinese name resolution", () => {
  assert.equal(inferCountryFromNodeName("🇯🇵 日本 01 | IEPL"), "JP");
  assert.equal(inferCountryFromNodeName("🇺🇸 美国洛杉矶 02"), "US");
  assert.equal(inferCountryFromNodeName("HK-BGP-03"), "HK");
  assert.equal(inferCountryFromNodeName("新加坡狮城专线"), "SG");
  assert.equal(inferCountryFromNodeName("Tokyo-Premium"), "JP");
  assert.equal(inferCountryFromNodeName("DIRECT"), "");
  assert.equal(normalizeCountryCodeFromName("中国"), "CN");
  assert.equal(getCountryNameZh("JP"), "日本");
  assert.equal(getCountryNameZh("HK"), "中国香港");
});

test("route-engine: SwitchyOmega fixed Clash (Rule mode) -> ip.me exits JP, baidu.com exits CN", () => {
  const proxyConfig = normalizeProxyConfig({
    levelOfControl: "controlled_by_other_extensions",
    value: {
      mode: "fixed_servers",
      rules: {
        singleProxy: { scheme: "http", host: "127.0.0.1", port: 7890 },
        bypassList: ["127.0.0.1", "[::1]", "localhost"],
      },
    },
  });

  // Overseas site ip.me (hosted in CH) -> exits via JP proxy, NOT CH server!
  const ipMeRoute = resolveTabRoute({
    url: "https://ip.me/",
    proxyConfig,
    observedPeerIp: "127.0.0.1",
    probeState: SPLIT_PROBES,
    targetInfo: { hostname: "ip.me", primaryIp: "192.0.2.13", geo: { countryCode: "CH", countryName: "瑞士" } },
  });
  assert.equal(ipMeRoute.routeKind, "proxy");
  assert.equal(ipMeRoute.exit.countryCode, "JP");
  assert.equal(ipMeRoute.exit.ip, "203.0.113.88");

  // Domestic site baidu.com -> exits via local CN direct!
  const baiduRoute = resolveTabRoute({
    url: "https://www.baidu.com/",
    proxyConfig,
    observedPeerIp: "127.0.0.1",
    probeState: SPLIT_PROBES,
    targetInfo: { hostname: "www.baidu.com", primaryIp: "192.0.2.66", geo: { countryCode: "CN", countryName: "中国" } },
  });
  assert.equal(baiduRoute.routeKind, "direct");
  assert.equal(baiduRoute.exit.countryCode, "CN");
  assert.equal(baiduRoute.exit.ip, "198.51.100.66");

  // Unknown small CN site classified dynamically via GEOIP,CN,DIRECT
  const smallCnSite = resolveTabRoute({
    url: "https://some-domestic-site.org/",
    proxyConfig,
    observedPeerIp: "127.0.0.1",
    probeState: SPLIT_PROBES,
    targetInfo: { hostname: "some-domestic-site.org", primaryIp: "114.114.114.114", geo: { countryCode: "CN", countryName: "中国" } },
  });
  assert.equal(smallCnSite.routeKind, "direct");
  assert.equal(smallCnSite.exit.countryCode, "CN");
  assert.equal(smallCnSite.routeSource, "split_geoip_match");
});

test("route-engine: SwitchyOmega switched to Global Proxy -> even baidu.com exits JP", () => {
  const proxyConfig = normalizeProxyConfig({
    levelOfControl: "controlled_by_other_extensions",
    value: {
      mode: "fixed_servers",
      rules: { singleProxy: { scheme: "http", host: "127.0.0.1", port: 7890 } },
    },
  });

  const baiduGlobal = resolveTabRoute({
    url: "https://www.baidu.com/",
    proxyConfig,
    observedPeerIp: "127.0.0.1",
    probeState: UNIFIED_JP_PROBES,
  });
  assert.equal(baiduGlobal.routeKind, "proxy");
  assert.equal(baiduGlobal.routeBadge, "全局代理");
  assert.equal(baiduGlobal.exit.countryCode, "JP");
});

test("route-engine: SwitchyOmega switched to Direct -> ip.me exits CN", () => {
  const proxyConfig = normalizeProxyConfig({
    levelOfControl: "controlled_by_other_extensions",
    value: { mode: "direct" },
  });

  const directRoute = resolveTabRoute({
    url: "https://ip.me/",
    proxyConfig,
    observedPeerIp: "192.0.2.13",
    probeState: UNIFIED_CN_PROBES,
  });
  assert.equal(directRoute.routeKind, "direct");
  assert.equal(directRoute.routeBadge, "浏览器直连");
  assert.equal(directRoute.exit.countryCode, "CN");
});

test("route-engine: SwitchyOmega Auto Switch PAC -> DIRECT vs PROXY per domain", () => {
  const proxyConfig = normalizeProxyConfig({
    levelOfControl: "controlled_by_other_extensions",
    value: { mode: "pac_script", pacScript: { data: "function FindProxyForURL(){return 'DIRECT';}" } },
  });

  const pacDirect = resolveTabRoute({
    url: "https://custom-site.io/",
    proxyConfig,
    pacEvalResult: "DIRECT",
    probeState: SPLIT_PROBES,
  });
  assert.equal(pacDirect.routeKind, "direct");
  assert.equal(pacDirect.routeSource, "chrome_bypass");
  assert.equal(pacDirect.exit.countryCode, "CN");

  const pacProxy = resolveTabRoute({
    url: "https://ip.me/",
    proxyConfig,
    pacEvalResult: "PROXY 127.0.0.1:7890",
    probeState: SPLIT_PROBES,
  });
  assert.equal(pacProxy.routeKind, "proxy");
  assert.equal(pacProxy.exit.countryCode, "JP");
});

test("route-engine: Clash API multi-node routing (OpenAI -> US while default -> JP, CN -> DIRECT)", () => {
  const proxyConfig = normalizeProxyConfig({
    value: { mode: "fixed_servers", rules: { singleProxy: { scheme: "http", host: "127.0.0.1", port: 7890 } } },
  });

  const clashSnapshot = {
    mode: "rule",
    connections: [
      {
        start: "2026-12-29T06:00:00Z",
        metadata: { host: "chatgpt.com", destinationIP: "104.18.32.47" },
        chains: ["🇺🇸 美国硅谷 02", "OpenAI"],
        rule: "DOMAIN-SUFFIX",
        rulePayload: "chatgpt.com",
      },
      {
        start: "2026-12-29T06:00:01Z",
        metadata: { host: "www.bilibili.com", destinationIP: "119.3.1.1" },
        chains: ["DIRECT"],
        rule: "GEOIP",
        rulePayload: "CN",
      },
    ],
  };

  const openaiRoute = resolveTabRoute({
    url: "https://chatgpt.com/",
    proxyConfig,
    probeState: SPLIT_PROBES,
    clashSnapshot,
  });
  assert.equal(openaiRoute.routeKind, "proxy");
  assert.equal(openaiRoute.routeBadge, "Clash 节点分流");
  assert.equal(openaiRoute.exit.countryCode, "US");
  assert.equal(openaiRoute.nodeName, "🇺🇸 美国硅谷 02");

  const biliRoute = resolveTabRoute({
    url: "https://www.bilibili.com/",
    proxyConfig,
    probeState: SPLIT_PROBES,
    clashSnapshot,
  });
  assert.equal(biliRoute.routeKind, "direct");
  assert.equal(biliRoute.routeBadge, "Clash 规则直连");
  assert.equal(biliRoute.exit.countryCode, "CN");

  assert.equal(findClashRouteForHost(clashSnapshot.connections, "chatgpt.com").leafNode, "🇺🇸 美国硅谷 02");
});

test("route-engine: user domain override & LAN detection", () => {
  const proxyConfig = normalizeProxyConfig({
    value: { mode: "fixed_servers", rules: { singleProxy: { scheme: "http", host: "127.0.0.1", port: 7890 } } },
  });

  const overridden = resolveTabRoute({
    url: "https://sub.custom.dev/",
    proxyConfig,
    probeState: SPLIT_PROBES,
    settings: { domainOverrides: { "custom.dev": "direct" } },
  });
  assert.equal(overridden.routeKind, "direct");
  assert.equal(overridden.routeBadge, "显示纠偏 · 直连");
  assert.equal(overridden.exit.countryCode, "CN");

  const lanRoute = resolveTabRoute({
    url: "http://192.168.1.1/admin",
    proxyConfig,
    probeState: SPLIT_PROBES,
  });
  assert.equal(lanRoute.status, "lan");
  assert.equal(lanRoute.exit.countryCode, "LAN");
});

test("route-engine: remote domain proxy peer IP is recognized as remote proxy server, not direct", () => {
  const remoteProxyConfig = normalizeProxyConfig({
    levelOfControl: "controlled_by_other_extensions",
    value: {
      mode: "fixed_servers",
      rules: {
        singleProxy: { scheme: "http", host: "proxy.example.net", port: 3188 },
        bypassList: ["127.0.0.1", "[::1]", "localhost"],
      },
    },
  });

  const route = resolveTabRoute({
    url: "https://github.com/SkinAir/ProxyExitFlag",
    proxyConfig: remoteProxyConfig,
    observedPeerIp: "198.51.100.56",
    probeState: UNIFIED_JP_PROBES,
    targetInfo: { hostname: "github.com", primaryIp: "192.0.2.17", geo: { countryCode: "US", countryName: "美国" } },
  });
  assert.equal(route.peer.kind, "proxy_peer");
  assert.match(route.peer.label, /远程代理服务器 · proxy\.example\.net/);
  assert.equal(route.routeKind, "proxy");
  assert.equal(route.routeBadge, "全局代理");
  assert.equal(route.targetInfo.primaryIp, "192.0.2.17");
});

test("route-engine: system proxy mode with local proxy peer & unified exit shows 系统全局代理", () => {
  const sysProxyConfig = normalizeProxyConfig({
    value: { mode: "system" },
  });

  const route = resolveTabRoute({
    url: "https://github.com/",
    proxyConfig: sysProxyConfig,
    observedPeerIp: "127.0.0.1",
    probeState: UNIFIED_JP_PROBES,
  });
  assert.equal(route.routeKind, "proxy");
  assert.equal(route.routeBadge, "系统全局代理");
  assert.equal(route.exit.countryCode, "JP");
});

test("route-engine: v2ex.com is not hardcoded as CN direct (uses GeoIP -> PROXY)", () => {
  const proxyConfig = normalizeProxyConfig({
    value: { mode: "fixed_servers", rules: { singleProxy: { scheme: "http", host: "127.0.0.1", port: 7890 } } },
  });
  const route = resolveTabRoute({
    url: "https://www.v2ex.com/",
    proxyConfig,
    observedPeerIp: "127.0.0.1",
    probeState: SPLIT_PROBES,
    targetInfo: { hostname: "www.v2ex.com", primaryIp: "192.0.2.99", geo: { countryCode: "US", countryName: "美国" } },
  });
  assert.equal(route.routeKind, "proxy");
  assert.equal(route.exit.countryCode, "JP");
});

test("proxy-matcher: Firefox browser.proxy.settings proxyType normalization", () => {
  const ffManual = normalizeProxyConfig({
    levelOfControl: "controlled_by_other_extensions",
    value: {
      proxyType: "manual",
      socks: "127.0.0.1:7890",
      socksVersion: 5,
      passthrough: "localhost, 127.0.0.1, .local",
    },
  });
  assert.equal(ffManual.mode, "fixed_servers");
  assert.equal(ffManual.primaryEndpoint, "socks5://127.0.0.1:7890");
  assert.equal(ffManual.isLocalProxy, true);
  assert.deepEqual(ffManual.bypassList, ["localhost", "127.0.0.1", ".local"]);

  const ffNone = normalizeProxyConfig({ value: { proxyType: "none" } });
  assert.equal(ffNone.mode, "direct");

  const ffPac = normalizeProxyConfig({
    value: { proxyType: "autoConfig", autoConfigUrl: "http://127.0.0.1:7890/proxy.pac" },
  });
  assert.equal(ffPac.mode, "pac_script");
  assert.equal(ffPac.pacUrl, "http://127.0.0.1:7890/proxy.pac");
});
