/* Fetches the public sources and writes src/data/*.json. A source that fails keeps its last good data, and the failure is recorded.
   node tools/collect.mjs            used by .github/workflows/collect.yml
   TELEGRAM_TOKEN and TELEGRAM_CHAT  optional, sends new alerts to a phone */
import { readFileSync, writeFileSync } from "node:fs";
import { readEia, readFed, readEnergy, readGraph, unzip } from "./sources.mjs";
import { alerts, readHeadline, BRENT, RUPEE } from "../src/index.js";

const file = (n) => new URL(`../src/data/${n}`, import.meta.url), load = (n, fallback) => { try { return JSON.parse(readFileSync(file(n), "utf8")); } catch { return fallback; } };
const save = (n, v) => { const s = JSON.stringify(v, null, n === "status.json" ? 1 : 0) + "\n"; let old = null; try { old = readFileSync(file(n), "utf8"); } catch { /* first run */ } if (s !== old) writeFileSync(file(n), s); return s !== old; };
const get = async (url) => { const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; BloomWorldEvents/1.0)" }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`answered ${r.status}`); return r.text(); };
const START = "2006-12-01", KEEP_DAYS = 14, now = new Date(), nowIso = now.toISOString(), old = load("market.json", {}), problems = [];
const attempt = async (name, work) => { try { return await work(); } catch (e) { problems.push(name); console.error(`${name}: ${e.message}`); return null; } };
// New history never replaces a longer one: a cut-off page would otherwise erase years.
const longer = (fresh, kept = []) => { const f = fresh?.filter((p) => p[0] >= START); return f && f.length >= kept.length - 5 ? f : (fresh && problems.push("A price page was shorter than before"), kept); };

// GDELT publishes a file every 15 minutes. These are plain files, so they do not run into the limits of its search service.
const GRAPH = "https://storage.googleapis.com/data.gdeltproject.org/gdeltv2/", QUARTER = 900000;
let newest = null;
const gdelt = async () => {
  const last = (await get(GRAPH + "lastupdate.txt")).match(/(\d{14})\.gkg\.csv\.zip/)?.[1]; if (!last) throw new Error("the file list has changed");
  const end = Date.parse(last.replace(/^(....)(..)(..)(..)(..)(..)$/, "$1-$2-$3T$4:$5:$6Z")), from = Math.max(Date.parse(load("status.json", {}).newsAt ?? "") || 0, end - 24 * QUARTER), stamps = []; for (let t = end; t > from; t -= QUARTER) stamps.push(new Date(t).toISOString().replace(/\D/g, "").slice(0, 14));
  const one = async (stamp) => { const r = await fetch(`${GRAPH}${stamp}.gkg.csv.zip`, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`answered ${r.status}`); return readGraph(unzip(Buffer.from(await r.arrayBuffer()))).filter((n) => readHeadline(n.title).topics.length); };
  const out = []; let got = 0;
  for (let i = 0; i < stamps.length; i += 4) for (const r of await Promise.allSettled(stamps.slice(i, i + 4).map(one))) if (r.status === "fulfilled") { got++; out.push(...r.value); }
  if (stamps.length && !got) throw new Error("no file could be read");
  newest = new Date(end).toISOString(); return out;
};
const [brent, rupee, energy, world] = await Promise.all([
  attempt("Brent price", async () => readEia(await get("https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=RBRTE&f=D"))),
  attempt("Dollar rate", async () => readFed(await get("https://www.federalreserve.gov/releases/h10/hist/dat00_in.htm"))),
  attempt("EIA articles", async () => readEnergy(await get("https://www.eia.gov/rss/todayinenergy.xml"))),
  attempt("GDELT headlines", gdelt),
]);
const market = { brent: longer(brent, old.brent), rupee: longer(rupee, old.rupee), shares: old.shares ?? [] };
if (market.brent.length < 1000) { console.error("No Brent history yet, so nothing was written"); process.exit(1); }
save("market.json", market);

const since = new Date(now - KEEP_DAYS * 86400000).toISOString(), limit = new Date(+now + 3600000).toISOString(), byId = new Map([...load("news.json", []), ...(energy ?? []), ...(world ?? [])].map((n) => [n.uid, n]));
// The first eight copies of a story are kept, enough to see that several sites carry it.
const copies = new Map(), news = [...byId.values()].filter((n) => n.at >= since && n.at <= limit && readHeadline(n.title).topics.length).sort((a, b) => (a.at > b.at ? 1 : a.at < b.at ? -1 : a.uid > b.uid ? 1 : -1)).filter((n) => { const k = n.title.toLowerCase().replace(/[^a-z0-9 ]/g, "").slice(0, 60), c = (copies.get(k) ?? 0) + 1; copies.set(k, c); return c <= 8; }).reverse().slice(0, 800);
const fired = alerts({ ...market, news });
save("news.json", news);
// The same prices as Bloom price records, so the alerts and commodity functions can read them. Brent is in US dollars.
const record = (instrument, name, url) => ([d, price], i, all) => ({ uid: `${instrument.slice(3)}-${d}`, instrument, at: `${d}T23:59:00+05:30`, source: { name, url }, quality: "eod", price, ...(i ? { previousClose: all[i - 1][1] } : {}) });
save("crude.json", [...market.brent.slice(-261).map(record(BRENT, "US Energy Information Administration", "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=RBRTE&f=D")), ...market.rupee.slice(-261).map(record(RUPEE, "US Federal Reserve, H.10", "https://www.federalreserve.gov/releases/h10/hist/dat00_in.htm"))]);

const state = load("status.json", {}), known = new Set(state.sent ?? []), first = !state.checkedAt, fresh = fired.filter((a) => !known.has(a.id));
let told = [];
if (process.env.TELEGRAM_TOKEN && process.env.TELEGRAM_CHAT && !first) for (const a of fresh) await attempt("Telegram", async () => {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT, text: `${a.title}\n${a.detail}\n${a.date.slice(0, 10)}${a.url ? "\n" + a.url : ""}` }), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`answered ${r.status}`); told.push(a.id);
}); else told = fresh.map((a) => a.id);
save("status.json", { checkedAt: nowIso, newsAt: newest ?? state.newsAt ?? null, problems, sent: [...known, ...told].slice(-500) });
console.log(`Brent to ${market.brent.at(-1)?.[0]}, dollar to ${market.rupee.at(-1)?.[0]}, ${news.length} headlines, ${fired.length} alerts, problems: ${problems.join(", ") || "none"}`);
