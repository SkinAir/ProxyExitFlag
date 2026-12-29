import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregatePurityResults,
  classifyPurityLevel,
  parseIpPureComResponse,
  parseIpPureIoResponse,
  parseIpokResponse,
} from "../lib/purity.js";

test("purity: parseIpPureIoResponse extracts score, type, origin, and blacklist hits", () => {
  const sample = {
    ok: true,
    ip: "203.0.113.88",
    network: { type: "宽带运营商", typeKey: "isp", origin: "native" },
    purity: {
      score: 92,
      checks: [
        { source: "Tor", status: "clear", dimension: "anonymity" },
        { source: "Spamhaus DROP", status: "clear", dimension: "abuse" },
        { source: "IPQS", status: "unconfigured", dimension: "reputation" },
        { source: "FFraud · neighborhood", status: "hit", dimension: "network" },
      ],
    },
  };

  const parsed = parseIpPureIoResponse(sample, "203.0.113.88");
  assert.equal(parsed.purityScore, 92);
  assert.equal(parsed.riskScore, 8);
  assert.equal(parsed.isNative, true);
  assert.equal(parsed.isResidential, true);
  assert.equal(parsed.checkedCount, 3);
  assert.equal(parsed.hits.length, 1);
  assert.equal(parsed.hits[0].source, "FFraud · neighborhood");
});

test("purity: parseIpPureComResponse rejects mismatched IP in split-tunnel mode", () => {
  const sample = {
    ip: "203.0.113.88",
    fraudScore: 45,
    isResidential: false,
    isBroadcast: false,
  };

  // Mismatched target IP (e.g. querying local direct CN IP while endpoint exited proxy JP)
  assert.equal(parseIpPureComResponse(sample, "198.51.100.66"), null);

  // Matching IP succeeds
  const ok = parseIpPureComResponse(sample, "203.0.113.88");
  assert.equal(ok.riskScore, 45);
  assert.equal(ok.purityScore, 55);
  assert.equal(ok.isNative, true);
  assert.equal(ok.isResidential, false);
});

test("purity: parseIpokResponse & multi-source aggregation", () => {
  const ipokSample = {
    geo: { ip: "203.0.113.88" },
    ipType: "hosting",
    nativeType: "native",
    risk: 15,
    riskBreakdown: {
      contributors: [
        { source: "Scamalytics", risk: 0 },
        { source: "AbuseIPDB", risk: 0 },
        { source: "vpnapi.io", risk: 65 },
      ],
    },
  };

  const pIpok = parseIpokResponse(ipokSample, "203.0.113.88");
  assert.equal(pIpok.purityScore, 85);
  assert.equal(pIpok.contributors.length, 3);
  assert.equal(pIpok.hits.length, 1);

  const pIo = parseIpPureIoResponse(
    {
      ok: true,
      ip: "203.0.113.88",
      network: { typeKey: "isp", origin: "native" },
      purity: { score: 92, checks: [{ source: "Tor", status: "clear" }] },
    },
    "203.0.113.88"
  );

  const agg = aggregatePurityResults("203.0.113.88", [pIo, pIpok]);
  assert.equal(agg.status, "ok");
  assert.equal(agg.purityScore, 92);
  assert.equal(agg.level, "excellent");
  assert.equal(agg.sources.length, 2);
  assert.equal(agg.contributors.length, 3);
});

test("purity: level thresholds", () => {
  assert.equal(classifyPurityLevel(92).level, "excellent");
  assert.equal(classifyPurityLevel(75).level, "good");
  assert.equal(classifyPurityLevel(52).level, "moderate");
  assert.equal(classifyPurityLevel(20).level, "high_risk");
});
