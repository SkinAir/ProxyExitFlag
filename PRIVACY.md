# Privacy Policy / 隐私政策 — ProxyExitFlag

Last updated / 最后更新日期：2026-12-31

**ProxyExitFlag（代理出口国旗）** is an open-source Chromium browser extension designed to display the real outbound exit country flag of the active tab, inspect exit IP purity, and optionally apply Chromium's native WebRTC IP leak protection. We do **not** operate any backend server and do **not** collect, store, sell, or share your personal data or browsing history.

**代理出口国旗 · ProxyExitFlag** 是一款完全开源的 Chromium 浏览器扩展，用于实时识别当前标签页的真实出站出口国家/地区、按需查看出口 IP 纯净度，以及可选启用 Chromium 原生 WebRTC 防 IP 泄漏保护。本项目**不架设任何自有后台服务器**，**不采集、不存储、不出售也不共享**用户的个人身份信息或浏览历史。

---

## 1. Data Processed Locally / 本地处理的数据

All extension settings and transient diagnostic caches remain strictly inside your browser:

- **Local settings (`chrome.storage.local`)**: Auto-refresh interval, toolbar badge toggle, IP purity source preference, target server pin preference, WebRTC policy choice, optional local Clash/Mihomo controller address & secret, and optional per-domain display corrections.
- **Session cache (`chrome.storage.session`)**: Short-lived exit IP probe results, bounded tab peer IP map (max 50 entries), and 30-minute IP purity summaries (max 16 entries). Cleared automatically when the browser session ends.
- **Active tab hostname & Chrome proxy configuration**: Read in memory solely to compute the toolbar flag and route diagnostics for the active tab. Never uploaded to any developer-controlled server.

---

## 2. Third-Party Public Network Requests / 第三方公开接口请求

To provide real-time exit detection, DNS lookup, and IP purity checks, the extension makes direct HTTPS requests from your browser to public third-party APIs:

- **Outbound exit IP & geolocation probes**: `api.ip.sb`, `ipwho.is`, `ipinfo.io`, `www.cloudflare.com/cdn-cgi/trace`, `ipservice.ws.126.net`, `api.live.bilibili.com`, `r.inews.qq.com`, `myip.ipip.net`. Only standard HTTP requests needed to reflect your outbound IP are sent.
- **Target website DNS lookup (DoH)**: `dns.alidns.com`, `doh.pub`, `cloudflare-dns.com`. Only the active tab's **hostname** (never full URLs, query parameters, cookies, or page contents) is queried when resolving A/AAAA/CNAME records or split-tunnel GeoIP.
- **On-demand IP purity checks** (only triggered when you open the popup or click re-check/deep verify): `my.ippure.com`, `proxycheck.io`, `ippure.io`, and (on manual "Deep Verify" click only) `ipok.io`. Only the current exit IP address is queried.
- **Optional local Clash/Mihomo API** (disabled by default): Only queried when explicitly enabled by the user, targeting the user's configured local controller URL.

---

## 3. Permissions Usage / 权限用途说明

- `proxy`: Read-only inspection of Chrome's active proxy mode (`chrome.proxy.settings.get` / `onChange`). The extension **never modifies** browser proxy settings.
- `tabs`: Read the active tab's URL hostname to update the per-tab toolbar country flag icon and tooltip.
- `webRequest` + `<all_urls>`: Read-only observation of `main_frame` response peer IP (`details.ip`) to distinguish direct connections, local proxy loops, remote proxies, and Fake-IP/TUN ranges, plus direct `fetch()` to public IP/DoH/purity APIs and optional local Clash controller. The extension does not inject content scripts or read webpage DOM/cookies/headers.
- `storage`: Persist user preferences locally and cache short-lived session probe results.
- `alarms`: Trigger optional periodic background exit IP refresh.
- `offscreen`: Temporarily host the declared MV3 isolated `sandbox` page when evaluating local inline PAC scripts (`pacScript.data`), automatically closed after 12 seconds of idle time.
- `privacy`: Apply or clear Chromium's native `webRTCIPHandlingPolicy` strictly when explicitly toggled by the user.

---

## 4. Data Sharing & Monetization / 数据共享声明

We **never** sell, transfer, or monetize user data, do **not** embed third-party analytics/telemetry/ads, and do **not** execute remotely hosted code.

---

## 5. Source Code & Contact / 开源审计与联系

Full source code is publicly auditable at:  
https://github.com/SkinAir/ProxyExitFlag

For privacy questions or issues, please open an issue at:  
https://github.com/SkinAir/ProxyExitFlag/issues
