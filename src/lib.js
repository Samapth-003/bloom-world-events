/* Shared helpers for the Bloom analysis tools: reading files people export, daily price bars, statistics.
   Works in browsers and Node. No network, no storage. Built on the contract code in ../shared/bloom-core.js. */
import { BloomError, isInstrument } from "../shared/bloom-core.js";

const DAY = 86400000, IST = 19800000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function need(ok, message, field) { if (!ok) throw new BloomError("INVALID_INPUT", message, field ? { field } : undefined); return true; }
const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function rows(value, label) {
  need(Array.isArray(value), label + " must be a list");
  value.forEach((x, i) => need(isObject(x), `${label}: row ${i + 1} is not a record`));
  return value;
}
function num(x, label, min = -Infinity, max = Infinity) {
  need(typeof x === "number" && Number.isFinite(x), `${label} must be a number`);
  need(x >= min, `${label} must be at least ${min}`);
  need(x <= max, `${label} must be at most ${max}`);
  return x;
}
function positive(x, label) {
  need(typeof x === "number" && Number.isFinite(x) && x > 0, `${label} must be more than zero`);
  return x;
}
function text(x, label) { need(typeof x === "string" && x.trim(), `${label} is missing`); return x.trim(); }

/* ---- dates. Calendar dates are plain YYYY-MM-DD strings, always meaning a day in India. ---- */
function isDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
  const t = Date.parse(s + "T00:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}
function date(s, label = "Date") { need(isDate(s), `${label} must be a real date written YYYY-MM-DD`); return s; }
const serial = (s) => Date.parse(date(s) + "T00:00:00Z") / DAY;
const fromSerial = (n) => new Date(n * DAY).toISOString().slice(0, 10);
const addDays = (s, n) => fromSerial(serial(s) + n);
const daysBetween = (a, b) => serial(b) - serial(a);
const weekday = (s) => new Date(serial(s) * DAY).getUTCDay(); // 0 = Sunday
function addMonths(s, n, day) {
  const [y, m, d] = date(s).split("-").map(Number);
  const total = y * 12 + (m - 1) + n, yy = Math.floor(total / 12), mm = total - yy * 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(yy, mm, Math.min(day || d, last))).toISOString().slice(0, 10);
}
function time(x, label = "Timestamp") {
  need(typeof x === "string" && /T.*(Z|[+-]\d\d:?\d\d)$/.test(x) && Number.isFinite(Date.parse(x)), `${label} needs a date, time and time zone, such as 2026-12-31T15:30:00+05:30`);
  return Date.parse(x);
}
const istDay = (x) => new Date((typeof x === "number" ? x : time(x)) + IST).toISOString().slice(0, 10);
const todayIST = (now = Date.now()) => istDay(now);
/* accepts a timestamp or a plain date */
const dayOf = (x, label = "Date") => (isDate(x) ? x : (time(x, label), istDay(x)));
/* Financial year starting April: 2026-12-31 gives "2026-27" */
function financialYear(d) {
  const [y, m] = date(d).split("-").map(Number), s = m >= 4 ? y : y - 1;
  return `${s}-${String((s + 1) % 100).padStart(2, "0")}`;
}

/* ---- reading what people type or export ---- */
function parseNumber(x) {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x !== "string") return null;
  let s = x.trim().toLowerCase().replace(/₹|\brs\.?|\binr\b/g, "").replace(/[,\s\u00a0]/g, "");
  if (!s || s === "-" || s === "na" || s === "n/a" || s === "nil") return null;
  let sign = 1, scale = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  const unit = s.match(/^([+-]?[\d.]+)(crores?|cr|lakhs?|lacs?|l|k|%)$/);
  if (unit) { s = unit[1]; scale = unit[2].startsWith("c") ? 1e7 : unit[2].startsWith("l") ? 1e5 : unit[2] === "k" ? 1e3 : 1; }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(s)) return null;
  const n = Number(s) * scale * sign;
  return Number.isFinite(n) ? n : null;
}
function parseDate(x) {
  if (typeof x !== "string") return null;
  const s = x.trim();
  let m;
  const ok = (y, mo, d) => {
    const r = `${String(y).length === 2 ? "20" + y : y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return isDate(r) ? r : null;
  };
  if (/^\d{4}-\d\d-\d\dT/.test(s)) { try { return istDay(s); } catch { return isDate(s.slice(0, 10)) ? s.slice(0, 10) : null; } }
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\s.*)?$/))) return ok(m[1], m[2], m[3]);
  if ((m = s.match(/^(\d{1,2})[-/. ]([a-z]{3})[a-z]*[-/., ]+(\d{4}|\d{2})(?:\s.*)?$/i))) return ok(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]);
  if ((m = s.match(/^([a-z]{3})[a-z]* (\d{1,2}),? (\d{4})$/i))) return ok(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:\s.*)?$/))) return ok(m[3], m[2], m[1]); // Indian order: day first
  if ((m = s.match(/^(\d{4})(\d\d)(\d\d)$/))) return ok(m[1], m[2], m[3]);
  return null;
}
/* An exchange or broker export becomes contract records: NSE:SYMBOL, rupees, 3:30 pm India time. */
function toInstrument(symbol, exchange = "NSE") {
  const s = String(symbol).trim().toUpperCase();
  const key = s.includes(":") ? s : `${exchange}:${s}`;
  need(isInstrument(key), `"${String(symbol).slice(0, 30)}" is not a symbol this tool can read. Use one such as INFY or NSE:INFY`);
  return key;
}
function quotesFrom(records, fallback) {
  return mapColumns(records, PRICE_COLUMNS).map((r) => {
    const { instrument, date: d, ...rest } = r;
    need(instrument || fallback, "Add a Symbol column, or name the file after the company");
    return { instrument: toInstrument(instrument || fallback), at: d + "T15:30:00+05:30", span: "day", ...rest };
  });
}
function parseCSV(source) {
  need(typeof source === "string" && source.trim(), "The file is empty");
  const s = source.replace(/^\ufeff/, "");
  const firstLine = s.slice(0, (s.search(/\r?\n/) + 1 || s.length + 1) - 1);
  const sep = [",", "\t", ";", "|"].map((c) => [c, firstLine.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const out = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) out.push(row);
  need(!quoted, "A quoted value in the file is never closed");
  need(out.length > 1, "The file needs a heading row and at least one line of data");
  const head = out[0];
  return out.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
function toCSV(records, columns) {
  const keys = columns || [...new Set(records.flatMap((r) => Object.keys(r)))];
  const safe = (v) => {
    if (v === null || v === undefined) return "";
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // stops spreadsheets running text as a formula
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [keys.map(safe).join(","), ...records.map((r) => keys.map((k) => safe(r[k])).join(","))].join("\r\n") + "\r\n";
}
const norm = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, "");
/* spec: {field: {names:[...], type:'number'|'date'|'text', required:true}} */
function mapColumns(records, spec) {
  rows(records, "Data");
  need(records.length, "There are no lines of data");
  const heads = [...new Set(records.slice(0, 50).flatMap((r) => Object.keys(r)))];
  const found = {};
  for (const [field, s] of Object.entries(spec)) {
    for (const n of [field, ...(s.names || [])]) {
      const h = heads.find((x) => norm(x) === norm(n));
      if (h !== undefined) { found[field] = h; break; }
    }
    need(found[field] !== undefined || !s.required, `Could not find a "${(s.names || [field])[0]}" column. Columns found: ${heads.slice(0, 12).join(", ")}`);
  }
  return records.map((r, i) => {
    const o = {};
    for (const [field, h] of Object.entries(found)) {
      const s = spec[field], raw = r[h];
      const blank = raw === undefined || raw === null || raw === "";
      const v = s.type === "number" ? parseNumber(raw) : s.type === "date" ? parseDate(String(raw ?? "")) : blank ? null : String(raw).trim();
      need(v !== null || !s.required, `Line ${i + 2}: "${h}" has no usable ${s.type || "text"} value${blank ? "" : ` ("${String(raw).slice(0, 30)}")`}`);
      if (v !== null) o[field] = v;
      else need(blank || s.type === "number" && /^(-|na|n\/a|nil)$/i.test(String(raw).trim()), `Line ${i + 2}: "${h}" is not a ${s.type} ("${String(raw).slice(0, 30)}")`);
    }
    return o;
  });
}

/* ---- price series ---- */
const PRICE_COLUMNS = {
  instrument: { names: ["Symbol", "SYMBOL", "TckrSymb", "Ticker", "Stock", "Scrip", "Security", "Instrument"], type: "text" },
  date: { names: ["Date", "TradDt", "Date1", "Timestamp", "Trade Date", "at"], type: "date", required: true },
  open: { names: ["Open", "OpnPric", "Open Price", "OPEN_PRICE"], type: "number" },
  high: { names: ["High", "HghPric", "High Price", "HIGH_PRICE"], type: "number" },
  low: { names: ["Low", "LwPric", "Low Price", "LOW_PRICE"], type: "number" },
  price: { names: ["Close", "ClsPric", "Close Price", "CLOSE_PRICE", "Price", "LTP", "Last"], type: "number", required: true },
  volume: { names: ["Volume", "TtlTradgVol", "Total Traded Quantity", "TTL_TRD_QNTY", "Shares Traded", "No. of Shares"], type: "number" },
};
/* One bar per entity per Indian trading day. Accepts quotes with `at` (timestamp) or `date`. */
function dailyBars(quotes) {
  const all = new Map();
  for (const q of rows(quotes, "quotes")) {
    const id = text(q.instrument, "Quote instrument"), price = positive(q.price, `Price for ${id}`), has = (k) => q[k] !== undefined && q[k] !== null;
    const t = q.at !== undefined ? time(q.at) : Date.parse(date(q.date) + "T10:00:00Z"), d = istDay(t), whole = q.span === "day";
    for (const k of ["open", "high", "low"]) if (has(k)) positive(q[k], `${k} for ${id}`);
    if (has("volume")) num(q.volume, `Volume for ${id}`, 0);
    if (!all.has(id)) all.set(id, new Map());
    const s = all.get(id), b = s.get(d), open = q.open ?? price;
    const fresh = { date: d, t, t0: t, open, high: Math.max(q.high ?? price, open, price), low: Math.min(q.low ?? price, open, price), close: price, volume: q.volume ?? null, ranged: has("high") && has("low"), adjusted: q.adjusted === true, whole };
    if (!b || (whole && (!b.whole || t >= b.t))) { s.set(d, fresh); continue; }
    if (b.whole) continue; // a whole-day record already covers every reading of that day
    b.high = Math.max(b.high, fresh.high); b.low = Math.min(b.low, fresh.low); b.ranged = true;
    if (t < b.t0) { b.open = open; b.t0 = t; }
    if (t >= b.t) { b.close = price; b.t = t; }
    b.volume = b.volume === null && !has("volume") ? null : (b.volume ?? 0) + (q.volume ?? 0);
  }
  return new Map([...all].map(([id, s]) => [id, [...s.values()].sort((x, y) => x.t - y.t).map(({ t0, whole, ...b }) => b)]));
}

/* ---- splits and bonus issues. Earlier prices are scaled so the series is comparable. ---- */
function adjust(bars, actions = []) {
  const list = rows(actions, "Corporate actions").map((a) => {
    date(a.exDate, "Ex-date");
    need(a.from > 0 && a.to > 0 && Number.isFinite(a.from + a.to), "Both sides of the split or bonus ratio must be more than zero");
    need(a.type === "split" || a.type === "bonus", "A corporate action is a split or a bonus");
    // split: face value goes from `from` to `to`, such as 10 to 2. bonus: `from` new shares for every `to` held.
    return { exDate: a.exDate, factor: a.type === "split" ? a.to / a.from : a.to / (a.from + a.to) };
  });
  return bars.map((b) => {
    const k = b.adjusted ? 1 : list.filter((a) => b.date < a.exDate).reduce((p, a) => p * a.factor, 1);
    return k === 1 ? b : { ...b, open: b.open * k, high: b.high * k, low: b.low * k, close: b.close * k, volume: b.volume === null ? null : b.volume / k };
  });
}
/* An overnight jump this large in an Indian share usually means an unrecorded split or bonus. */
const suspectedActions = (bars) => bars.slice(1).flatMap((b, i) => { const ratio = b.open / bars[i].close; return ratio < 0.62 || ratio > 1.7 ? [{ date: b.date, ratio }] : []; });

/* ---- Indian number formats ---- */
function group(n, digits = 0) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const s = Math.abs(n).toFixed(digits), [i, f] = s.split(".");
  const head = i.slice(0, -3), tail = i.slice(-3);
  const g = head ? head.replace(/\B(?=(\d\d)+$)/g, ",") + "," + tail : tail;
  return (n < 0 && Number(s) !== 0 ? "−" : "") + g + (f ? "." + f : "");
}
const inr = (n, digits = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : (n < 0 && Number(Math.abs(n).toFixed(digits)) !== 0 ? "−₹" : "₹") + group(Math.abs(n), digits));
/* ₹12.3 lakh, ₹4.56 crore */
function inrShort(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const a = Math.abs(n), s = n < 0 ? "−₹" : "₹";
  if (a >= 1e12) return s + group(a / 1e12, 2) + " lakh crore";
  if (a >= 1e7) return s + group(a / 1e7, a >= 1e10 ? 0 : 2) + " crore";
  if (a >= 1e5) return s + group(a / 1e5, 2) + " lakh";
  return s + group(a, a < 1000 ? 2 : 0);
}
const crore = (n, digits = 0) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : (n < 0 ? "−₹" : "₹") + group(Math.abs(n), digits) + " cr");
const pct = (n, digits = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : (n < 0 && Number(n.toFixed(digits)) !== 0 ? "−" : "") + Math.abs(n).toFixed(digits) + "%");
const signed = (n, f) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : (n > 0 ? "+" : "") + f(n));
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const showDate = (d) => (isDate(d) ? `${Number(d.slice(8))} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : "–");

/* ---- statistics ---- */
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
function stdev(a) { // sample deviation
  if (a.length < 2) return null;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
}
function quantile(a, p) { // linear interpolation between order statistics
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), h = (s.length - 1) * p, i = Math.floor(h);
  return s[i] + (h - i) * ((s[i + 1] ?? s[i]) - s[i]);
}
const median = (a) => quantile(a, 0.5);
function normCdf(x) { // Hart's double precision approximation, good to about 1e-15
  const z = Math.abs(x);
  let c = 0;
  if (z <= 37) {
    const e = Math.exp((-z * z) / 2);
    if (z < 7.07106781186547) {
      let b = 3.52624965998911e-2 * z + 0.700383064443688;
      b = b * z + 6.37396220353165; b = b * z + 33.912866078383; b = b * z + 112.079291497871; b = b * z + 221.213596169931; b = b * z + 220.206867912376;
      c = e * b;
      b = 8.83883476483184e-2 * z + 1.75566716318264;
      b = b * z + 16.064177579207; b = b * z + 86.7807322029461; b = b * z + 296.564248779674; b = b * z + 637.333633378831; b = b * z + 793.826512519948; b = b * z + 440.413735824752;
      c /= b;
    } else {
      let b = z + 0.65;
      b = z + 4 / b; b = z + 3 / b; b = z + 2 / b; b = z + 1 / b;
      c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}
const normPdf = (x) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
/* Bracketed root finder: bisection with secant steps. Returns null if the ends share a sign. */
function solve(f, lo, hi, tol = 1e-12) {
  let a = lo, b = hi, fa = f(a), fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (!Number.isFinite(fa) || !Number.isFinite(fb) || fa > 0 === fb > 0) return null;
  for (let i = 0; i < 300; i++) {
    let m = i % 3 === 2 ? (a + b) / 2 : b - (fb * (b - a)) / (fb - fa);
    if (!(m > Math.min(a, b) && m < Math.max(a, b))) m = (a + b) / 2;
    const fm = f(m);
    if (fm === 0 || Math.abs(b - a) < tol * Math.max(1, Math.abs(m))) return m;
    if (fm > 0 === fa > 0) { a = m; fa = fm; } else { b = m; fb = fm; }
  }
  return (a + b) / 2;
}
/* The entry of a dated list that is in force on a day. Entries carry `from`. */
function inForce(list, d, label = "rule") {
  const hit = [...list].filter((x) => x.from <= date(d)).sort((a, b) => b.from.localeCompare(a.from))[0];
  need(hit, `No ${label} on record for ${d}. The earliest starts ${[...list].map((x) => x.from).sort()[0]}`);
  return hit;
}
function random(seed) { // small repeatable generator for sample data
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export { need, isObject, rows, num, positive, text, isDate, date, serial, fromSerial, addDays, addMonths, daysBetween, weekday, time, istDay, todayIST, dayOf, financialYear, parseNumber, parseDate, parseCSV, toCSV, mapColumns, toInstrument, quotesFrom, PRICE_COLUMNS, dailyBars, adjust, suspectedActions, group, inr, inrShort, crore, pct, signed, showDate, mean, stdev, quantile, median, normCdf, normPdf, solve, inForce, random };
