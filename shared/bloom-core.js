/**
 * Bloom core, contract v2. One dependency-free ES module for browsers and Node.
 * Source of truth: bloom-infrastructure/docs/shared/bloom-core.js
 * Every function repository carries an unmodified copy so it can run alone.
 */
export const API = 2;
export const CORE_VERSION = "2.0.0";

/* ------------------------------------------------------------------ errors */

const STATUS = {
  INVALID_INPUT: 422, OUT_OF_RANGE: 422, UNAUTHENTICATED: 401, FORBIDDEN: 403,
  NOT_FOUND: 404, CONFLICT: 409, TOO_LARGE: 413, RATE_LIMITED: 429, INTERNAL: 500,
  UPSTREAM_INVALID: 502, UNAVAILABLE: 503, TIMEOUT: 504,
};
const RETRYABLE = new Set(["RATE_LIMITED", "UNAVAILABLE", "TIMEOUT"]);

export class BloomError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = "BloomError";
    this.code = code in STATUS ? code : "INTERNAL";
    this.status = STATUS[this.code];
    this.retryable = RETRYABLE.has(this.code);
    if (details !== undefined) this.details = details;
  }
  toJSON() {
    const error = { code: this.code, message: this.message, retryable: this.retryable };
    if (this.details !== undefined) error.details = this.details;
    return { error };
  }
}
/** Wrap anything thrown. Unexpected errors never leak their internal message. */
export function toBloomError(err) {
  return err instanceof BloomError ? err : new BloomError("INTERNAL", "Something went wrong");
}
const bad = (message, field) =>
  new BloomError("INVALID_INPUT", message, field === undefined ? undefined : { field });

/* ------------------------------------------------------------- instruments */

export const EXCHANGES = ["NSE", "BSE", "MCX", "NCDEX", "FX", "ISIN", "SAMPLE"];
export const KINDS = ["equity", "index", "etf", "reit", "invit", "bond", "fx", "commodity", "future", "option", "fund"];
const SYMBOL = /^[A-Z0-9][A-Z0-9&.\- ]{0,38}[A-Z0-9]$|^[A-Z0-9]$/;

/** ISO 6166 check, including the check digit. */
export function isIsin(value) {
  if (typeof value !== "string" || !/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(value)) return false;
  const digits = [...value].map((c) => parseInt(c, 36).toString()).join("");
  let sum = 0;
  for (let i = digits.length - 1, double = false; i >= 0; i--, double = !double) {
    let d = +digits[i];
    if (double && (d *= 2) > 9) d -= 9;
    sum += d;
  }
  return sum % 10 === 0;
}

export function parseInstrument(key) {
  const i = typeof key === "string" ? key.indexOf(":") : -1;
  const exchange = i > 0 ? key.slice(0, i) : "";
  const symbol = i > 0 ? key.slice(i + 1) : "";
  if (!EXCHANGES.includes(exchange)) throw bad("Use an instrument such as NSE:INFY or BSE:500209", "instrument");
  const ok = exchange === "ISIN" ? isIsin(symbol)
    : exchange === "FX" ? /^[A-Z]{6}$/.test(symbol)
      : SYMBOL.test(symbol);
  if (!ok) throw bad(`Invalid ${exchange} symbol`, "instrument");
  return { key, exchange, symbol, sample: exchange === "SAMPLE" };
}
export function isInstrument(key) {
  try { parseInstrument(key); return true; } catch { return false; }
}

/** Validate and normalise one directory entry. */
export function makeInstrument(raw) {
  if (!isObject(raw)) throw bad("An instrument must be an object", "instrument");
  const { sample } = parseInstrument(raw.key);
  if (typeof raw.name !== "string" || !raw.name.trim() || raw.name.length > 120) throw bad("Give the instrument a name", "name");
  const kind = raw.kind ?? "equity";
  if (!KINDS.includes(kind)) throw bad("Unknown instrument kind", "kind");
  const isin = raw.isin ?? null;
  if (sample && isin) throw bad("Sample instruments cannot carry an ISIN", "isin");
  if (isin !== null && !isIsin(isin)) throw bad("The ISIN check digit does not match", "isin");
  const list = (value, field) => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > 20) throw bad(`${field} must be a short list`, field);
    value.forEach(parseInstrument);
    if (value.some((k) => k.startsWith("SAMPLE:") !== sample)) throw bad("Sample and real instruments cannot be linked", field);
    return [...new Set(value)];
  };
  return {
    key: raw.key,
    isin,
    name: raw.name.trim(),
    kind,
    sector: typeof raw.sector === "string" && raw.sector.trim() ? raw.sector.trim().slice(0, 60) : null,
    listings: [...new Set([raw.key, ...list(raw.listings, "listings")])],
    aliases: list(raw.aliases, "aliases"),
    sample,
  };
}

/** Lookup by key, other listing, former symbol, ISIN or bare symbol (NSE wins over BSE). */
export function createDirectory(items = []) {
  const list = items.map(makeInstrument);
  const index = new Map();
  const claim = (k, item) => {
    if (index.has(k) && index.get(k) !== item) throw new BloomError("CONFLICT", `${k} is listed twice`);
    index.set(k, item);
  };
  for (const item of list) {
    for (const k of [...item.listings, ...item.aliases]) claim(k, item);
    if (item.isin) claim(item.isin, item);
  }
  const resolve = (query) => {
    const q = String(query ?? "").trim().toUpperCase();
    if (!q) return null;
    if (index.has(q)) return index.get(q);
    for (const ex of ["NSE", "BSE", "SAMPLE"]) if (index.has(`${ex}:${q}`)) return index.get(`${ex}:${q}`);
    return null;
  };
  const search = (query, limit = 20) => {
    const q = String(query ?? "").trim().toUpperCase();
    if (!q) return list.slice(0, limit);
    const rank = (item) => {
      const symbols = item.listings.map((k) => k.slice(k.indexOf(":") + 1));
      const name = item.name.toUpperCase();
      if (symbols.includes(q) || item.isin === q || item.listings.includes(q)) return 0;
      if (symbols.some((s) => s.startsWith(q))) return 1;
      if (name.startsWith(q)) return 2;
      if (name.includes(q) || symbols.some((s) => s.includes(q))) return 3;
      if (item.aliases.some((a) => a.includes(q)) || item.sector?.toUpperCase().includes(q)) return 4;
      return 9;
    };
    return list.map((item) => [rank(item), item]).filter(([r]) => r < 9)
      .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map(([, item]) => item);
  };
  return { list, resolve, search };
}

/* ---------------------------------------------------------- money, numbers */

const LAKH = 1e5, CRORE = 1e7, LAKH_CRORE = 1e12;
const MISSING = "–";
const formats = new Map();
function grouped(value, min, max = min) {
  const k = `${min}/${max}`;
  if (!formats.has(k)) formats.set(k, new Intl.NumberFormat("en-IN", { minimumFractionDigits: min, maximumFractionDigits: max }));
  return formats.get(k).format(value);
}
const usable = (v) => typeof v === "number" && Number.isFinite(v);
const signed = (v, text, plus) => (v < 0 && /[1-9]/.test(text) ? "-" : plus && v > 0 && /[1-9]/.test(text) ? "+" : "") + text;

/** Amounts are always plain rupees. ₹12,34,567.50 */
export function formatINR(value, { decimals = 2, plus = false } = {}) {
  if (!usable(value)) return MISSING;
  return signed(value, "₹" + grouped(Math.abs(value), decimals), plus);
}
/** ₹1.25 lakh, ₹340.00 crore, ₹18.20 lakh crore. short: ₹1.25 L, ₹340.00 Cr, ₹18.20 L Cr */
export function formatINRCompact(value, { decimals = 2, short = false, plus = false } = {}) {
  if (!usable(value)) return MISSING;
  const abs = Math.abs(value);
  const scale = 10 ** decimals;
  const reaches = (unit, lower) => Math.round((abs / lower) * scale) / scale * lower >= unit;
  const [unit, name] = reaches(LAKH_CRORE, CRORE) ? [LAKH_CRORE, short ? " L Cr" : " lakh crore"]
    : reaches(CRORE, LAKH) ? [CRORE, short ? " Cr" : " crore"]
      : reaches(LAKH, 1) ? [LAKH, short ? " L" : " lakh"] : [1, ""];
  return signed(value, "₹" + grouped(abs / unit, decimals) + name, plus);
}
export function formatNumber(value, decimals = 0) {
  return usable(value) ? signed(value, grouped(Math.abs(value), decimals), false) : MISSING;
}
/** value is already in percent: 1.25 means 1.25%. */
export function formatPercent(value, { decimals = 2, plus = true } = {}) {
  return usable(value) ? signed(value, grouped(Math.abs(value), decimals), plus) + "%" : MISSING;
}
export function round(value, decimals = 2) {
  if (!usable(value)) return null;
  const [m, e = "0"] = String(Math.abs(value)).split("e");
  const r = Number(Math.round(Number(`${m}e${+e + decimals}`)) + `e-${decimals}`);
  return value < 0 && r ? -r : r;
}
/** Exact to the paisa for totals below ₹90 lakh crore. */
export function sumINR(values) {
  let paise = 0;
  for (const v of values) {
    if (!usable(v)) throw bad("Every amount must be a number");
    paise += Math.sign(v) * Math.round(round(Math.abs(v), 2) * 100);
  }
  return paise / 100;
}
export function percentChange(current, previous) {
  return usable(current) && usable(previous) && previous > 0 ? round((current / previous - 1) * 100, 4) : null;
}

/* ------------------------------------------------------------ time, quarter */

const IST_MS = 330 * 60000;
const DAY = 86400000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n, w = 2) => String(n).padStart(w, "0");

export function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}
/** Strict ISO 8601 with Z or an offset. Returns epoch milliseconds. */
export function parseTime(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime();
  const m = typeof value === "string" &&
    /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,9})?)?(Z|[+-](0\d|1[0-4]):[0-5]\d)$/.exec(value);
  if (!m || !isDate(m[1])) throw bad("Use an ISO 8601 time with a timezone, such as 2026-12-30T15:30:00+05:30", "at");
  return Date.parse(value);
}
const ms = (t) => (typeof t === "number" && Number.isFinite(t) ? t : parseTime(t));
const shifted = (t) => new Date(ms(t) + IST_MS);

export const toUTC = (t) => new Date(ms(t)).toISOString();
export const toIST = (t) => shifted(t).toISOString().slice(0, 19) + "+05:30";
export const istDate = (t) => shifted(t).toISOString().slice(0, 10);
export const istTime = (t) => shifted(t).toISOString().slice(11, 16);
/** Epoch ms for a wall-clock time in India. */
export const fromIST = (date, time = "00:00") => parseTime(`${date}T${time}:00+05:30`);

/** "30 Dec 2026, 15:30 IST" | style: "date" | "time" | "short" */
export function formatIST(t, style = "full") {
  if (t === null || t === undefined) return MISSING;
  const d = shifted(t);
  const date = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  if (style === "date") return `${date} ${d.getUTCFullYear()}`;
  if (style === "time") return time;
  if (style === "short") return `${date}, ${time}`;
  return `${date} ${d.getUTCFullYear()}, ${time} IST`;
}
export function formatDate(date) {
  if (!isDate(date)) return MISSING;
  return `${+date.slice(8)} ${MONTHS[+date.slice(5, 7) - 1]} ${date.slice(0, 4)}`;
}

/** Indian financial year, April to March. 2026-12-30 is FY2027-Q3. */
export function fiscalQuarter(date) {
  const d = isDate(date) ? date : istDate(date);
  const y = +d.slice(0, 4), m = +d.slice(5, 7);
  return m >= 4 ? `FY${y + 1}-Q${Math.floor((m - 4) / 3) + 1}` : `FY${y}-Q4`;
}
export const isQuarter = (v) => typeof v === "string" && /^FY(19|20|21)\d{2}-Q[1-4]$/.test(v);
export function shiftQuarter(q, by) {
  if (!isQuarter(q)) throw bad("Use a financial quarter such as FY2027-Q3", "period");
  const n = +q.slice(2, 6) * 4 + +q[8] - 1 + by;
  return `FY${Math.floor(n / 4)}-Q${(n % 4) + 1}`;
}
export function quarterRange(q) {
  if (!isQuarter(q)) throw bad("Use a financial quarter such as FY2027-Q3", "period");
  const fy = +q.slice(2, 6), n = +q[8];
  const y = n === 4 ? fy : fy - 1, m = n === 4 ? 1 : 1 + n * 3;
  return { start: `${y}-${pad(m)}-01`, end: new Date(Date.UTC(y, m + 2, 0)).toISOString().slice(0, 10) };
}
export const formatQuarter = (q) => (isQuarter(q) ? `Q${q[8]} FY${q.slice(4, 6)}` : MISSING);

/* -------------------------------------------------- NSE and BSE calendar */

/** Weekday closures published by the exchanges. Checked 1 January 2027. Circulars can change them. */
export const HOLIDAYS = {
  "2026-01-15": "Maharashtra municipal elections", "2026-01-26": "Republic Day", "2026-03-03": "Holi",
  "2026-03-26": "Shri Ram Navami", "2026-03-31": "Shri Mahavir Jayanti", "2026-04-03": "Good Friday",
  "2026-04-14": "Dr. Baba Saheb Ambedkar Jayanti", "2026-05-01": "Maharashtra Day", "2026-05-28": "Bakri Id",
  "2026-06-26": "Muharram", "2026-09-14": "Ganesh Chaturthi", "2026-10-02": "Mahatma Gandhi Jayanti",
  "2026-10-20": "Dussehra", "2026-11-10": "Diwali Balipratipada", "2026-11-24": "Guru Nanak Jayanti",
  "2026-12-25": "Christmas",
  "2027-01-26": "Republic Day", "2027-03-10": "Id-Ul-Fitr", "2027-03-22": "Holi", "2027-03-26": "Good Friday",
  "2027-04-14": "Dr. Baba Saheb Ambedkar Jayanti", "2027-04-15": "Shri Ram Navami",
  "2027-04-19": "Shri Mahavir Jayanti", "2027-05-17": "Bakri Id", "2027-06-16": "Muharram",
  "2027-10-29": "Diwali Laxmi Pujan",
};
/** Sessions held on a holiday or weekend. times null: the exchange has not announced them. */
export const SPECIAL_SESSIONS = {
  "2026-02-01": { name: "Union Budget", times: "regular" },
  "2026-11-08": {
    name: "Muhurat trading",
    times: {
      equity: [["pre-open", "14:05", "14:20"], ["open", "14:20", "15:15"], ["closing-auction", "15:15", "15:30"]],
      fno: [["open", "14:20", "15:40"]],
    },
  },
  "2027-10-29": { name: "Muhurat trading", times: null },
};
export const CALENDAR_RANGE = { from: "2026-01-01", to: "2027-12-31" };
export const SEGMENTS = ["equity", "fno"];

function regular(date, segment) {
  if (segment === "fno") return [["open", "09:15", date >= "2026-12-07" ? "15:45" : date >= "2026-08-03" ? "15:40" : "15:30"]];
  const start = [["pre-open", "09:00", "09:15"]];
  if (date >= "2026-12-07") return [...start, ["open", "09:15", "15:30"], ["closing-auction", "15:30", "15:40"], ["post-close", "15:50", "16:00"]];
  // Shares without derivatives kept trading until 15:30 in this period; the auction applied to the rest.
  if (date >= "2026-08-03") return [...start, ["open", "09:15", "15:15"], ["closing-auction", "15:15", "15:35"], ["post-close", "15:50", "16:00"]];
  return [...start, ["open", "09:15", "15:30"], ["post-close", "15:40", "16:00"]];
}
function inRange(date) {
  if (!isDate(date)) throw bad("Use a date such as 2027-01-04", "date");
  if (date < CALENDAR_RANGE.from || date > CALENDAR_RANGE.to)
    throw new BloomError("OUT_OF_RANGE", `The exchange calendar covers ${CALENDAR_RANGE.from} to ${CALENDAR_RANGE.to}`);
}
const addDays = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

/** True when the exchange holds a session that day, including Muhurat and Budget sessions. */
export function isTradingDay(date) {
  inRange(date);
  if (SPECIAL_SESSIONS[date]) return true;
  const weekday = new Date(date + "T00:00:00Z").getUTCDay();
  return weekday !== 0 && weekday !== 6 && !HOLIDAYS[date];
}
/** { date, trading, name, phases: [{ phase, from, to }] | null } with epoch ms bounds. */
export function sessionFor(date, segment = "equity") {
  if (!SEGMENTS.includes(segment)) throw bad("The calendar covers the equity and fno segments", "segment");
  const trading = isTradingDay(date);
  const special = SPECIAL_SESSIONS[date];
  const weekday = new Date(date + "T00:00:00Z").getUTCDay();
  const name = special?.name ?? HOLIDAYS[date] ?? (weekday === 0 || weekday === 6 ? "Weekend" : null);
  if (!trading) return { date, trading, name, phases: [] };
  const raw = !special || special.times === "regular" ? regular(date, segment) : special.times?.[segment] ?? null;
  return { date, trading, name, phases: raw && raw.map(([phase, a, b]) => ({ phase, from: fromIST(date, a), to: fromIST(date, b) })) };
}
function step(date, dir) {
  let d = addDays(date, dir);
  while (!isTradingDay(d)) d = addDays(d, dir);
  return d;
}
export const nextTradingDay = (date) => (inRange(date), step(date, 1));
export const previousTradingDay = (date) => (inRange(date), step(date, -1));

/** End of the latest finished continuous session at or before now. Null outside the calendar. */
export function lastClose(now = Date.now(), segment = "equity") {
  const t = ms(now);
  let date = istDate(t);
  try {
    for (;;) {
      if (isTradingDay(date)) {
        const open = sessionFor(date, segment).phases?.find((p) => p.phase === "open");
        if (open && open.to <= t) return open.to;
      }
      date = addDays(date, -1);
    }
  } catch { return null; }
}
/** phase: pre-open | open | closing-auction | post-close | closed | unannounced | unknown */
export function marketStatus(now = Date.now(), segment = "equity") {
  const t = ms(now), date = istDate(t);
  let today;
  try { today = sessionFor(date, segment); } catch (e) {
    if (e.code !== "OUT_OF_RANGE") throw e;
    return { phase: "unknown", open: false, reason: "No exchange calendar for this date", until: null, nextOpen: null };
  }
  let nextOpen = null;
  try {
    for (let d = date, first = true; ; d = nextTradingDay(d), first = false) {
      if (first && !today.trading) continue;
      const open = sessionFor(d, segment).phases?.find((p) => p.phase === "open");
      if (open && open.from > t) { nextOpen = open.from; break; }
    }
  } catch { /* past the published calendar */ }
  if (today.trading && !today.phases) return { phase: "unannounced", open: false, reason: today.name + ", times not announced", until: null, nextOpen };
  const active = today.phases.find((p) => p.from <= t && t < p.to);
  if (active) return { phase: active.phase, open: active.phase === "open", reason: today.name, until: active.to, nextOpen };
  return { phase: "closed", open: false, reason: today.trading ? null : today.name, until: nextOpen, nextOpen };
}

/* ------------------------------------------------- provenance, freshness */

export const QUALITIES = ["live", "delayed", "eod", "reported", "user", "sample"];
export const FRESHNESS = {
  live: "Live", delayed: "Delayed", closed: "At last close", current: "Current",
  stale: "Out of date", sample: "Sample data", unknown: "Time not known",
};
/**
 * Market data: pass segment. During a session: live up to 60 s, delayed up to maxAge, then stale.
 * Outside a session, the last session's closing observations are "closed".
 * Other data: omit segment and pass maxAge in seconds for "current" or "stale".
 */
export function freshness(at, { now = Date.now(), quality, segment = null, maxAge } = {}) {
  if (quality === "sample") return "sample";
  let seen;
  try { seen = ms(at); } catch { return "unknown"; }
  const t = ms(now), age = (t - seen) / 1000;
  if (age < -120) return "unknown";
  if (!segment) return maxAge === undefined ? "unknown" : age <= maxAge ? "current" : "stale";
  if (marketStatus(t, segment).open)
    return age <= 60 && quality !== "delayed" && quality !== "eod" ? "live" : age <= (maxAge ?? 1200) ? "delayed" : "stale";
  const close = lastClose(t, segment);
  return close === null ? "unknown" : seen >= close - 30 * 60000 ? "closed" : "stale";
}
/** An http(s) link without credentials, or null. Use before putting any URL in a page. */
export function safeUrl(value) {
  try {
    const u = new URL(value);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}

/* ---------------------------------------------------------------- records */

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const rule = (describe, check) => ({ describe, check, optional: false });
/** Field rules for record shapes. Each check returns the clean value or throws. */
export const f = {
  text: (max = 240, min = 1) => rule({ type: "string", minLength: min, maxLength: max }, (v, n) => {
    const s = typeof v === "string" ? v.trim() : null;
    if (s === null || s.length < min || s.length > max) throw bad(`${n} must be text of ${min} to ${max} characters`, n);
    return s;
  }),
  number: (min = -1e16, max = 1e16) => rule({ type: "number", minimum: min, maximum: max }, (v, n) => {
    if (!usable(v) || v < min || v > max) throw bad(`${n} must be a number from ${min} to ${max}`, n);
    return v;
  }),
  /** A price or other value that must be above zero. */
  positive: (max = 1e12) => rule({ type: "number", exclusiveMinimum: 0, maximum: max }, (v, n) => {
    if (!usable(v) || v <= 0 || v > max) throw bad(`${n} must be above zero`, n);
    return v;
  }),
  integer: (min = 0, max = Number.MAX_SAFE_INTEGER) => rule({ type: "integer", minimum: min, maximum: max }, (v, n) => {
    if (!Number.isSafeInteger(v) || v < min || v > max) throw bad(`${n} must be a whole number from ${min} to ${max}`, n);
    return v;
  }),
  boolean: () => rule({ type: "boolean" }, (v, n) => { if (typeof v !== "boolean") throw bad(`${n} must be true or false`, n); return v; }),
  oneOf: (...values) => rule({ enum: values }, (v, n) => { if (!values.includes(v)) throw bad(`${n} must be one of ${values.join(", ")}`, n); return v; }),
  pattern: (re, hint) => rule({ type: "string", pattern: re.source }, (v, n) => { if (typeof v !== "string" || !re.test(v)) throw bad(`${n}: ${hint}`, n); return v; }),
  date: () => rule({ type: "string", format: "date" }, (v, n) => { if (!isDate(v)) throw bad(`${n} must be a date such as 2027-01-04`, n); return v; }),
  time: () => rule({ type: "string", format: "date-time" }, (v, n) => { try { return toUTC(v); } catch { throw bad(`${n} must be an ISO 8601 time with a timezone`, n); } }),
  quarter: () => rule({ type: "string", pattern: "^FY\\d{4}-Q[1-4]$" }, (v, n) => { if (!isQuarter(v)) throw bad(`${n} must be a financial quarter such as FY2027-Q3`, n); return v; }),
  instrument: () => rule({ type: "string", description: "EXCHANGE:SYMBOL" }, (v, n) => { if (!isInstrument(v)) throw bad(`${n} must be an instrument such as NSE:INFY`, n); return v; }),
  url: () => rule({ type: "string", format: "uri" }, (v, n) => { const u = safeUrl(v); if (!u) throw bad(`${n} must be an http or https link`, n); return u; }),
  list: (item, max = 50, min = 0) => rule({ type: "array", items: item.describe, minItems: min, maxItems: max }, (v, n) => {
    if (!Array.isArray(v) || v.length < min || v.length > max) throw bad(`${n} must be a list of ${min} to ${max}`, n);
    return v.map((x, i) => item.check(x, `${n}[${i}]`));
  }),
  object: (shape) => rule({ type: "object", ...describeShape(shape) }, (v, n) => checkShape(shape, v, n)),
  optional: (r) => ({ ...r, optional: true }),
};
function describeShape(shape) {
  return {
    properties: Object.fromEntries(Object.entries(shape).map(([k, r]) => [k, r.describe])),
    required: Object.keys(shape).filter((k) => !shape[k].optional),
    additionalProperties: false,
  };
}
function checkShape(shape, value, name = "") {
  if (!isObject(value)) throw bad(`${name || "Record"} must be an object`, name || undefined);
  for (const k of Object.keys(value)) if (!Object.hasOwn(shape, k)) throw bad(`Unknown field ${name ? name + "." : ""}${k}`, k);
  const out = {};
  for (const [k, r] of Object.entries(shape)) {
    const v = value[k];
    if (v === undefined || (v === null && r.optional)) {
      if (!r.optional) throw bad(`Missing field ${name ? name + "." : ""}${k}`, k);
      continue;
    }
    out[k] = r.check(v, name ? `${name}.${k}` : k);
  }
  return out;
}
/** Fields carried by every stored record. */
export const BASE = {
  uid: f.pattern(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/, "use letters, digits and _ . : - only"),
  instrument: f.instrument(),
  at: f.time(),
  source: f.object({ name: f.text(120), url: f.optional(f.url()) }),
  quality: f.oneOf(...QUALITIES),
};
/**
 * const Quote = defineRecord({ price: f.positive(), volume: f.integer() });
 * Options: subject "country" stores a two-letter country instead of an instrument;
 * refine(record) may throw for rules across fields.
 */
export function defineRecord(fields, { subject = "instrument", refine } = {}) {
  const { instrument, ...rest } = BASE;
  const shape = subject === "country"
    ? { ...rest, country: f.pattern(/^[A-Z]{2}$/, "use a two-letter country such as IN"), ...fields }
    : { ...rest, instrument, ...fields };
  const parse = (raw) => {
    const r = checkShape(shape, raw);
    if (subject === "instrument" && r.instrument.startsWith("SAMPLE:") !== (r.quality === "sample"))
      throw bad("Sample instruments and sample quality must be used together", "quality");
    refine?.(r);
    return r;
  };
  return { subject, parse, schema: { type: "object", ...describeShape(shape) } };
}
export const recordKey = (r) => JSON.stringify([r.instrument ?? r.country, r.uid]);

/** Key order does not matter when two records are compared. */
export function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (isObject(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
/** Validate a batch. Repeats collapse, conflicts reject the whole batch. Newest first. */
export function parseBatch(type, rows, max = 5000) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > max) throw bad(`Send a list of 1 to ${max} records`);
  const seen = new Map();
  rows.forEach((raw, i) => {
    let r;
    try { r = type.parse(raw); } catch (e) {
      if (!(e instanceof BloomError)) throw e;
      throw new BloomError(e.code, `Record ${i + 1}: ${e.message}`, { ...e.details, index: i });
    }
    const k = recordKey(r), old = seen.get(k);
    if (old && stableStringify(old) !== stableStringify(r)) throw new BloomError("CONFLICT", `Record ${i + 1} reuses the uid ${r.uid} with different content`, { index: i });
    seen.set(k, r);
  });
  return [...seen.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || (a.uid < b.uid ? 1 : a.uid > b.uid ? -1 : 0));
}

/* --------------------------------------------------------------- manifest */

/** bloom.json, the file each function uses to describe itself to the gateway. */
export function parseManifest(raw) {
  const m = checkShape({
    api: f.integer(1, 99),
    id: f.pattern(/^\d{2}$/, "use two digits"),
    name: f.text(60),
    title: f.text(40),
    description: f.text(400),
    repository: f.pattern(/^[a-z0-9][a-z0-9-]{1,80}$/, "use the repository name"),
    version: f.pattern(/^\d+\.\d+\.\d+$/, "use a version such as 2.0.0"),
    phase: f.integer(0, 9),
    kind: f.oneOf("data", "analysis"),
    page: f.optional(f.pattern(/^[A-Za-z0-9_-]+\.html$/, "use a page in the repository root")),
    subject: f.optional(f.oneOf("instrument", "country")),
    segment: f.optional(f.oneOf(...SEGMENTS)),
    immutable: f.optional(f.boolean()),
    inputs: f.optional(f.list(f.object({ name: f.pattern(/^[a-z][A-Za-z0-9]{0,39}$/, "use a field name"), from: f.pattern(/^\d{2}$/, "use a function id") }), 20)),
  }, raw);
  if (m.api !== API) throw new BloomError("INVALID_INPUT", `This gateway speaks contract v${API}, the function speaks v${m.api}`, { field: "api" });
  if (m.id === "20") throw bad("Function 20 is not part of Bloom", "id");
  return { inputs: [], subject: "instrument", ...m };
}
