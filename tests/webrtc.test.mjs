import assert from "node:assert/strict";
import test from "node:test";
import { applyWebRtcPolicy, normalizeWebRtcPolicy, readWebRtcStatus } from "../lib/webrtc.js";

function makeMockChromePrivacy(initial = { value: "default", levelOfControl: "controllable_by_this_extension" }) {
  let state = { ...initial };
  const calls = [];
  const chromeApi = {
    privacy: {
      network: {
        webRTCIPHandlingPolicy: {
          async get() {
            return { ...state };
          },
          async set({ value }) {
            calls.push({ op: "set", value });
            if (state.levelOfControl !== "controlled_by_other_extensions") {
              state = { value, levelOfControl: "controlled_by_this_extension" };
            }
          },
          async clear() {
            calls.push({ op: "clear" });
            if (state.levelOfControl === "controlled_by_this_extension") {
              state = { value: "default", levelOfControl: "controllable_by_this_extension" };
            }
          },
        },
      },
    },
  };
  return { chromeApi, calls };
}

test("webrtc: apply strict policy sets disable_non_proxied_udp and off clears cleanly", async () => {
  const { chromeApi, calls } = makeMockChromePrivacy();

  const strict = await applyWebRtcPolicy("disable_non_proxied_udp", chromeApi);
  assert.equal(strict.available, true);
  assert.equal(strict.desiredPolicy, "disable_non_proxied_udp");
  assert.equal(strict.effectiveValue, "disable_non_proxied_udp");
  assert.equal(strict.controlledByThis, true);
  assert.equal(strict.shortLabel, "已开启 · 严格");

  const cleared = await applyWebRtcPolicy("off", chromeApi);
  assert.equal(cleared.desiredPolicy, "off");
  assert.equal(cleared.effectiveValue, "default");
  assert.equal(cleared.controlledByThis, false);
  assert.equal(cleared.shortLabel, "未开启");

  assert.deepEqual(calls, [
    { op: "set", value: "disable_non_proxied_udp" },
    { op: "clear" },
  ]);
});

test("webrtc: detects conflict when another WebRTC extension holds control", async () => {
  const { chromeApi } = makeMockChromePrivacy({
    value: "default_public_interface_only",
    levelOfControl: "controlled_by_other_extensions",
  });

  const passive = await readWebRtcStatus("off", chromeApi);
  assert.equal(passive.controlledByOther, true);
  assert.equal(passive.shortLabel, "其他扩展生效 · 平衡");

  const conflict = await applyWebRtcPolicy("disable_non_proxied_udp", chromeApi);
  assert.equal(conflict.controlledByOther, true);
  assert.equal(conflict.controlledByThis, false);
  assert.match(conflict.shortLabel, /被其他扩展接管/);
});

test("webrtc: detects older extension or browser policy still active underneath when off", async () => {
  const { chromeApi } = makeMockChromePrivacy({
    value: "disable_non_proxied_udp",
    levelOfControl: "controllable_by_this_extension",
  });

  const status = await readWebRtcStatus("off", chromeApi);
  assert.equal(status.controlledByThis, false);
  assert.equal(status.controlledByOther, false);
  assert.equal(status.externalPolicyActive, true);
  assert.equal(status.shortLabel, "外部生效 · 严格");
});

test("webrtc: unknown policy normalizes safely to off", () => {
  assert.equal(normalizeWebRtcPolicy("bogus"), "off");
  assert.equal(normalizeWebRtcPolicy("default_public_interface_only"), "default_public_interface_only");
});
