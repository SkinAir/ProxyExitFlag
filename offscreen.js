const iframe = document.getElementById("pac-sandbox");
const pending = new Map();
let seq = 0;

let isIframeReady = false;
let iframeReadyResolve;
const iframeReady = new Promise((resolve) => {
  iframeReadyResolve = resolve;
});

function markIframeReady() {
  if (isIframeReady) return;
  isIframeReady = true;
  iframeReadyResolve();
}

iframe.addEventListener("load", markIframeReady);

window.addEventListener("message", (event) => {
  if (event.source !== iframe.contentWindow) return;
  const data = event.data;
  if (!data) return;
  if (data.type === "PAC_SANDBOX_READY" || data.type === "PONG") {
    markIframeReady();
    return;
  }
  if (typeof data.id !== "number") return;
  const entry = pending.get(data.id);
  if (!entry) return;
  pending.delete(data.id);
  clearTimeout(entry.timer);
  entry.resolve(data);
});

// Handle case where pac-sandbox.html finished loading before offscreen.js ran
(function probeIframeReady(attempt = 0) {
  if (isIframeReady || attempt > 15) return;
  try {
    if (iframe.contentWindow) {
      iframe.contentWindow.postMessage({ type: "PING" }, "*");
    }
  } catch {
    // ignore
  }
  setTimeout(() => probeIframeReady(attempt + 1), 40);
})();

async function evaluateInSandbox(pacData, url, host) {
  await iframeReady;
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({ ok: false, error: "PAC evaluation timeout" });
    }, 1500);
    pending.set(id, { resolve, timer });
    iframe.contentWindow.postMessage({ type: "EVAL_PAC", id, pacData, url, host }, "*");
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== "offscreen" || message.type !== "EVAL_PAC") {
    return;
  }
  evaluateInSandbox(message.pacData, message.url, message.host)
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: err.message || "Sandbox error" }));
  return true;
});
