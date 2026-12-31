# 代理出口国旗 · ProxyExitFlag

<p align="center">
  <img src="icons/icon128.png" width="88" alt="ProxyExitFlag Logo" />
</p>

<p align="center">
  <strong>完全独立运行的实时请求出口国旗、IP 纯净度与 WebRTC 防泄漏扩展（Chromium & Firefox / Manifest V3）</strong><br />
  Standalone real-time per-tab outbound exit country flag, keyless IP purity monitor & native WebRTC leak prevention for Chrome / Edge / Brave / Arc / Firefox.
</p>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/pjdnapnmhbifconajdfmjflepconpjog">
    <img src="https://img.shields.io/badge/Microsoft%20Edge%20Add--ons-In%20Review-0078d7?logo=microsoftedge&logoColor=white" alt="Microsoft Edge Add-ons" />
  </a>
  <a href="https://addons.mozilla.org/firefox/addon/proxy-exit-flag/">
    <img src="https://img.shields.io/badge/Firefox%20Add--ons-In%20Review-FF7139?logo=firefox&logoColor=white" alt="Firefox Add-ons" />
  </a>
  <a href="https://github.com/SkinAir/ProxyExitFlag/releases/latest">
    <img src="https://img.shields.io/github/v/release/SkinAir/ProxyExitFlag?label=GitHub%20Release&color=2563eb" alt="GitHub Release" />
  </a>
  <a href="https://github.com/SkinAir/ProxyExitFlag/blob/main/LICENSE">
    <img src="https://img.shields.io/github/license/SkinAir/ProxyExitFlag?color=10b981" alt="MIT License" />
  </a>
  <a href="https://github.com/SkinAir/ProxyExitFlag/blob/main/PRIVACY.md">
    <img src="https://img.shields.io/badge/Privacy-Zero%20Tracking-0ea5e9" alt="Privacy Policy" />
  </a>
</p>

---

## 为什么做这个扩展？ / Why ProxyExitFlag?

传统的「网站服务器国旗」类扩展显示的是**目标网站服务器所在国家**（例如访问 `ip.me` 时显示瑞士 🇨🇭，因为网站托管在瑞士）。

而在使用本地代理、规则分流（如 Clash / Mihomo / Sing-box / V2Ray / VPN）或浏览器代理切换工具（如 Proxy SwitchyOmega）时，我们真正关心的是：**当前这个标签页的流量，究竟是从哪个国家/地区的出口发出去的？**

**ProxyExitFlag 完全独立运行，不依赖任何第三方代理插件**：

- 访问 `ip.me` / `github.com` / `chatgpt.com` → 流量走代理出口 → 工具栏显示 **🇯🇵 日本**（当前实际出站地区国旗）
- 访问 `baidu.com` / `bilibili.com` / 国内站点 → 命中本地直连分流 → 工具栏实时显示 **🇨🇳 中国**（本地原始出口地区国旗）
- 无论通过系统设置、浏览器代理切换工具还是上游代理客户端切换代理/节点 → 扩展自动感知浏览器代理状态变化并定时/按需重新探测出口，无需任何手工联动
- 同时在弹窗底部保留了**目标网站服务器归属地、A/AAAA 记录、CNAME 与一键 PING/TCP 测试**（支持点击图钉按钮 📌 固定默认展开），方便一眼对比「我的出口」与「目标服务器」

---

## 界面预览 / Screenshots

<p align="center">
  <img src="docs/preview-toolbar.png" alt="浏览器右上角工具栏共存展示" width="100%" /><br />
  <sub><strong>工具栏共存效果</strong>：独立运行于浏览器右上角，与代理切换插件并排共存，实时展示当前标签页的真实出站国旗（示例截图均使用公共/文档保留 IP）</sub>
</p>

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/preview-proxy.png" alt="代理分流出口（海外网站）" /><br />
      <sub><strong>代理出口 & IP 纯净度</strong><br />ip.me 走日本代理出口，附多源纯净度与瑞士服务器对比</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/preview-direct.png" alt="本地直连出口（国内网站）" /><br />
      <sub><strong>分流直连 & 固定展开服务器信息</strong><br />baidu.com 走本地直连出口，支持 📌 固定默认展开目标服务器</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/preview-settings-dark.png" alt="设置与 Clash 控制器（深色模式）" /><br />
      <sub><strong>深色模式 & 设置面板</strong><br />支持纯净度源切换、Clash 控制器与域名显示纠偏</sub>
    </td>
  </tr>
</table>

---

## 核心特性 / Features

- **完全独立运行，零外部依赖**：仅使用浏览器标准 `chrome.proxy` 与 `webRequest` API 自动感知网络路由变化，兼容直连、系统代理、PAC 与各类浏览器代理管理扩展，无需与任何特定插件绑定。
- **双出口并行探测（自动识别分流 vs 全局）**：并行探测海外出口（`IP.SB` → `ipwho.is` → `ipinfo.io` → `Cloudflare Trace`）与国内直连出口（`网易定位` → `Bilibili` → `腾讯定位` → `IPIP.NET`）：
  - 两者 IP 一致 → 精准判定为**统一出口 / 全局代理 / 浏览器直连**
  - 两者 IP 不同 → 自动进入**分流模式**，结合 Chrome 代理规则、TCP 对端 IP、常见域名表与目标服务器 `GEOIP` 动态判定当前标签页走直连还是代理
- **MV3 安全沙箱 PAC 执行器**：内置符合 Manifest V3 规范的 `offscreen` + `sandbox` 页面，在零扩展权限的隔离沙箱内直接执行当前浏览器的 PAC 脚本 `FindProxyForURL(url, host)`，精确读取每个标签页的 PAC 路由决策（`DIRECT` / `PROXY` / `SOCKS5`）。
- **Fake-IP / TUN 模式识别**：识别 Clash / Mihomo / Sing-box 的 Fake-IP 网段（`198.18.0.0/15`、`fc00::/18`）与本地代理回环对端。
- **可选 Clash / Mihomo 外部控制器精准模式**：在设置中一键探测或填写 External Controller 地址与 Secret 后，直接读取 `/connections` 实时匹配规则与策略组链路（如 `DOMAIN-SUFFIX(chatgpt.com) → 🇺🇸 美国节点`），**支持多地区分流节点精确显示不同国旗**。
- **权威多源免 Key IP 纯净度监测（零付费 / 零 API Key 配置）**：打开弹窗时按需检测当前出口 IP 纯净度，统一以直观百分比与渐变进度条呈现（越高越绿越纯净），同 IP 缓存 30 分钟：
  - **默认权威双源**：并行调用 **`IPPure.com`**（`my.ippure.com/v1/info`，欺诈风险分 + 住宅/广播属性）与 **`proxycheck.io`**（老牌商业风控库，风险分 + 机房/VPN/代理判定 + 同网段活跃设备数），保守取信避免将机房 IP 误标为住宅；异常时自动回退至 `IPPure.io`。
  - **可选黑名单补充 & 按需深度核验**：设置中可切换附带 **`IPPure.io`** 18–22 项公开黑名单明细，弹窗内提供 **「深度核验」** 按钮按需调用 **`IPOK.io`** 9 源交叉核验（Scamalytics / AbuseIPDB / IPHub 等），平时不消耗配额。
- **原生 WebRTC 防 IP 泄漏（零额外常驻内存）**：内置 Chromium 官方 `chrome.privacy.network.webRTCIPHandlingPolicy` 防护，无需再额外安装独立的 WebRTC 防泄漏插件：
  - 支持主弹窗 **一键开关严格防泄漏**（`disable_non_proxied_udp`），设置页可选 **严格 / 平衡 / 宽松 / 关闭（不接管）** 四档；
  - 默认不强行接管，自动检测是否存在其他 WebRTC 插件冲突并给出清晰提示，切换关闭时调用 `.clear()` 干净释放控制权。
- **轻量低内存原则**：零网页内容脚本注入（不向任何网页进程增加内存）、全部内存缓存采用有界 LRU 上限、PAC 隔离沙箱仅在 `pac_script` 模式下按需创建并在空闲 12 秒后自动关闭释放渲染进程。
- **单域名显示纠偏（不修改流量）**：在弹窗内可对少数冷门/双线域名手动标注显示纠偏（`自动 / 直连 / 代理`），仅修正国旗与出口归属展示，绝不改动浏览器代理设置。
- **内置 257 面离线高清国旗图标**：零外部图床依赖，圆角带轻描边适配浅色/深色工具栏；可选在国旗角落显示 `D`（直连）/ `P`（代理）微型角标。
- **零构建步骤、纯原生 MV3**：克隆仓库即可直接「加载已解压的扩展程序」，无需打包或安装依赖。

---

## 路由判定流程 / How Route Detection Works

```mermaid
flowchart TD
    A["当前标签页 URL"] --> B{"本地 / 局域网地址?"}
    B -- "是" --> L["LAN 图标（本地/局域网）"]
    B -- "否" --> C{"用户域名显示纠偏?"}
    C -- "直连 / 代理" --> U["采用显示纠偏出口（不改流量）"]
    C -- "自动" --> D["读取 Chrome 代理配置 & PAC 沙箱 & TCP 对端 IP"]
    D --> E{"浏览器显式绕过代理?<br/>(Bypass / PAC DIRECT / 直连公网对端)"}
    E -- "是" --> DIR1["本地直连出口 (domesticExit)"]
    E -- "否" --> F{"已开启 Clash/Mihomo API<br/>且命中活跃连接?"}
    F -- "DIRECT" --> DIR2["Clash 规则直连 (domesticExit)"]
    F -- "代理节点链" --> NODE["Clash 代理出口 / 多节点国旗识别"]
    F -- "未开启/未命中" --> G{"双探测 IP 是否一致?<br/>(globalExit vs domesticExit)"}
    G -- "一致" --> UNI["统一出口（直连 / 全局代理 / TUN 全局）"]
    G -- "不同 (分流模式)" --> H["域名规则 + 目标服务器 GEOIP 分流判定"]
    H -- "命中本地分流" --> DIR3["分流直连 (domesticExit)"]
    H -- "海外/默认分流" --> PRX["代理出口 (globalExit)"]
```

---

## 安装方法 / Installation

### 方式一：官方扩展商店一键安装（推荐）

- **Microsoft Edge 扩展商店**：[前往 Microsoft Edge Add-ons 安装](https://microsoftedge.microsoft.com/addons/detail/pjdnapnmhbifconajdfmjflepconpjog)（`CRX ID: pjdnapnmhbifconajdfmjflepconpjog`，已提交审核，审核通过后该链接即刻可访问）
- **Firefox 附加组件商店（AMO）**：[前往 Firefox Add-ons 安装](https://addons.mozilla.org/firefox/addon/proxy-exit-flag/)（支持 Firefox 140+ 及 Firefox for Android 142+，已提交审核，通过 `addons-linter` 零报错零警告校验，审核通过后该链接即刻可访问）

### 方式二：下载预打包发布版（GitHub Releases）

前往 [**GitHub Releases**](https://github.com/SkinAir/ProxyExitFlag/releases/latest) 下载对应浏览器版本：

- **Chrome / Edge / Brave / Arc / ego lite**：下载 `ProxyExitFlag-v*-chromium.zip` → 解压到固定目录 → 打开 `chrome://extensions/`（或 `edge://extensions/`）→ 开启 **开发者模式** → 点击 **加载已解压的扩展程序** 选择解压目录。
- **Firefox (140+)**：下载 `ProxyExitFlag-v*-firefox.zip`（原生支持 Firefox MV3，通过 Mozilla `addons-linter` 零警告校验）。

> 也可以直接克隆本仓库加载，或运行 `node scripts/build-packages.mjs` 本地重新打包 Chromium / Firefox 双端 ZIP。

### 方式三：从源码直接加载（Chromium）

1. 克隆本仓库到固定本地目录：
   ```bash
   git clone https://github.com/SkinAir/ProxyExitFlag.git
   ```
2. 打开浏览器扩展页（`chrome://extensions/` 或 `edge://extensions/`），开启右上角 **开发者模式（Developer mode）**。
3. 点击 **加载已解压的扩展程序（Load unpacked）**，选择 `ProxyExitFlag` 目录。
4. 点击工具栏拼图图标，将 **代理出口国旗 · ProxyExitFlag** 固定（Pin）到工具栏即可实时查看。

---

## 进阶用法：开启 Clash / Mihomo 精准节点模式（可选）

如果你在 Clash / Mihomo / Clash Verge 中配置了**多地区分流策略组**（例如：默认代理走日本 🇯🇵，OpenAI 走美国 🇺🇸，流媒体走香港 🇭🇰，国内走 `DIRECT` 🇨🇳）：

1. 点击工具栏国旗图标 → 点击右上角 **⚙️ 设置**。
2. 打开 **Clash / Mihomo 控制器（可选）** 开关。
3. 点击 **自动探测**（自动扫描 `9090` / `9097` / `9091` / `6170`），或手动填入你的 External Controller 地址与 Secret。
4. 点击 **测试连接** 确认连通后点击 **保存设置**。

开启后，扩展将读取本地控制器的实时连接规则与链路，自动按实际命中节点切换对应国旗，并在弹窗中展示完整匹配规则（如 `[DOMAIN-SUFFIX: chatgpt.com] 🇺🇸 美国 02 ← OpenAI`）。

---

## 项目结构 / Project Structure

```text
ProxyExitFlag/
├── manifest.json             # Manifest V3 配置
├── background.js             # Service Worker（事件监听、代理变化响应、图标渲染）
├── offscreen.html / .js      # Offscreen 文档（承载 PAC 沙箱 iframe）
├── pac-sandbox.html / .js    # MV3 隔离沙箱（安全执行 FindProxyForURL）
├── popup.html / .css / .js   # 弹窗 UI 与设置面板（自适应浅色/深色主题）
├── lib/
│   ├── countries.js          # 257 国旗索引、中文地区名、节点名国家识别
│   ├── net-utils.js          # IPv4/IPv6/CIDR/Fake-IP/内网判断工具
│   ├── pac-runner.js         # MV3 Offscreen PAC 沙箱调度器（Firefox 构建自动替换为轻量空桩）
│   ├── proxy-matcher.js      # Chromium bypassList 与 Firefox proxyType 统一规则匹配
│   ├── split-rules.js        # 分流域名分类器与域名显示纠偏
│   ├── probes.js             # 双出口并行探测与 DoH/GeoIP 查询
│   ├── purity.js             # 权威免 Key IP 纯净度监测（IPPure.com + proxycheck.io + IPPure.io / IPOK）
│   ├── webrtc.js             # 原生 WebRTC 防 IP 泄漏与冲突检测（Chrome / Edge / Firefox）
│   ├── clash-api.js          # 可选 Clash / Mihomo External Controller 客户端
│   └── route-engine.js       # 纯函数路由决策引擎（可独立单元测试）
├── scripts/
│   └── build-packages.mjs    # 一键构建 Chromium & Firefox 双端发布 ZIP
├── icons/                    # 品牌图标与 257 面 64×64 PNG 国旗图标
├── PRIVACY.md                # 中英双语隐私政策
└── tests/
    ├── route-engine.test.mjs # 路由引擎与 Firefox 代理格式单元测试（node --test）
    ├── purity.test.mjs       # 纯净度解析与多源聚合单元测试
    └── webrtc.test.mjs       # WebRTC 策略切换与冲突检测单元测试
```

---

## 运行测试 / Development & Testing

依赖 Node.js 18+（无需 `npm install`）：

```bash
node --test tests/*.test.mjs
```

---

## 隐私与安全说明 / Privacy & Security

- 所有代理配置、自定义域名规则与可选 Clash Secret 均仅保存在本地 `chrome.storage.local` / `chrome.storage.session`，**绝不上传任何第三方服务器**。
- 仅在探测出口 IP 与目标 DNS 时访问公开的 IP 归属地与 DoH 接口，不采集浏览历史或页面内容。
- PAC 脚本仅在 Manifest V3 隔离 `sandbox` 源中执行，无法访问任何 Chrome 扩展 API 或用户数据。

---

## 数据来源与致谢 / Data Sources & Acknowledgments

本扩展在零收费、免 API Key 的前提下，调用了以下免费公开接口与开源资源，特此致谢：

- **IP 纯净度与风控评估**：
  - [IPPure.com](https://ippure.com/)（`my.ippure.com/v1/info`）— 欺诈风险分、住宅/机房与原生/广播属性
  - [proxycheck.io](https://proxycheck.io/) — 商业级风险评分、代理/VPN/机房识别与同网段活跃设备数（遵循其免费 Fair-Use 额度并内置 30 分钟按 IP 缓存）
  - [IPPure.io](https://ippure.io/) — 公开黑名单/DNSBL 检查明细与回退兜底源
  - [IPOK.io](https://ipok.io/) — 按需手动触发的多库交叉深度核验（聚合 Scamalytics / AbuseIPDB / IPHub 等）
- **出口归属地与 DNS 解析**：[IP.SB](https://ip.sb/)、[ipwho.is](https://ipwho.is/)、[ipinfo.io](https://ipinfo.io/)、[Cloudflare](https://www.cloudflare.com/)、网易定位、Bilibili、腾讯定位、IPIP.NET、阿里 DNS、腾讯 DNSPod
- **国旗矢量图标**：[`lipis/flag-icons`](https://github.com/lipis/flag-icons)（MIT License）

---

## 免责声明 / Disclaimer

- **无官方关联**：本项目为独立开源工具，与上述任何第三方 API 服务商（`IPPure.com`、`proxycheck.io`、`IPPure.io`、`IPOK.io` 等）或任何代理软件/扩展均无官方隶属、授权或商业合作关系。
- **结果仅供参考**：出口地区识别、分流推断、纯净度百分比及住宅/机房判定均基于第三方公开接口数据或启发式规则生成，**仅供参考**，不构成任何业务风控、合规或匿名性保证。
- **第三方服务可用性**：所有外部免费公开接口均由对应服务商独立维护，其限流策略、免费配额、返回结构或可用性可能随时变化，本项目不对其持续可用性作出担保。
- **合规与合理使用**：本扩展仅用于网络路由诊断、出口地区查看与浏览器原生隐私防护（WebRTC 防泄漏），所有请求均由用户本机浏览器按需直接发出并带有缓存节流。请遵守所在地法律法规及各第三方接口的合理使用条款（Fair Use），切勿滥用接口。

---

## 开源协议 / License

本项目采用 [MIT License](LICENSE) 开源。国旗图标由 MIT 协议的 [`lipis/flag-icons`](https://github.com/lipis/flag-icons) 渲染生成，详见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
