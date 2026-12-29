const iframe = document.getElementById("pac-sandbox");
const pending = new Map();
let seq = 0;

let iframeReadyResolve;
const iframeReady = new Promise((resolve) => {
  iframeReadyResolve = resolve;
});

iframe.addEventListener("load", () => {
  iframeReadyResolve();
});

window.addEventListener("message", (event) => {
  if (event.source !== iframe.contentWindow) return;
  const data = event.data;
  if (!data || typeof data.id !== "number") return;
  const entry = pending.get(data.id);
  if (!entry) return;
  pending.delete(data.id);
  clearTimeout(entry.timer);
  entry.resolve(data);
});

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
