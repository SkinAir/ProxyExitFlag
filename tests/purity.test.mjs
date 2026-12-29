import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregatePurityResults,
  classifyPurityLevel,
  parseIpPureComResponse,
  parseIpPureIoResponse,
  parseIpokResponse,
  parseProxyCheckResponse,
} from "../lib/purity.js";

test("purity: authoritative fusion (IPPure.com + proxycheck.io) overrides optimistic IPPure.io", () => {
  const com = parseIpPureComResponse(
    { ip: "203.0.113.88", fraudScore: 45, isResidential: false, isBroadcast: false },
    "203.0.113.88"
  );
  const pc = parseProxyCheckResponse(
    {
      status: "ok",
      "203.0.113.88": { proxy: "no", type: "Hosting", risk: 33, devices: { address: 0, subnet: 11 } },
    },
    "203.0.113.88"
  );
  const io = parseIpPureIoResponse(
    {
      ok: true,
      ip: "203.0.113.88",
      network: { type: "宽带运营商", typeKey: "isp", origin: "native" },
      purity: {
        score: 92,
        checks: [
          { source: "Tor", status: "clear" },
          { source: "FFraud · neighborhood", status: "hit" },
        ],
      },
    },
    "203.0.113.88"
  );

  const agg = aggregatePurityResults("203.0.113.88", [io, pc, com]);
  assert.equal(agg.status, "ok");
  // Weighted risk = round(45*0.55 + 33*0.45) = 40 -> purityScore = 60%
  assert.equal(agg.riskScore, 40);
  assert.equal(agg.purityScore, 60);
  assert.equal(agg.level, "good");
  // Must conservatively classify as Hosting/Non-residential, NOT residential!
  assert.equal(agg.isResidential, false);
  assert.equal(agg.ipTypeLabel, "机房 / 非住宅");
  assert.equal(agg.isNative, true);
  assert.equal(agg.subnetDevices, 11);
  assert.equal(agg.checkedCount, 2);
  assert.deepEqual(agg.hits, ["FFraud · neighborhood"]);
  // Source chips sorted by authority: IPPure.com -> proxycheck -> IPPure.io
  assert.deepEqual(
    agg.sources.map((s) => s.providerKey),
    ["ippure_com", "proxycheck", "ippure_io"]
  );
});

test("purity: clean residential IP yields high green percentage", () => {
  const com = parseIpPureComResponse(
    { ip: "198.51.100.66", fraudScore: 8, isResidential: true, isBroadcast: false },
    "198.51.100.66"
  );
  const pc = parseProxyCheckResponse(
    {
      status: "ok",
      "198.51.100.66": { proxy: "no", type: "Residential", risk: 0, devices: { address: 0, subnet: 0 } },
    },
    "198.51.100.66"
  );

  const agg = aggregatePurityResults("198.51.100.66", [com, pc]);
  assert.equal(agg.purityScore, 96);
  assert.equal(agg.level, "excellent");
  assert.equal(agg.isResidential, true);
  assert.equal(agg.ipTypeLabel, "住宅宽带");
  assert.equal(agg.isNative, true);
  assert.equal(agg.subnetDevices, 0);
});

test("purity: split-tunnel mismatched IPPure.com is cleanly skipped while proxycheck still scores", () => {
  const comSkipped = parseIpPureComResponse(
    { ip: "203.0.113.88", fraudScore: 45, isResidential: false, isBroadcast: false },
    "198.51.100.66"
  );
  assert.equal(comSkipped, null);

  const pc = parseProxyCheckResponse(
    { status: "ok", "198.51.100.66": { proxy: "no", type: "Residential", risk: 5 } },
    "198.51.100.66"
  );
  const agg = aggregatePurityResults("198.51.100.66", [comSkipped, pc]);
  assert.equal(agg.purityScore, 95);
  assert.equal(agg.sources.length, 1);
  assert.equal(agg.sources[0].providerKey, "proxycheck");
});

test("purity: proxycheck VPN detection & IPOK 9-source deep verify", () => {
  const pcVpn = parseProxyCheckResponse(
    { status: "ok", "192.0.2.5": { proxy: "yes", type: "VPN", risk: 66 } },
    "192.0.2.5"
  );
  const ipok = parseIpokResponse(
    {
      geo: { ip: "192.0.2.5" },
      ipType: "hosting",
      risk: 58,
      riskBreakdown: { contributors: [{ source: "Scamalytics", risk: 70 }, { source: "AbuseIPDB", risk: 20 }] },
    },
    "192.0.2.5"
  );

  const agg = aggregatePurityResults("192.0.2.5", [pcVpn, ipok]);
  assert.equal(agg.isProxy, true);
  assert.equal(agg.ipTypeLabel, "代理 / VPN 节点");
  assert.equal(agg.purityScore, 34);
  assert.equal(agg.level, "high_risk");
  assert.equal(agg.contributors.length, 2);
});

test("purity: proxycheck IPv6 case-insensitive key lookup", () => {
  const pc = parseProxyCheckResponse(
    { status: "ok", "2001:db8::1": { proxy: "no", type: "Hosting", risk: 25 } },
    "2001:DB8::1"
  );
  assert.ok(pc);
  assert.equal(pc.purityScore, 75);
  assert.equal(pc.isResidential, false);
});

test("purity: grade thresholds", () => {
  assert.equal(classifyPurityLevel(92).level, "excellent");
  assert.equal(classifyPurityLevel(68).level, "good");
  assert.equal(classifyPurityLevel(48).level, "moderate");
  assert.equal(classifyPurityLevel(20).level, "high_risk");
});
