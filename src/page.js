import { app, el, form, tiles, tone, table, line, bars, columns, message, priceKind, store, C } from "./kit.js";
import { connectFrame } from "../shared/bloom-ui.js";
import { safeUrl } from "../shared/bloom-core.js";
import { run, whatIf, companies, series, DEFAULT_ALERTS } from "./index.js";
import { EXPOSURES, STUDIES, TOPICS, SOURCES } from "./rules.js";
import { GDELT, readGdelt } from "./feed.js";

/* Every sentence goes through T, so src/hi.json can be checked against the page. */
const T = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
const usd = (v) => `$${v.toFixed(2)}`, inr = (v) => C.inr(v, 0), move = (v) => (v === null || v === undefined ? "–" : C.signed(v, (x) => C.pct(x, 1))), day = (d) => C.showDate(d), month = (m) => C.showDate(m + "-01").replace(/^\d+ /, "");
const link = (label, url) => { const u = safeUrl(url); return u ? el("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, label) : label; };
const when = (at) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(at));
const RISE = { hurts: T("Usually hurts"), helps: T("Usually helps"), mixed: T("Mixed") }, KIND = { war: T("War"), attack: T("Attack"), blockade: T("Blockade"), shipping: T("Shipping"), easing: T("Easing") };

/* ---- data: bundled with the page, and a newer copy from the public address when there is one ---- */
const PUBLIC = "https://samapth-003.github.io/bloom-world-events/src/data/", HERE = new URL("./data/", import.meta.url).href;
const json = async (url) => { const r = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`${url} answered ${r.status}`); return r.json(); };
const bundle = async (base) => { const [market, news, status] = await Promise.all(["market.json", "news.json", "status.json"].map((f) => json(base + f))); return { market, news, status }; };
const events = await json(new URL("./timeline.json", import.meta.url).href);
let base = await bundle(HERE), direct = [], directAt = null, sentNews = [], quotes = null, quotesFrom = null, instrument = null, data;
const checked = () => [base.status.newsAt, directAt].filter(Boolean).sort().at(-1) ?? null;
const settings = () => { const s = store.get("alerts", {}); return { ...DEFAULT_ALERTS, ...(C.isObject(s) ? s : {}) }; }, typedPrice = () => { const p = store.get("price", null); return C.isObject(p) && p.value > 0 && C.isDate(p.date) ? p : null; };
const allNews = () => [...new Map([...base.news, ...direct, ...sentNews].map((n) => [n.uid, n])).values()];
function build() { data = run({ ...base.market, events, news: allNews(), quotes: quotes ?? [], price: typedPrice(), alertSettings: settings() }); }
build();

/* ---- sections ---- */
const alertList = (list) => el("ul", { class: "wire" }, list.map((a) => el("li", {}, el("b", {}, a.url ? link(a.title, a.url) : a.title), el("div", { class: "muted small" }, `${a.detail}. ${a.date.length > 10 ? when(a.date) : day(a.date)}`))));
const wire = (list) => el("ul", { class: "wire" }, list.map((n) => el("li", {}, link(n.title, n.source.url), el("div", { class: "muted small" }, [when(n.at), n.source.name.replace(", found through GDELT", ""), n.copies > 1 && T("{n} sites", { n: n.copies })].filter(Boolean).join(" · ")))));

const now = (ctx) => {
  const c = data.crude, d = data.dollar, s = ctx.state("now", { span: 250, topic: "all" }), b = base.market.brent, age = C.daysBetween(c.date, C.todayIST());
  const chart = ctx.live(() => { const p = b.slice(-s.span); return line({ title: T("Brent crude oil"), sub: T("US dollars a barrel, spot price"), x: p.map((x) => day(x[0]).replace(s.span > 300 ? /^\d+ / : / \d{4}$/, "")), tipX: p.map((x) => day(x[0])), format: usd, axis: (v) => "$" + C.group(v), series: [{ name: "Brent", values: p.map((x) => x[1]) }] }); });
  const list = ctx.live(() => { const l = data.news.filter((n) => s.topic === "all" || n.topics.includes(s.topic)).slice(0, 40); return l.length ? wire(l) : message(T("No headlines on this topic in the last two weeks.")); });
  const ask = el("button", { type: "button", onclick: async () => { ask.disabled = true; note.textContent = T("Looking for newer headlines…"); note.textContent = (await askGdelt()) ? T("Headlines checked just now.") : T("The news service did not answer. It limits how often it can be asked, so try again in a minute."); ask.disabled = false; list.now(); } }, T("Look for newer headlines")), note = el("span", { class: "muted small", "aria-live": "polite" }, checked() ? T("Last checked {time}", { time: when(checked()) }) : T("Not checked yet"));
  return [data.alerts.length > 0 && el("section", { class: "alertbox" }, el("h2", {}, T("Alerts")), alertList(data.alerts)),
    tiles([{ label: T("Brent crude"), value: usd(c.value), note: T("Official price for {date}", { date: day(c.date) }) }, { label: T("Over five readings"), value: move(c.weekPct), note: T("One day {day}, a month {month}", { day: move(c.dayPct), month: move(c.monthPct) }) }, d && { label: T("A barrel in rupees"), value: inr(c.value * d.value), note: T("₹{rate} a dollar on {date}", { rate: d.value.toFixed(2), date: day(d.date) }) }, { label: T("Highest in a year"), value: usd(c.high.value), note: day(c.high.date) }]),
    age > 1 && message(T("This price is {n} days old. The official price is free but comes out about once a week. Enter today's price under Alerts to use a newer one.", { n: age })),
    form([{ key: "span", label: T("Period"), type: "select", options: [[63, T("3 months")], [250, T("1 year")], [1250, T("5 years")], [6000, T("Since 2006")]] }], s, () => { s.save(); chart.now(); }), chart.node,
    el("h2", {}, T("Latest headlines")), el("p", { class: "muted" }, T("Collected by machine from news sites and not checked. Open a story before you rely on it.")), el("div", { class: "row" }, ask, note),
    form([{ key: "topic", label: T("Topic"), type: "select", options: [["all", T("All topics")], ...TOPICS.list.map((t) => [t.id, t.name])] }], s, () => { s.save(); list.now(); }), list.node];
};

const history = (ctx) => {
  const s = ctx.state("history", { id: "2026-war" }), b = base.market.brent, rowsIn = data.eventSummary;
  const one = ctx.live(() => { const e = data.events.find((x) => x.id === s.id) ?? data.events[0], i = b.findIndex((p) => p[0] >= e.date), at = i < 0 ? b.length : i, p = b.slice(Math.max(0, at - 20), at + 41); return [el("h3", {}, e.title), el("p", {}, e.detail + " ", link(e.source.name, e.source.url)), line({ title: T("Brent around {date}", { date: day(e.date) }), sub: T("US dollars a barrel, from 20 readings before to 40 after"), x: p.map((x) => day(x[0]).replace(/ \d{4}$/, "")), tipX: p.map((x) => day(x[0])), format: usd, axis: (v) => "$" + C.group(v), series: [{ name: "Brent", values: p.map((x) => x[1]) }], marks: e.effect ? [{ value: e.effect.price, name: T("Before the event: {price}", { price: usd(e.effect.price) }) }] : [] })]; });
  const show = data.events.map((e) => ({ ...e, kindName: KIND[e.kind], d1: e.effect?.moves[0] ?? null, d5: e.effect?.moves[1] ?? null, d20: e.effect?.moves[2] ?? null }));
  return [el("h2", {}, T("What Brent did after war and attacks")), table([{ key: "window", label: T("After"), left: true }, { key: "rose", label: T("Price was higher"), left: false }, { key: "median", label: T("Middle move"), format: move, tone: true }, { key: "range", label: T("Lowest to highest"), left: false }, { key: "usual", label: T("Ordinary move, up or down"), format: (v) => C.pct(v, 1) }], rowsIn.filter((r) => r.events).map((r) => ({ window: r.readings === 1 ? T("1 trading day") : T("{n} trading days", { n: r.readings }), rose: T("{a} of {b} events", { a: r.rose, b: r.events }), median: r.median, range: T("{low} to {high}", { low: move(r.lowest), high: move(r.highest) }), usual: r.usual })), { fixed: true, plain: true, caption: T("Brent after events") }),
    message(T("These events were picked because they made news, and there are few of them, so the next one can easily differ. Other things also moved the price in the same days.")),
    el("h2", {}, T("Events")), el("p", { class: "muted" }, T("Choose an event to see its chart.")), table([{ key: "date", label: T("Date"), format: day, left: true }, { key: "title", label: T("Event"), left: true }, { key: "kindName", label: T("Kind"), left: true }, { key: "d1", label: T("1 day"), format: move, tone: true }, { key: "d5", label: T("5 days"), format: move, tone: true }, { key: "d20", label: T("20 days"), format: move, tone: true }], show, { onpick: (r) => { s.id = r.id; s.save(); one.now(); one.node.scrollIntoView({ block: "start", behavior: "smooth" }); }, csv: "bloom-world-events.csv", caption: T("Events") }),
    form([{ key: "id", label: T("Event"), type: "select", options: data.events.map((e) => [e.id, `${day(e.date)}: ${e.title}`]), wide: true }], s, () => { s.save(); one.now(); }), el("p", {}), one.node];
};

const strength = (p) => (!p.clear ? T("No clear link") : p.r > 0 ? T("Moved together") : T("Moved opposite ways"));
const indiaTab = () => {
  const a = data.shares, r = data.rupeeLink; if (!a || !r) return message(T("The share index or the dollar rate is missing."));
  const periods = (x, label) => table([{ key: "name", label: T("Period"), left: true }, { key: "span", label: T("Months"), left: true }, { key: "per10", label, format: move, tone: false }, { key: "r2", label: T("Explained by crude"), format: (v) => C.pct(100 * v, 0) }, { key: "link", label: T("Reading"), left: true }], x.periods.map((p) => ({ ...p, name: { "All years": T("All years"), "Last 10 years": T("Last 10 years"), "Last 3 years": T("Last 3 years") }[p.name], span: T("{from} to {to}", { from: month(p.from), to: month(p.to) }), link: strength(p) })), { fixed: true, plain: true, caption: label });
  const groups = [a.jump && { name: T("Crude up 10% or more"), ...a.jump }, a.all && { name: T("All months"), ...a.all }, a.drop && { name: T("Crude down 10% or more"), ...a.drop }].filter(Boolean), three = a.periods.at(-1), ten = a.periods.at(-2), roll = a.rolling;
  return [el("h2", {}, T("Indian shares and crude oil")), el("p", {}, three.clear && three.r < 0 ? T("In the last three years Indian shares tended to fall in months when crude rose. Over the whole record since 2007 that was not the rule: both often rose together, for example when the world economy was strong.") : T("The link between Indian shares and crude changes over time. Read the recent years and the whole record side by side.")),
    periods(a, T("Shares when crude rises 10%")), bars({ title: T("Average change of Indian shares in the month"), sub: groups.map((g) => T("{name}: {n} months, shares rose in {rose}", { name: g.name, n: g.months, rose: g.rose })).join(". "), items: groups.map((g) => ({ name: g.name, value: g.average })), format: move }),
    line({ title: T("How closely shares and crude moved, three years at a time"), sub: T("Above 0: same direction. Below 0: opposite. Near 0: no link"), x: roll.map((p) => month(p[0])), format: (v) => v.toFixed(2), zero: true, axis: (v) => v.toFixed(1), height: 230, series: [{ name: T("Link"), values: roll.map((p) => p[1]) }] }),
    el("h2", {}, T("The rupee and crude oil")), el("p", {}, T("A plus sign means the dollar cost more rupees, so the rupee weakened.")), periods(r, T("Dollar in rupees when crude rises 10%")),
    message(T("Monthly averages. Two things moving together does not prove that one caused the other. Interest rates, foreign funds and world markets moved in the same months."))];
};

const loadPrices = (ctx) => { const out = el("div", { "aria-live": "polite" }), input = el("input", { type: "file", accept: ".csv,.txt,.json,text/csv,application/json", multiple: true, onchange: async () => { try { const all = []; for (const f of input.files) { if (f.size > 40e6) throw new Error(T("This file is over 40 MB. Cut it down to the companies or dates you need.")); all.push(...priceKind.read(await f.text(), f.name)); } companies(series(base.market.brent, "Brent"), all); quotes = all; quotesFrom = "file"; build(); ctx.refresh(); } catch (e) { out.replaceChildren(el("p", { class: "notice error", role: "alert" }, e.message)); } } });
  return el("div", { class: "fields" }, el("div", { class: "field wide" }, el("label", {}, T("Load daily prices"), input), el("small", {}, T("At least 26 weeks for each company, and NIFTY 50 as well if you have it. NSE and broker price files work. Files stay on this device.")), out)); };
const sectors = (ctx) => {
  const mine = EXPOSURES.find((g) => g.companies.some((c) => c.id === instrument)), name = mine?.companies.find((c) => c.id === instrument)?.name, m = data.records, seen = new Map(m.map((r) => [r.instrument, r]));
  const rowsOut = m.map((r) => ({ ...r, label: r.name ?? r.instrument.replace(/^(NSE|BSE):/, ""), groupName: r.groupName ?? "–", reading: !r.clear ? T("No clear link") : r.per10 > 0 ? T("Rose with crude") : T("Fell when crude rose") })), banks = m.filter((r) => r.group === "banks"), mean = (l, k) => l.reduce((s, r) => s + r[k], 0) / l.length;
  return [mine && message(el("b", {}, `${name}: ${RISE[mine.rise]}. `), mine.why), el("h2", {}, T("Who a crude rise touches")), el("p", { class: "muted" }, T("From how each business earns money. This is reasoning, not a measurement or advice.")),
    ...EXPOSURES.map((g) => el("details", { class: "sector", open: g.id === "banks" || g === mine }, el("summary", {}, el("b", {}, g.name), el("span", { class: "pill " + g.rise }, RISE[g.rise])), el("p", {}, g.why), el("p", { class: "small muted" }, g.companies.map((c) => `${c.name} (${c.id.slice(4)})`).join(", ")))),
    el("h2", {}, T("Measured from share prices")), m.length ? [banks.length > 1 && tiles([{ label: T("Bank Nifty banks when crude rises 10%"), value: move(mean(banks, "per10")), note: T("Average of {n} banks, weekly moves", { n: banks.length }) }, { label: T("Banks with a clear link"), value: T("{a} of {b}", { a: banks.filter((r) => r.clear).length, b: banks.length }) }]),
      table([{ key: "label", label: T("Company"), left: true }, { key: "groupName", label: T("Group"), left: true }, { key: "per10", label: T("Share when crude rises 10%"), format: move, tone: true }, { key: "beyondMarketPer10", label: T("Beyond the Nifty 50"), format: move, tone: true }, { key: "explainedPct", label: T("Explained by crude"), format: (v) => C.pct(v, 0) }, { key: "weeks", label: T("Weeks") }, { key: "reading", label: T("Reading"), left: true }], rowsOut, { csv: "bloom-crude-sensitivity.csv", caption: T("Company moves against crude") }),
      el("p", { class: "muted" }, T("Weekly moves over up to three years. With many companies, about 1 in 20 will look clear by chance alone."))] : message(T("No real share prices are loaded, so nothing is measured yet. Free price feeds may not be shown to others, so load a file of your own.")), ...data.notes.map((n) => message(n)), quotesFrom !== "dashboard" && loadPrices(ctx), seen.size > 0 && quotesFrom === "file" && el("button", { type: "button", onclick: () => { quotes = null; quotesFrom = null; build(); ctx.refresh(); } }, T("Remove the loaded prices"))];
};

const what = (ctx) => { const s = ctx.state("what", { change: 10, price: null, rate: null }), live = ctx.live(() => { const x = whatIf({ price: s.price ?? typedPrice()?.value ?? data.crude.value, changePct: s.change, usdinr: s.rate ?? data.dollar?.value }), pts = (v) => C.signed(v, (y) => T("{v} points", { v: y.toFixed(2) }));
  return [tiles([{ label: T("Brent would be"), value: usd(x.to), note: T("{move} dollars", { move: C.signed(x.dollars, (v) => v.toFixed(2)) }) }, { label: T("A barrel in rupees"), value: inr(x.rupeesThen), note: T("From {now}, at the same dollar rate", { now: inr(x.rupeesNow) }) }, { label: T("Inflation in India"), value: pts(x.inflationPts), note: T("If the 2025 study holds") }, { label: T("Current account deficit"), value: pts(x.currentAccountPts), note: T("Of GDP, if the 2019 study holds") }]), x.outside && message(T("This change is far beyond what the studies measured, so treat the result with care.")),
    ...Object.values(STUDIES).map((y) => el("p", {}, y.says + " ", link(y.name, y.url))), message(T("The studies give their authors' views, not those of the Reserve Bank. Real effects also depend on fuel taxes, pump prices, discounts on crude and the dollar rate."))]; });
  return el("div", { class: "split" }, el("section", { class: "controls" }, form([{ key: "change", label: T("Crude changes by %"), min: -90, max: 300 }, { key: "price", label: T("Brent now, dollars"), above: 0, optional: true, placeholder: data.crude.value.toFixed(2) }, { key: "rate", label: T("Rupees for one dollar"), above: 0, optional: true, placeholder: data.dollar?.value.toFixed(2) }], s, () => { s.save(); live.run(); })), live.node); };

const alertTab = (ctx) => {
  const v = { ...settings(), price: typedPrice()?.value ?? null, houthi: settings().topics.includes("houthi"), hormuz: settings().topics.includes("hormuz"), supply: settings().topics.includes("supply"), sanctions: settings().topics.includes("sanctions") };
  const live = ctx.live(() => { build(); return [el("h2", {}, T("True now")), data.alerts.length ? alertList(data.alerts) : message(T("Nothing to report with these settings."))]; });
  const keep = (x, k) => { if (k === "price") { if (x.price) store.set("price", { value: x.price, date: C.todayIST() }); else store.remove("price"); } store.set("alerts", { above: x.above, below: x.below, dayPct: x.dayPct, weekPct: x.weekPct, rupeeWeekPct: x.rupeeWeekPct, sources: x.sources, topics: TOPICS.list.map((t) => t.id).filter((t) => x[t]) }); live.run(); };
  const can = "Notification" in window, state = el("p", { class: "muted small", "aria-live": "polite" }), say = () => { state.textContent = !can ? T("This browser can't show notifications.") : Notification.permission === "granted" ? T("Notifications are on. They appear while this page is open.") : Notification.permission === "denied" ? T("Notifications are blocked in the browser's settings for this page.") : ""; }; say();
  return el("div", { class: "split" }, el("section", { class: "controls" }, form([{ key: "price", label: T("Brent price today, dollars"), above: 0, optional: true, hint: T("Optional. From any news or broker screen. Used until a newer official price arrives"), wide: true }, { key: "above", label: T("Brent at or above"), above: 0, optional: true }, { key: "below", label: T("Brent at or below"), above: 0, optional: true }, { key: "dayPct", label: T("Brent moves in a day, %"), above: 0, optional: true }, { key: "weekPct", label: T("Brent moves in five days, %"), above: 0, optional: true }, { key: "rupeeWeekPct", label: T("Rupee moves in five days, %"), above: 0, optional: true }, { key: "sources", label: T("News sites carrying a story"), min: 1, max: 50, integer: true, hint: T("More sites means fewer false alarms") }, ...TOPICS.list.map((t) => ({ key: t.id, label: t.name, type: "check", wide: true }))], v, keep)),
    el("div", {}, live.node, el("h2", {}, T("Get told")), can && Notification.permission === "default" && el("button", { class: "primary", type: "button", onclick: async (e) => { await Notification.requestPermission(); say(); e.target.hidden = Notification.permission !== "default"; } }, T("Notify me on this device")), state, el("p", {}, T("For alerts on your phone with everything closed, the repository can send them through Telegram every hour. The README has the steps.")))); };

const about = () => [el("h2", {}, T("Where the data comes from")), table([{ key: "name", label: T("Source"), left: true, format: (v, r) => link(v, r.url) }, { key: "what", label: T("Gives"), left: true }, { key: "delay", label: T("How late"), left: true }, { key: "terms", label: T("Terms"), left: true }], SOURCES, { fixed: true, plain: true, caption: T("Sources") }),
  base.status.problems?.length > 0 && message(T("At the last check these did not answer, so their earlier data is shown: {list}.", { list: base.status.problems.join(", ") })), el("h2", {}, T("How it is worked out")),
  el("p", {}, T("Event moves start from the last price before the event. Ordinary moves use the same number of days from every day since 2006.")), el("p", {}, T("A link is called clear when its slope is more than twice its own error. That still leaves room for chance.")), el("p", {}, T("Headlines are sorted by the words in them. A news alert needs several sites carrying nearly the same headline, with words of trouble in it."))];

const ctx = app({ id: "24", name: T("War and crude oil"), about: T("World events that move crude oil, and what crude has meant for Indian shares, banks and the rupee."),
  foot: [T("Prices are real and dated. Past moves are a record, not a forecast.")],
  tabs: [{ id: "now", label: T("Now"), render: now }, { id: "events", label: T("Past events"), render: history }, { id: "india", label: T("India"), render: indiaTab }, { id: "sectors", label: T("Banks and sectors"), render: sectors }, { id: "what", label: T("What if"), render: what }, { id: "alerts", label: T("Alerts"), render: alertTab }, { id: "about", label: T("Sources"), render: about }] });
build(); ctx.refresh(); // saved settings can be read only once the page has its name

/* ---- data from the dashboard or terminal ---- */
connectFrame(({ input = {}, context = {} }) => {
  const q = (input.quotes ?? []).filter((r) => /^(NSE|BSE):/.test(r.instrument)); if (q.length) { quotes = q; quotesFrom = "dashboard"; } sentNews = input.news ?? []; instrument = context.instrument ?? null;
  try { build(); } catch (e) { console.warn(e); quotes = null; quotesFrom = null; sentNews = []; build(); } ctx.refresh();
});

/* ---- staying current while open ---- */
let asked = 0;
async function askGdelt() { // one request a minute at most: the service is shared and free
  if (Date.now() - asked < 60000) return false; asked = Date.now();
  try { const r = await fetch(GDELT, { signal: AbortSignal.timeout(25000) }); if (!r.ok) return false; const list = readGdelt(await r.text()); if (!list.length) return false; direct = [...new Map([...direct, ...list].map((n) => [n.uid, n])).values()].slice(-600); directAt = new Date().toISOString(); build(); tell(); return true; } catch { return false; }
}
async function tell() {
  const seen = store.get("told", null), ids = data.alerts.map((a) => a.id); store.set("told", [...new Set([...(Array.isArray(seen) ? seen : []), ...ids])].slice(-300));
  if (!Array.isArray(seen) || !("Notification" in window) || Notification.permission !== "granted") return;
  for (const a of data.alerts.filter((x) => !seen.includes(x.id))) { try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) await reg.showNotification(a.title, { body: a.detail, tag: a.id }); else new Notification(a.title, { body: a.detail, tag: a.id }); } catch { /* some browsers allow neither */ } }
}
const busy = () => document.activeElement?.matches?.("input,select,textarea");
async function freshen() {
  let changed = false;
  for (const from of HERE === PUBLIC ? [HERE] : [HERE, PUBLIC]) { try { const b = await bundle(from); if (Array.isArray(b.market.brent) && b.market.brent.length > 1000 && b.status.checkedAt > base.status.checkedAt) { const kept = base; base = b; try { build(); changed = true; } catch { base = kept; build(); } } } catch { /* offline, or not public yet: keep what is shown */ } }
  const t = checked(); if (!t || Date.now() - Date.parse(t) > 30 * 60000) changed = (await askGdelt()) || changed;
  tell(); if (changed && !busy()) ctx.refresh();
}
freshen(); setInterval(() => { if (!document.hidden) freshen(); }, 15 * 60000);
