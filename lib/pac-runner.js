const OFFSCREEN_IDLE_CLOSE_MS = 12000;

let offscreenIdleTimer = null;
let creatingOffscreenPromise = null;

export async function closeOffscreenDocument() {
  if (offscreenIdleTimer) {
    clearTimeout(offscreenIdleTimer);
    offscreenIdleTimer = null;
  }
  if (!chrome.offscreen || typeof chrome.offscreen.closeDocument !== "function") return;
  try {
    if (typeof chrome.runtime.getContexts === "function") {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"],
      });
      if (contexts.length === 0) return;
    }
    await chrome.offscreen.closeDocument();
  } catch {
    // ignore if already closed
  }
}

function scheduleOffscreenIdleClose() {
  if (offscreenIdleTimer) clearTimeout(offscreenIdleTimer);
  offscreenIdleTimer = setTimeout(() => {
    offscreenIdleTimer = null;
    closeOffscreenDocument();
  }, OFFSCREEN_IDLE_CLOSE_MS);
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen) return false;
  if (typeof chrome.runtime.getContexts === "function") {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
    });
    if (contexts.length > 0) return true;
  }

  if (creatingOffscreenPromise) {
    await creatingOffscreenPromise;
    return true;
  }

  creatingOffscreenPromise = chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      reasons: ["IFRAME_SCRIPTING"],
      justification:
        "Evaluate Chrome active PAC script inside an isolated sandbox iframe for accurate per-tab route detection",
    })
    .catch((err) => {
      if (!String(err && err.message).includes("Only a single offscreen")) {
        throw err;
      }
    })
    .finally(() => {
      creatingOffscreenPromise = null;
    });

  try {
    await creatingOffscreenPromise;
    return true;
  } catch {
    return false;
  }
}

export async function evalInlinePacScript(pacData, url, hostname) {
  if (!pacData) return null;
  const ready = await ensureOffscreenDocument();
  if (!ready) return null;

  try {
    const resp = await chrome.runtime.sendMessage({
      target: "offscreen",
      type: "EVAL_PAC",
      pacData,
      url,
      host: hostname,
    });
    scheduleOffscreenIdleClose();
    if (resp && resp.ok && typeof resp.result === "string") {
      return resp.result;
    }
  } catch {
    scheduleOffscreenIdleClose();
  }
  return null;
}
