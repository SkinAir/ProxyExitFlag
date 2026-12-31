export const WEBRTC_POLICIES = [
  "off",
  "disable_non_proxied_udp",
  "default_public_interface_only",
  "default_public_and_private_interfaces",
];

export const WEBRTC_POLICY_LABELS = {
  off: "未接管（浏览器默认）",
  disable_non_proxied_udp: "严格防泄漏（禁非代理 UDP）",
  default_public_interface_only: "平衡（仅默认公网接口）",
  default_public_and_private_interfaces: "宽松（仅默认公私网接口）",
  default: "浏览器默认",
};

export const WEBRTC_SHORT_LABELS = {
  off: "未开启",
  disable_non_proxied_udp: "已开启 · 严格",
  default_public_interface_only: "已开启 · 平衡",
  default_public_and_private_interfaces: "已开启 · 宽松",
};

export const WEBRTC_EFFECTIVE_SHORT = {
  disable_non_proxied_udp: "严格",
  default_public_interface_only: "平衡",
  default_public_and_private_interfaces: "宽松",
  default: "默认",
};

export function normalizeWebRtcPolicy(policy) {
  const p = String(policy || "off").trim();
  return WEBRTC_POLICIES.includes(p) ? p : "off";
}

function getWebRtcApi(chromeApi) {
  const api =
    chromeApi ||
    (typeof globalThis.browser !== "undefined" && globalThis.browser.privacy ? globalThis.browser : null) ||
    (typeof chrome !== "undefined" ? chrome : null);
  return api && api.privacy && api.privacy.network && api.privacy.network.webRTCIPHandlingPolicy
    ? api.privacy.network.webRTCIPHandlingPolicy
    : null;
}

export function buildWebRtcStatus(desiredPolicy, settingDetails = null, available = true) {
  const desired = normalizeWebRtcPolicy(desiredPolicy);
  if (!available) {
    return {
      available: false,
      desiredPolicy: desired,
      effectiveValue: "default",
      levelOfControl: "not_controllable",
      controlledByThis: false,
      controlledByOther: false,
      externalPolicyActive: false,
      shortLabel: "当前浏览器不支持",
      statusHint: "当前浏览器未开放 privacy.network.webRTCIPHandlingPolicy API",
    };
  }

  const effectiveValue = (settingDetails && settingDetails.value) || "default";
  const levelOfControl = (settingDetails && settingDetails.levelOfControl) || "controllable_by_this_extension";
  const controlledByThis = levelOfControl === "controlled_by_this_extension";
  const controlledByOther = levelOfControl === "controlled_by_other_extensions";
  const externalPolicyActive =
    !controlledByThis &&
    !controlledByOther &&
    desired === "off" &&
    effectiveValue !== "default";

  let shortLabel = WEBRTC_SHORT_LABELS[desired] || "未开启";
  let statusHint = WEBRTC_POLICY_LABELS[desired] || "";

  if (controlledByOther) {
    const effTag = WEBRTC_EFFECTIVE_SHORT[effectiveValue] || effectiveValue;
    shortLabel = desired === "off" ? `其他扩展生效 · ${effTag}` : "⚠ 被其他扩展接管";
    statusHint =
      desired === "off"
        ? `当前由其他扩展控制（${WEBRTC_POLICY_LABELS[effectiveValue] || effectiveValue}），禁用旧 WebRTC 插件后可由本扩展接管`
        : "当前正被其他扩展占用 WebRTC 策略，请先禁用旧 WebRTC 插件后即可生效";
  } else if (externalPolicyActive) {
    const effTag = WEBRTC_EFFECTIVE_SHORT[effectiveValue] || effectiveValue;
    shortLabel = `外部生效 · ${effTag}`;
    statusHint = `本扩展未接管，当前由浏览器或更早安装的 WebRTC 扩展生效（${WEBRTC_POLICY_LABELS[effectiveValue] || effectiveValue}）；建议禁用旧插件后由本扩展统一管理`;
  } else if (desired !== "off" && controlledByThis) {
    statusHint = `本扩展已生效：${WEBRTC_POLICY_LABELS[effectiveValue] || effectiveValue}`;
  } else if (levelOfControl === "not_controllable") {
    shortLabel = "受策略锁定";
    statusHint = "浏览器策略已锁定 WebRTC 设置，扩展无法修改";
  }

  return {
    available: true,
    desiredPolicy: desired,
    effectiveValue,
    levelOfControl,
    controlledByThis,
    controlledByOther,
    externalPolicyActive,
    shortLabel,
    statusHint,
  };
}

export async function readWebRtcStatus(desiredPolicy = "off", chromeApi = null) {
  const policyApi = getWebRtcApi(chromeApi);
  if (!policyApi) {
    return buildWebRtcStatus(desiredPolicy, null, false);
  }
  try {
    const details = await policyApi.get({});
    return buildWebRtcStatus(desiredPolicy, details, true);
  } catch {
    return buildWebRtcStatus(desiredPolicy, null, false);
  }
}

export async function applyWebRtcPolicy(desiredPolicy = "off", chromeApi = null) {
  const desired = normalizeWebRtcPolicy(desiredPolicy);
  const policyApi = getWebRtcApi(chromeApi);
  if (!policyApi) {
    return buildWebRtcStatus(desired, null, false);
  }

  try {
    if (desired === "off") {
      await policyApi.clear({});
    } else {
      await policyApi.set({ value: desired });
    }
  } catch {
    // May fail silently if locked by enterprise policy or another extension; read back actual state
  }

  return readWebRtcStatus(desired, chromeApi);
}
