#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, "dist");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const version = manifest.version;

const COMMON_FILES = [
  "background.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "LICENSE",
  "THIRD_PARTY_LICENSES.md",
];
const COMMON_DIRS = ["lib", "icons"];
const CHROMIUM_ONLY_FILES = [
  "offscreen.html",
  "offscreen.js",
  "pac-sandbox.html",
  "pac-sandbox.js",
];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === ".DS_Store") continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

const FIREFOX_PAC_RUNNER_STUB = `// Firefox MV3 does not use Chrome offscreen documents; PAC falls back to peer + dual-probe detection.
export async function closeOffscreenDocument() {}
export async function evalInlinePacScript() {
  return null;
}
`;

function buildFirefoxManifest(base) {
  const ff = structuredClone(base);
  ff.permissions = (ff.permissions || []).filter((p) => p !== "offscreen");
  delete ff.sandbox;
  delete ff.content_security_policy;
  ff.background = {
    scripts: ["background.js"],
    type: "module",
  };
  ff.browser_specific_settings = {
    gecko: {
      id: "proxy-exit-flag@skinair.github.io",
      strict_min_version: "140.0",
      data_collection_permissions: {
        required: ["browsingActivity"],
      },
    },
    gecko_android: {
      strict_min_version: "142.0",
    },
  };
  return ff;
}

function packTarget(targetName, manifestObj, extraFiles, overrides = {}) {
  const stageDir = path.join(OUT_DIR, `.stage-${targetName}`);
  const zipPath = path.join(OUT_DIR, `ProxyExitFlag-v${version}-${targetName}.zip`);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.rmSync(zipPath, { force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  fs.writeFileSync(path.join(stageDir, "manifest.json"), `${JSON.stringify(manifestObj, null, 2)}\n`);
  for (const f of [...COMMON_FILES, ...extraFiles]) {
    copyRecursive(path.join(ROOT, f), path.join(stageDir, f));
  }
  for (const d of COMMON_DIRS) {
    copyRecursive(path.join(ROOT, d), path.join(stageDir, d));
  }
  for (const [relPath, content] of Object.entries(overrides)) {
    fs.writeFileSync(path.join(stageDir, relPath), content);
  }

  execFileSync("zip", ["-qr", zipPath, "."], { cwd: stageDir });
  fs.rmSync(stageDir, { recursive: true, force: true });
  const sizeKb = Math.round(fs.statSync(zipPath).size / 1024);
  console.log(`Built ${path.basename(zipPath)} (${sizeKb} KB)`);
  return zipPath;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
packTarget("chromium", manifest, CHROMIUM_ONLY_FILES);
packTarget("firefox", buildFirefoxManifest(manifest), [], {
  "lib/pac-runner.js": FIREFOX_PAC_RUNNER_STUB,
});
