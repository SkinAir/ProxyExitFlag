import { findClashRouteForHost } from "./clash-api.js";
import { getCountryNameZh, inferCountryFromNodeName } from "./countries.js";
import {
  extractHostname,
  isFakeIP,
  isLocalHostname,
  isLoopbackIP,
  isPrivateOrLocalIP,
  parseUrlSafe,
  stripBrackets,
} from "./net-utils.js";
import { describeChromeProxyForUrl } from "./proxy-matcher.js";
import { classifySplitDomain, findUserOverride } from "./split-rules.js";

function analyzeObservedPeer(observedPeerIp, chromeRoute) {
  if (!observedPeerIp) {
    return { kind: "none", ip: "", label: "未捕获连接（缓存页或未刷新）" };
  }
  const clean = stripBrackets(observedPeerIp).toLowerCase();
  if (isFakeIP(clean)) {
    return { kind: "fake_ip", ip: clean, label: `${clean} (Fake-IP / TUN 代理)` };
  }
  if (isLoopbackIP(clean)) {
    return { kind: "proxy_peer", ip: clean, label: `${clean} (本机代理端口)` };
  }
  if (chromeRoute && chromeRoute.chromeAction === "PROXY") {
    if (chromeRoute.host && clean === chromeRoute.host.toLowerCase()) {
      return { kind: "proxy_peer", ip: clean, label: `${clean} (远程代理服务器)` };
    }
    if (!chromeRoute.isLocalProxy) {
      const hostHint = chromeRoute.host ? ` · ${chromeRoute.host}` : "";
      return { kind: "proxy_peer", ip: clean, label: `${clean} (远程代理服务器${hostHint})` };
    }
    if (isPrivateOrLocalIP(clean)) {
      return { kind: "private_peer", ip: clean, label: `${clean} (内网/局域网代理)` };
    }
    return { kind: "direct_public", ip: clean, label: `${clean} (绕过本地代理直连)` };
  }
  if (isPrivateOrLocalIP(clean)) {
    return { kind: "private_peer", ip: clean, label: `${clean} (内网/局域网地址)` };
  }
  return { kind: "public", ip: clean, label: `${clean} (直连远程服务器)` };
}

function makeFallbackExit(label = "检测失败") {
  return {
    ip: "",
    countryCode: "UNKNOWN",
    countryName: label,
    region: "",
    city: "",
    isp: "",
    asn: "",
    provider: "",
  };
}

/**
 * Pure deterministic route & exit resolver for a browser tab.
 * Combines Chrome proxy settings, PAC decision, webRequest peer IP,
 * optional Clash External Controller snapshot, dual-probe exit IPs,
 * user per-domain overrides, and target server GeoIP.
 */
export function resolveTabRoute({
  url,
  proxyConfig = { mode: "system" },
  pacEvalResult = null,
  observedPeerIp = null,
  probeState = null,
  clashSnapshot = null,
  targetInfo = null,
  settings = {},
}) {
  const urlObj = parseUrlSafe(url);
  const hostname = extractHostname(url);

  if (!urlObj || !hostname) {
    return {
      status: "unsupported",
      message: "当前页面为浏览器内部页或本地文件，无对外网络出口。",
      proxyConfig,
      probeState,
    };
  }

  const chromeRoute = describeChromeProxyForUrl(proxyConfig, urlObj, pacEvalResult);
  const peer = analyzeObservedPeer(observedPeerIp, chromeRoute);
  const globalExit = probeState && probeState.globalExit ? probeState.globalExit : null;
  const domesticExit = probeState && probeState.domesticExit ? probeState.domesticExit : null;
  const isSplitTunnel = Boolean(probeState && probeState.isSplitTunnel);

  // 1. Local / LAN target
  if (isLocalHostname(hostname)) {
    return {
      status: "lan",
      hostname,
      url,
      routeKind: "lan",
      routeBadge: "本地 / 局域网",
      routeReason: "目标为本机或局域网地址，不经过公网出口",
      routeSource: "local_host",
      exit: {
        ip: hostname,
        countryCode: "LAN",
        countryName: "本地 / 局域网",
        region: "",
        city: "",
        isp: "内网直连",
        asn: "",
        provider: "本地网络",
      },
      chromeRoute,
      peer,
      proxyConfig,
      probeState,
      clashMatch: null,
      targetInfo,
      userOverride: findUserOverride(hostname, settings.domainOverrides),
      updatedAt: Date.now(),
    };
  }

  // Helper to assemble standard resolved result
  const buildResult = ({
    routeKind,
    routeBadge,
    routeReason,
    routeSource,
    exit,
    clashMatch = null,
    nodeName = "",
    inferredFromNode = false,
  }) => ({
    status: exit && exit.countryCode !== "UNKNOWN" ? "ok" : "error",
    hostname,
    url,
    routeKind,
    routeBadge,
    routeReason,
    routeSource,
    exit: exit || makeFallbackExit(),
    nodeName,
    inferredFromNode,
    chromeRoute,
    peer,
    proxyConfig,
    probeState,
    clashMatch,
    targetInfo,
    userOverride: findUserOverride(hostname, settings.domainOverrides),
    updatedAt: Date.now(),
  });

  // 2. User explicit per-domain display correction (does not alter browser proxy traffic)
  const override = findUserOverride(hostname, settings.domainOverrides);
  if (override) {
    if (override.mode === "direct") {
      return buildResult({
        routeKind: "direct",
        routeBadge: "显示纠偏 · 直连",
        routeReason: `已手动纠偏 ${override.domain} 的显示出口为本地直连（不改变实际流量）`,
        routeSource: "user_override",
        exit: domesticExit || globalExit || makeFallbackExit(),
      });
    }
    if (override.mode === "proxy") {
      return buildResult({
        routeKind: "proxy",
        routeBadge: "显示纠偏 · 代理",
        routeReason: `已手动纠偏 ${override.domain} 的显示出口为代理出口（不改变实际流量）`,
        routeSource: "user_override",
        exit: globalExit || domesticExit || makeFallbackExit(),
      });
    }
  }

  // 3. Explicit browser-level proxy bypass (BypassList, PAC DIRECT, or observed direct public peer while local proxy active)
  const explicitBrowserBypass =
    (proxyConfig.mode === "fixed_servers" && chromeRoute.chromeAction === "DIRECT") ||
    (proxyConfig.mode === "pac_script" && chromeRoute.chromeAction === "DIRECT") ||
    peer.kind === "direct_public";

  if (explicitBrowserBypass) {
    return buildResult({
      routeKind: "direct",
      routeBadge: "规则直连",
      routeReason:
        peer.kind === "direct_public"
          ? `浏览器直接连接远程 IP (${peer.ip})，未经过本地代理`
          : chromeRoute.reason,
      routeSource: "chrome_bypass",
      exit: domesticExit || globalExit || makeFallbackExit(),
    });
  }

  // 4. Optional Clash / Mihomo External Controller live connection match
  const clashMatch =
    clashSnapshot && Array.isArray(clashSnapshot.connections)
      ? findClashRouteForHost(clashSnapshot.connections, hostname)
      : null;

  if (clashMatch && clashMatch.matched) {
    const ruleText = clashMatch.rule
      ? `${clashMatch.rule}${clashMatch.rulePayload ? `(${clashMatch.rulePayload})` : ""}`
      : "Clash 规则";

    if (clashMatch.isReject) {
      return buildResult({
        routeKind: "reject",
        routeBadge: "Clash 已拦截",
        routeReason: `${ruleText} → REJECT`,
        routeSource: "clash_api",
        exit: makeFallbackExit("连接被拦截"),
        clashMatch,
      });
    }

    if (clashMatch.isDirect) {
      return buildResult({
        routeKind: "direct",
        routeBadge: "Clash 规则直连",
        routeReason: `${ruleText} → DIRECT`,
        routeSource: "clash_api",
        exit: domesticExit || globalExit || makeFallbackExit(),
        clashMatch,
        nodeName: "DIRECT",
      });
    }

    // Proxy chain in Clash (e.g. ["🇺🇸 美国 02", "OpenAI"])
    const leafNode = clashMatch.leafNode || clashMatch.groupNode || "Proxy";
    const inferredCC = inferCountryFromNodeName(leafNode);
    if (inferredCC && globalExit && inferredCC !== globalExit.countryCode) {
      return buildResult({
        routeKind: "proxy",
        routeBadge: "Clash 节点分流",
        routeReason: `${ruleText} → ${clashMatch.chains.join(" ← ")}`,
        routeSource: "clash_api_node",
        exit: {
          ip: "",
          countryCode: inferredCC,
          countryName: getCountryNameZh(inferredCC),
          region: "",
          city: "",
          isp: `独立策略节点：${leafNode}`,
          asn: "",
          provider: "Clash API",
        },
        clashMatch,
        nodeName: leafNode,
        inferredFromNode: true,
      });
    }

    return buildResult({
      routeKind: "proxy",
      routeBadge: "Clash 代理出口",
      routeReason: `${ruleText} → ${clashMatch.chains.join(" ← ")}`,
      routeSource: "clash_api",
      exit: globalExit || domesticExit || makeFallbackExit(),
      clashMatch,
      nodeName: leafNode,
    });
  }

  // 5. Unified Exit (Global proxy, Direct without TUN, or single surviving probe)
  if (!isSplitTunnel) {
    const unifiedExit = globalExit || domesticExit;
    if (!unifiedExit) {
      return buildResult({
        routeKind: "unknown",
        routeBadge: "检测失败",
        routeReason: "无法连接出口探测节点，请检查网络或代理状态",
        routeSource: "probe_failed",
        exit: makeFallbackExit(),
      });
    }

    if (chromeRoute.chromeAction === "DIRECT") {
      return buildResult({
        routeKind: "direct",
        routeBadge: "浏览器直连",
        routeReason: "当前为直接连接模式，所有网页均走本地原始出口",
        routeSource: "chrome_direct",
        exit: domesticExit || globalExit,
      });
    }

    if (chromeRoute.chromeAction === "PROXY") {
      return buildResult({
        routeKind: "proxy",
        routeBadge: "全局代理",
        routeReason: `${chromeRoute.reason}，国内与海外探测出口一致`,
        routeSource: "unified_proxy",
        exit: globalExit || domesticExit,
      });
    }

    if (peer.kind === "fake_ip") {
      return buildResult({
        routeKind: "proxy",
        routeBadge: "TUN 全局代理",
        routeReason: "检测到 Fake-IP 虚拟网段，所有流量统一经代理出口",
        routeSource: "tun_global",
        exit: globalExit || domesticExit,
      });
    }

    if (chromeRoute.chromeAction === "SYSTEM" && peer.kind === "proxy_peer") {
      return buildResult({
        routeKind: "proxy",
        routeBadge: "系统全局代理",
        routeReason: `跟随系统代理 (${peer.ip})，国内与海外探测出口一致`,
        routeSource: "system_global_proxy",
        exit: globalExit || domesticExit,
      });
    }

    return buildResult({
      routeKind: "direct",
      routeBadge: proxyConfig.mode === "system" ? "系统默认出口" : "统一出口",
      routeReason:
        proxyConfig.mode === "system"
          ? "跟随系统网络设置，国内与海外探测出口一致"
          : "当前国内与海外探测出口一致",
      routeSource: "unified_system",
      exit: unifiedExit,
    });
  }

  // 6. Split-Tunnel Mode Detected (domesticExit.ip !== globalExit.ip)
  // Covers SwitchyOmega -> Clash Rule mode, System Proxy -> Clash Rule mode, TUN Split mode, and PAC fallback.
  const splitVerdict = classifySplitDomain(
    hostname,
    domesticExit ? domesticExit.countryCode : "",
    targetInfo ? targetInfo.geo : null
  );

  if (splitVerdict.decision === "DIRECT") {
    return buildResult({
      routeKind: "direct",
      routeBadge: "分流直连",
      routeReason: splitVerdict.reason,
      routeSource: `split_${splitVerdict.source}`,
      exit: domesticExit,
    });
  }

  return buildResult({
    routeKind: "proxy",
    routeBadge: "代理出口",
    routeReason: splitVerdict.reason,
    routeSource: `split_${splitVerdict.source}`,
    exit: globalExit,
  });
}
