import { stripBrackets } from "./net-utils.js";

/**
 * High-confidence overseas domains commonly routed through proxy in split-tunnel rules.
 * Intentionally excludes dual-region sites (e.g. apple.com, microsoft.com, bing.com, steam)
 * so dynamic GeoIP or Clash API handles them accurately.
 */
export const KNOWN_PROXY_DOMAINS = new Set([
  "google.com",
  "googleapis.com",
  "googleusercontent.com",
  "gstatic.com",
  "gmail.com",
  "youtube.com",
  "youtu.be",
  "ytimg.com",
  "github.com",
  "githubusercontent.com",
  "github.io",
  "openai.com",
  "chatgpt.com",
  "oaistatic.com",
  "anthropic.com",
  "claude.ai",
  "x.com",
  "twitter.com",
  "twimg.com",
  "t.me",
  "telegram.org",
  "wikipedia.org",
  "wikimedia.org",
  "reddit.com",
  "redd.it",
  "discord.com",
  "discord.gg",
  "ip.me",
  "ip.sb",
  "ipinfo.io",
  "ipwho.is",
  "cloudflare.com",
  "netflix.com",
  "spotify.com",
  "instagram.com",
  "facebook.com",
  "fbcdn.net",
  "whatsapp.com",
  "huggingface.co",
  "medium.com",
  "substack.com",
  "stackoverflow.com",
  "npmjs.org",
  "pypi.org",
  "docker.com",
  "vercel.app",
  "pages.dev",
  "workers.dev",
  "notion.so",
  "figma.com",
  "slack.com",
  "twitch.tv",
  "quora.com",
  "nytimes.com",
  "bbc.com",
  "reuters.com",
  "bloomberg.com",
  "proton.me",
  "protonvpn.com",
  "perplexity.ai",
  "cursor.com",
  "gemini.google.com",
]);

/**
 * High-confidence mainland China domains routinely matched DIRECT in geosite-cn / Clash rules.
 */
export const KNOWN_CN_DIRECT_DOMAINS = new Set([
  "baidu.com",
  "bdstatic.com",
  "baidubce.com",
  "qq.com",
  "gtimg.com",
  "wechat.com",
  "tencent.com",
  "qcloud.com",
  "myqcloud.com",
  "bilibili.com",
  "bilivideo.com",
  "hdslb.com",
  "taobao.com",
  "tmall.com",
  "alicdn.com",
  "aliyun.com",
  "aliyuncs.com",
  "alipay.com",
  "1688.com",
  "jd.com",
  "360buyimg.com",
  "zhihu.com",
  "zhimg.com",
  "weibo.com",
  "sinaimg.cn",
  "douyin.com",
  "iesdouyin.com",
  "bytedance.com",
  "toutiao.com",
  "volcengine.com",
  "xiaohongshu.com",
  "xhscdn.com",
  "163.com",
  "126.com",
  "126.net",
  "netease.com",
  "meituan.com",
  "dianping.com",
  "ctrip.com",
  "csdn.net",
  "gitee.com",
  "douban.com",
  "iqiyi.com",
  "youku.com",
  "kuaishou.com",
  "pinduoduo.com",
  "mi.com",
  "xiaomi.com",
  "huawei.com",
  "amap.com",
  "ele.me",
  "sohu.com",
  "ifeng.com",
  "huya.com",
  "douyu.com",
  "58.com",
  "bosszhipin.com",
  "yuque.com",
  "wps.com",
  "dingtalk.com",
  "deepseek.com",
  "kimi.com",
  "moonshot.cn",
  "feishu.cn",
  "juejin.cn",
  "36kr.com",
  "ithome.com",
  "smzdm.com",
  "v2ex.com",
]);

export function matchDomainSet(hostname, domainSet) {
  const h = stripBrackets(hostname).toLowerCase();
  if (!h) return null;
  if (domainSet.has(h)) return h;
  const parts = h.split(".");
  for (let i = 1; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join(".");
    if (domainSet.has(candidate)) return candidate;
  }
  return null;
}

export function normalizeOverridePattern(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^\*\./, "")
    .replace(/^\./, "");
}

/**
 * Looks up a user custom domain override ("direct" | "proxy").
 * Matches exact host first, then parent suffixes (e.g. "example.com" matches "a.b.example.com").
 */
export function findUserOverride(hostname, overrides = {}) {
  if (!hostname || !overrides || typeof overrides !== "object") return null;
  const h = stripBrackets(hostname).toLowerCase();
  if (overrides[h]) {
    return { domain: h, mode: overrides[h] };
  }
  const parts = h.split(".");
  for (let i = 1; i < parts.length; i++) {
    const candidate = parts.slice(i).join(".");
    if (overrides[candidate]) {
      return { domain: candidate, mode: overrides[candidate] };
    }
  }
  return null;
}

/**
 * Classifies whether a domain takes DIRECT (domesticExit) or PROXY (globalExit)
 * when the browser's upstream proxy is confirmed to be split-tunneling
 * (domesticExit.ip !== globalExit.ip).
 */
export function classifySplitDomain(hostname, domesticCountryCode, targetServerGeo = null) {
  const h = stripBrackets(hostname).toLowerCase();
  const domesticCC = String(domesticCountryCode || "").toUpperCase();

  // 1. High-confidence overseas domains (always proxy in standard split setups)
  const proxyMatch = matchDomainSet(h, KNOWN_PROXY_DOMAINS);
  if (proxyMatch) {
    return {
      decision: "PROXY",
      source: "known_proxy_domain",
      reason: `海外常见域名 (${proxyMatch})，走代理分流`,
      confidence: "high",
    };
  }

  // 2. Mainland China TLD & well-known CN direct domains when local direct exit is CN
  if (domesticCC === "CN") {
    if (h.endsWith(".cn") || h.endsWith(".xn--fiqs8s") || h.endsWith(".xn--fiqz9s")) {
      return {
        decision: "DIRECT",
        source: "cn_tld",
        reason: ".cn 国内域名，走本地直连分流",
        confidence: "high",
      };
    }
    const cnMatch = matchDomainSet(h, KNOWN_CN_DIRECT_DOMAINS);
    if (cnMatch) {
      return {
        decision: "DIRECT",
        source: "known_cn_domain",
        reason: `国内常见域名 (${cnMatch})，走本地直连分流`,
        confidence: "high",
      };
    }
  }

  // 3. Dynamic GeoIP split rule (mirrors Clash GEOIP,CN,DIRECT / local-country DIRECT)
  const serverCC = targetServerGeo && targetServerGeo.countryCode
    ? String(targetServerGeo.countryCode).toUpperCase()
    : "";

  if (serverCC && serverCC !== "UNKNOWN" && serverCC !== "LAN" && domesticCC) {
    if (serverCC === domesticCC) {
      return {
        decision: "DIRECT",
        source: "geoip_match",
        reason: `目标服务器归属 ${serverCC}，命中分流直连 (GEOIP,${serverCC},DIRECT)`,
        confidence: "medium",
      };
    }
    return {
      decision: "PROXY",
      source: "geoip_mismatch",
      reason: `目标服务器归属 ${serverCC}（非 ${domesticCC}），命中代理分流`,
      confidence: "medium",
    };
  }

  // 4. Default fallback in split mode: overseas/proxy exit
  return {
    decision: "PROXY",
    source: "split_default",
    reason: "默认代理分流出口",
    confidence: "low",
  };
}
