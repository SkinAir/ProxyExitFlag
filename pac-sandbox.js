// Standard Proxy Auto-Config (PAC) runtime helpers executed inside an isolated MV3 sandbox.

function isPlainHostName(host) {
  return String(host || "").indexOf(".") === -1;
}

function dnsDomainIs(host, domain) {
  const h = String(host || "").toLowerCase();
  const d = String(domain || "").toLowerCase();
  return h.length >= d.length && h.endsWith(d);
}

function localHostOrDomainIs(host, hostdom) {
  const h = String(host || "").toLowerCase();
  const hd = String(hostdom || "").toLowerCase();
  return h === hd || hd.startsWith(`${h}.`);
}

function convert_addr(ipaddr) {
  const parts = String(ipaddr || "").split(".");
  if (parts.length !== 4) return 0;
  return (
    ((Number(parts[0]) & 0xff) << 24) |
    ((Number(parts[1]) & 0xff) << 16) |
    ((Number(parts[2]) & 0xff) << 8) |
    (Number(parts[3]) & 0xff)
  ) >>> 0;
}

function isInNet(host, pattern, maskstr) {
  const ipRegex = /^\d{1,3}(\.\d{1,3}){3}$/;
  if (!ipRegex.test(String(host || "")) || !ipRegex.test(String(pattern || "")) || !ipRegex.test(String(maskstr || ""))) {
    return false;
  }
  const hostVal = convert_addr(host);
  const patVal = convert_addr(pattern);
  const maskVal = convert_addr(maskstr);
  return (hostVal & maskVal) === (patVal & maskVal);
}

function dnsResolve(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(String(host || "")) ? String(host) : "";
}

function isResolvable(host) {
  return Boolean(dnsResolve(host));
}

function myIpAddress() {
  return "127.0.0.1";
}

function dnsDomainLevels(host) {
  const m = String(host || "").match(/\./g);
  return m ? m.length : 0;
}

function shExpMatch(str, shexp) {
  const escaped = String(shexp || "")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`).test(String(str || ""));
}

const WEEKDAYS = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const MONTHS = {
  JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
  JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11,
};

function weekdayRange(wd1, wd2, gmt) {
  const now = new Date();
  const useGmt = gmt === "GMT" || wd2 === "GMT";
  const today = useGmt ? now.getUTCDay() : now.getDay();
  const d1 = WEEKDAYS[String(wd1 || "").toUpperCase()];
  if (d1 === undefined) return false;
  const d2 = wd2 && wd2 !== "GMT" ? WEEKDAYS[String(wd2).toUpperCase()] : d1;
  if (d2 === undefined) return false;
  return d1 <= d2 ? today >= d1 && today <= d2 : today >= d1 || today <= d2;
}

function dateRange() {
  const args = Array.from(arguments);
  const useGmt = args[args.length - 1] === "GMT";
  if (useGmt) args.pop();
  const now = new Date();
  const curDay = useGmt ? now.getUTCDate() : now.getDate();
  const curMon = useGmt ? now.getUTCMonth() : now.getMonth();
  const curYear = useGmt ? now.getUTCFullYear() : now.getFullYear();

  if (args.length === 1) {
    const a = args[0];
    if (typeof a === "string" && MONTHS[a.toUpperCase()] !== undefined) {
      return curMon === MONTHS[a.toUpperCase()];
    }
    if (typeof a === "number") {
      return a > 31 ? curYear === a : curDay === a;
    }
  }
  return true;
}

function timeRange() {
  const args = Array.from(arguments);
  const useGmt = args[args.length - 1] === "GMT";
  if (useGmt) args.pop();
  const now = new Date();
  const h = useGmt ? now.getUTCHours() : now.getHours();
  if (args.length === 1) return h === Number(args[0]);
  if (args.length === 2) {
    const h1 = Number(args[0]);
    const h2 = Number(args[1]);
    return h1 <= h2 ? h >= h1 && h <= h2 : h >= h1 || h <= h2;
  }
  return true;
}

function alert() {}

const PAC_ENV = {
  isPlainHostName,
  dnsDomainIs,
  localHostOrDomainIs,
  isResolvable,
  isInNet,
  dnsResolve,
  convert_addr,
  myIpAddress,
  dnsDomainLevels,
  shExpMatch,
  weekdayRange,
  dateRange,
  timeRange,
  alert,
};

let cachedPacSource = null;
let cachedFindProxyFn = null;

function compilePac(pacData) {
  if (pacData === cachedPacSource && typeof cachedFindProxyFn === "function") {
    return cachedFindProxyFn;
  }
  const argNames = Object.keys(PAC_ENV);
  const argValues = argNames.map((k) => PAC_ENV[k]);
  const factory = new Function(
    ...argNames,
    `${pacData}\nreturn typeof FindProxyForURL === "function" ? FindProxyForURL : null;`
  );
  const fn = factory(...argValues);
  if (typeof fn !== "function") {
    throw new Error("FindProxyForURL is not defined in PAC script");
  }
  cachedPacSource = pacData;
  cachedFindProxyFn = fn;
  return fn;
}

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg) return;
  if (msg.type === "PING") {
    event.source.postMessage({ type: "PONG" }, "*");
    return;
  }
  if (msg.type !== "EVAL_PAC") return;
  try {
    const fn = compilePac(String(msg.pacData || ""));
    const result = fn(String(msg.url || ""), String(msg.host || ""));
    event.source.postMessage(
      { id: msg.id, ok: true, result: typeof result === "string" ? result : String(result || "") },
      "*"
    );
  } catch (err) {
    event.source.postMessage(
      { id: msg.id, ok: false, error: err && err.message ? err.message : "PAC evaluation failed" },
      "*"
    );
  }
});

if (window.parent && window.parent !== window) {
  window.parent.postMessage({ type: "PAC_SANDBOX_READY" }, "*");
}
