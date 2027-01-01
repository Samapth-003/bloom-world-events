/* Bloom 24, world events and crude oil. Pure rules: no network, no storage, no clock.
   Brent is in US dollars a barrel. Everything here describes what happened. Nothing here forecasts. */
import { need, rows, num, positive, date, addDays, daysBetween, dailyBars } from "./lib.js";
import { EXPOSURES, TOPICS, STUDIES } from "./rules.js";

export const BRENT = "FX:XBRUSD", RUPEE = "FX:USDINR", MARKET = "NSE:NIFTY 50";
const pct = (now, before) => 100 * (now / before - 1);
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** [[date, value], ...], oldest first. Repeated dates and values at or below zero are refused. */
export function series(list, label) {
  need(Array.isArray(list), `${label} must be a list`);
  const out = list.map((p, i) => { need(Array.isArray(p) && p.length === 2, `${label}: item ${i + 1} must be a date and a value`); return [date(p[0], `${label}: date ${i + 1}`), positive(p[1], `${label}: value ${i + 1}`)]; }).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  out.forEach((p, i) => need(!i || p[0] !== out[i - 1][0], `${label} has ${p[0]} twice`));
  return out;
}
/* Index of the last point before a date (or on it, with `on`). -1 when there is none. */
function before(s, d, on = false) { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m][0] < d || (on && s[m][0] === d)) lo = m + 1; else hi = m; } return lo - 1; }

/* Where a price stands: latest, and its change over 1, 5 and 21 readings and a year. */
export function standing(s) {
  need(s.length, "There is no price"); const n = s.length - 1, last = s[n][1], back = (k) => (n >= k ? pct(last, s[n - k][1]) : null), y = before(s, addDays(s[n][0], -365), true), year = s.slice(Math.max(0, before(s, addDays(s[n][0], -365)) + 1));
  const top = year.reduce((a, b) => (b[1] > a[1] ? b : a)), low = year.reduce((a, b) => (b[1] < a[1] ? b : a));
  return { date: s[n][0], value: last, dayPct: back(1), weekPct: back(5), monthPct: back(21), yearPct: y >= 0 && daysBetween(s[y][0], s[n][0]) < 380 ? pct(last, s[y][1]) : null, high: { date: top[0], value: top[1] }, low: { date: low[0], value: low[1] } };
}

/* What the price did after an event: from the last reading before it, to the 1st, 5th and 20th reading from that day on. */
export function after(s, day, steps = [1, 5, 20]) {
  const b = before(s, date(day, "Event date")); if (b < 0) return null;
  const base = s[b]; if (daysBetween(base[0], day) > 10) return null;
  return { from: base[0], price: base[1], moves: steps.map((k) => (b + k < s.length ? pct(s[b + k][1], base[1]) : null)) };
}
/* The same windows starting on every day, so an event can be held against ordinary days. */
export function ordinary(s, steps = [1, 5, 20]) { return steps.map((k) => { const m = []; for (let i = 0; i + k < s.length; i++) m.push(Math.abs(pct(s[i + k][1], s[i][1]))); return m.length ? median(m) : null; }); }

export function eventStudy(s, events) {
  const list = rows(events, "Events").map((e) => ({ ...e, effect: after(s, e.date) })), worse = list.filter((e) => e.effect && e.kind !== "easing"), usual = ordinary(s);
  const summary = [1, 5, 20].map((k, i) => { const m = worse.map((e) => e.effect.moves[i]).filter((x) => x !== null); return { readings: k, events: m.length, rose: m.filter((x) => x > 0).length, median: m.length ? median(m) : null, lowest: m.length ? Math.min(...m) : null, highest: m.length ? Math.max(...m) : null, usual: usual[i] }; });
  return { events: list.sort((a, b) => (a.date < b.date ? 1 : -1)), summary };
}

/* Straight-line fit of y on x. t says how far the slope is from zero against its own error. */
export function fit(x, y) {
  need(x.length === y.length, "Both lists must be the same length"); const n = x.length; if (n < 8) return null;
  const mx = mean(x), my = mean(y); let sx = 0, sy = 0, sxy = 0; for (let i = 0; i < n; i++) { sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; sxy += (x[i] - mx) * (y[i] - my); }
  if (!(sx > 1e-12) || !(sy > 1e-12)) return null;
  const slope = sxy / sx, r = sxy / Math.sqrt(sx * sy), left = Math.max(0, sy - slope * sxy), se = Math.sqrt(left / (n - 2) / sx);
  return { n, slope, r, r2: r * r, t: se > 0 ? slope / se : Infinity * Math.sign(slope), clear: Math.abs(slope) > 2 * se };
}

/* Monthly averages, because the official Indian share index is a monthly average. */
export function monthly(s) { const m = new Map(); for (const [d, v] of s) { const k = d.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(v); } return new Map([...m].map(([k, v]) => [k, mean(v)])); }
const nextMonth = (k) => { const [y, m] = k.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
function paired(a, b) { const out = []; for (const k of [...a.keys()].sort()) { const n = nextMonth(k); if (a.has(n) && b.has(k) && b.has(n)) out.push({ month: n, crude: pct(a.get(n), a.get(k)), other: pct(b.get(n), b.get(k)) }); } return out; }

/* India against crude: the whole record, recent years, and months of large crude moves. */
export function india(brent, other, { big = 10 } = {}) {
  const a = monthly(brent), b = monthly(other), last = [...a.keys()].sort().at(-1), lastB = [...b.keys()].sort().at(-1);
  // The latest month of a daily series may still be running, so it is left out.
  const daily = (s, m) => s.length > m.size * 5, all = paired(a, b).filter((p) => !(daily(brent, a) && p.month === last) && !(daily(other, b) && p.month === lastB)), of = (list) => { const f = fit(list.map((p) => p.crude), list.map((p) => p.other)); return f && { ...f, from: list[0].month, to: list.at(-1).month, per10: f.slope * 10 }; };
  const group = (list) => (list.length ? { months: list.length, average: mean(list.map((p) => p.other)), rose: list.filter((p) => p.other > 0).length } : null), rolling = [];
  for (let i = 36; i <= all.length; i++) { const f = fit(all.slice(i - 36, i).map((p) => p.crude), all.slice(i - 36, i).map((p) => p.other)); rolling.push([all[i - 1].month, f ? f.r : null]); }
  return { periods: [["All years", all], ["Last 10 years", all.slice(-120)], ["Last 3 years", all.slice(-36)]].filter(([, l], i) => l.length >= 24 && (!i || l.length < all.length)).map(([name, l]) => ({ name, ...of(l) })).filter((p) => p.n), all: group(all), jump: group(all.filter((p) => p.crude >= big)), drop: group(all.filter((p) => p.crude <= -big)), big, rolling, points: all };
}

/* Last reading of each week (weeks end on Friday). Weekly steps avoid the gap between closing times in Mumbai and London. */
export function weekly(s) { const m = new Map(); for (const [d, v] of s) { const wd = new Date(d + "T00:00:00Z").getUTCDay(); m.set(addDays(d, (5 - wd + 7) % 7), v); } return m; }
function weekMoves(w) { const out = new Map(); for (const [k, v] of w) { const p = w.get(addDays(k, -7)); if (p) out.set(k, pct(v, p)); } return out; }

/* Each company's weekly moves against Brent's. With the Nifty 50 loaded, also its moves beyond the market's. */
export function companies(brent, quotes, { weeks = 156, least = 26 } = {}) {
  const oil = weekMoves(weekly(brent)), bars = dailyBars(rows(quotes, "Prices")), byId = new Map(EXPOSURES.flatMap((g) => g.companies.map((c) => [c.id, { ...c, group: g.id, groupName: g.name, rise: g.rise }]))), marketBars = bars.get(MARKET), market = marketBars && weekMoves(weekly(marketBars.map((b) => [b.date, b.close]))), out = [], short = [];
  for (const [id, b] of bars) {
    if (!/^(NSE|BSE):/.test(id)) continue; // invented sample companies have no real link to Brent
    const own = weekMoves(weekly(b.map((x) => [x.date, x.close]))), ks = [...own.keys()].filter((k) => oil.has(k)).sort().slice(-weeks); if (ks.length < least) { short.push({ instrument: id, weeks: ks.length }); continue; }
    const f = fit(ks.map((k) => oil.get(k)), ks.map((k) => own.get(k))), mk = market && id !== MARKET ? ks.filter((k) => market.has(k)) : [], g = mk.length >= least ? fit(mk.map((k) => oil.get(k)), mk.map((k) => own.get(k) - market.get(k))) : null, e = byId.get(id); if (!f) continue;
    out.push({ instrument: id, name: e?.name ?? null, group: e?.group ?? null, groupName: e?.groupName ?? null, rise: e?.rise ?? null, weeks: f.n, from: ks[0], to: ks.at(-1), per10: f.slope * 10, explainedPct: 100 * f.r2, clear: f.clear, beyondMarketPer10: g ? g.slope * 10 : null, beyondClear: g?.clear ?? null });
  }
  return { records: out.sort((a, b) => a.per10 - b.per10), short };
}

/* What published studies say a crude rise does to India, scaled to the change asked about. */
export function whatIf({ price, changePct, usdinr }) {
  positive(price, "Brent price"); num(changePct, "Change", -90, 300); positive(usdinr, "Dollar rate"); const to = price * (1 + changePct / 100), dollars = to - price;
  return { to, dollars, rupeesNow: price * usdinr, rupeesThen: to * usdinr, inflationPts: (changePct / 10) * STUDIES.inflation.per10Pct, currentAccountPts: (dollars / 10) * STUDIES.account.per10Usd, importBillUsd: (dollars / 10) * STUDIES.account.billPer10Usd, outside: Math.abs(changePct) > 50 };
}

/* ---- headlines ---- */
const plain = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’']s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const has = (t, w) => ` ${t} `.includes(w.endsWith("*") ? ` ${w.slice(0, -1)}` : ` ${w} `);
/** Topics named in a headline, and whether its words speak of trouble or of easing. A count of words, not an understanding. */
export function readHeadline(title) {
  const t = plain(title), topics = TOPICS.list.filter((x) => x.words.some((w) => has(t, w))).map((x) => x.id), up = TOPICS.trouble.filter((w) => has(t, w)).length, down = TOPICS.easing.filter((w) => has(t, w)).length;
  return { topics, words: up > down ? "trouble" : down > up ? "easing" : "unclear" };
}
/** Newest first. The same story from several sites is kept once, with a count and the id of its first copy, which stays the same as more sites follow. */
export function headlines(news) {
  const out = [], seen = [];
  for (const n of rows(news, "News").map((x) => ({ ...x, ...readHeadline(x.title) })).filter((x) => x.topics.length && Number.isFinite(Date.parse(x.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const w = new Set(plain(n.title).split(" ").filter((x) => x.length > 2)), same = seen.find((s) => { let k = 0; for (const x of w) if (s.w.has(x)) k++; return k / Math.max(1, Math.min(w.size, s.w.size)) >= 0.75 && Math.min(w.size, s.w.size) >= 4; });
    if (same) { same.n.copies++; same.n.first = n.uid; continue; } const r = { ...n, copies: 1, first: n.uid }; seen.push({ w, n: r }); out.push(r);
  }
  return out;
}

/* ---- alerts ---- */
export const DEFAULT_ALERTS = { above: 100, below: 80, dayPct: 5, weekPct: 10, rupeeWeekPct: 1, topics: ["houthi", "hormuz"], sources: 5 };
/** Alerts true at the latest reading. The id stays the same until the facts change, so a repeat can be recognised. */
export function alerts({ brent, rupee = [], news = [], price = null, settings = {} }) {
  const s = { ...DEFAULT_ALERTS, ...settings }, out = [], now = standing(brent), typed = price && price.date >= now.date ? price : null, value = typed?.value ?? now.value, day = typed?.date ?? now.date, f = (v) => v.toFixed(2);
  const add = (id, title, detail, at, url = null) => out.push({ id, title, detail, date: at, url });
  if (typed) positive(typed.value, "Price now");
  const prior = typed ? now.value : brent.at(-2)?.[1] ?? null, crossed = (l, up) => prior !== null && (up ? prior < l && value >= l : prior > l && value <= l);
  if (s.above && value >= s.above) add(`above:${s.above}:${crossed(s.above, true) ? day : "holding"}`, `Brent is at or above $${s.above}`, `$${f(value)} a barrel`, day);
  if (s.below && value <= s.below) add(`below:${s.below}:${crossed(s.below, false) ? day : "holding"}`, `Brent is at or below $${s.below}`, `$${f(value)} a barrel`, day);
  const dp = typed ? pct(value, now.value) : now.dayPct, i = brent.length - 1, wk = typed ? (i >= 4 ? pct(value, brent[i - 4][1]) : null) : now.weekPct;
  if (s.dayPct && dp !== null && Math.abs(dp) >= s.dayPct) add(`day:${day}`, dp > 0 ? "Brent jumped" : "Brent fell sharply", `${dp > 0 ? "+" : "−"}${Math.abs(dp).toFixed(1)}% since the reading before`, day);
  if (s.weekPct && wk !== null && Math.abs(wk) >= s.weekPct) add(`week:${day}`, wk > 0 ? "Brent is up over five readings" : "Brent is down over five readings", `${wk > 0 ? "+" : "−"}${Math.abs(wk).toFixed(1)}%`, day);
  if (rupee.length > 5) { const r = standing(rupee); if (s.rupeeWeekPct && Math.abs(r.weekPct) >= s.rupeeWeekPct) add(`rupee:${r.date}`, r.weekPct > 0 ? "The rupee weakened" : "The rupee strengthened", `₹${f(r.value)} for a dollar, ${Math.abs(r.weekPct).toFixed(1)}% over five readings`, r.date); }
  for (const n of headlines(news)) if (n.topics.some((t) => s.topics.includes(t)) && n.words === "trouble" && n.copies >= s.sources) add(`news:${n.first}`, n.title, `${n.copies} sites carry this story`, n.at, n.source?.url ?? null);
  return out;
}

/** input: { brent, rupee, shares, events, news?, quotes?, price?, alertSettings? }. Series are [date, value] pairs; shares are monthly. */
export function run(input) {
  need(input && typeof input === "object" && !Array.isArray(input), "Send an input object"); const notes = [], brent = series(input.brent, "Brent prices"), rupee = series(input.rupee ?? [], "Dollar rates"), shares = series((input.shares ?? []).map((p) => (Array.isArray(p) && /^\d{4}-\d\d$/.test(p[0]) ? [p[0] + "-01", p[1]] : p)), "Share index"); need(brent.length > 21, "Brent needs at least 22 prices");
  const news = headlines(input.news ?? []), study = eventStudy(brent, input.events ?? []), measured = input.quotes?.length ? companies(brent, input.quotes) : { records: [], short: [] };
  if (measured.short.length) notes.push(`${measured.short.length} of the loaded prices cover fewer than 26 weeks beside Brent, so they are left out.`);
  const crude = standing(brent), dollar = rupee.length ? standing(rupee) : null, fired = alerts({ brent, rupee, news: input.news ?? [], price: input.price ?? null, settings: input.alertSettings });
  return { summary: { asOf: crude.date, brent: crude.value, brentWeekPct: crude.weekPct, usdinr: dollar?.value ?? null, rupeesABarrel: dollar ? crude.value * dollar.value : null, alerts: fired.length, headlines: news.length, measured: measured.records.length }, records: measured.records, crude, dollar, events: study.events, eventSummary: study.summary, shares: shares.length ? india(brent, shares) : null, rupeeLink: rupee.length ? india(brent, rupee) : null, news, alerts: fired, notes };
}
