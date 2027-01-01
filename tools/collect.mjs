/* Fetches the public sources and writes src/data/*.json. A source that fails keeps its last good data, and the failure is recorded.
   node tools/collect.mjs            used by .github/workflows/collect.yml
   TELEGRAM_TOKEN and TELEGRAM_CHAT  optional, sends new alerts to a phone */
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { GDELT } from "../src/feed.js";
import { readEia, readFed, readGdelt, readEnergy } from "./sources.mjs";
import { alerts, readHeadline, BRENT, RUPEE } from "../src/index.js";

const file = (n) => new URL(`../src/data/${n}`, import.meta.url), load = (n, fallback) => { try { return JSON.parse(readFileSync(file(n), "utf8")); } catch { return fallback; } };
const save = (n, v) => { const s = JSON.stringify(v, null, n === "status.json" ? 1 : 0) + "\n"; let old = null; try { old = readFileSync(file(n), "utf8"); } catch { /* first run */ } if (s !== old) writeFileSync(file(n), s); return s !== old; };
const get = async (url) => { const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; BloomWorldEvents/1.0)" }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`answered ${r.status}`); return r.text(); };
const START = "2006-12-01", KEEP_DAYS = 14, now = new Date(), nowIso = now.toISOString(), old = load("market.json", {}), problems = [];
const attempt = async (name, work) => { try { return await work(); } catch (e) { problems.push(name); console.error(`${name}: ${e.message}`); return null; } };
// New history never replaces a longer one: a cut-off page would otherwise erase years.
const longer = (fresh, kept = []) => { const f = fresh?.filter((p) => p[0] >= START); return f && f.length >= kept.length - 5 ? f : (fresh && problems.push("A price page was shorter than before"), kept); };

// GDELT can take longer than the 10 seconds Node allows for a connection, so curl asks when Node could not connect.
const slow = async (url) => { try { return await get(url); } catch (e) { if (!e.cause) throw e; console.error(`GDELT: ${e.cause.code ?? e.cause.message}, trying curl`); try { return (await promisify(execFile)("curl", ["-sS", "-f", "--connect-timeout", "40", "--max-time", "60", url], { maxBuffer: 2e7 })).stdout; } catch (c) { throw new Error(String(c.stderr || "curl is not available").trim()); } } };
const gdelt = async () => { for (let i = 0; ; i++) { try { return readGdelt(await slow(GDELT)); } catch (e) { if (i === 3) throw e; await wait(6000 + i * 5000); } } };
const [brent, rupee, energy, world] = await Promise.all([
  attempt("Brent price", async () => readEia(await get("https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=RBRTE&f=D"))),
  attempt("Dollar rate", async () => readFed(await get("https://www.federalreserve.gov/releases/h10/hist/dat00_in.htm"))),
  attempt("EIA articles", async () => readEnergy(await get("https://www.eia.gov/rss/todayinenergy.xml"))),
  attempt("GDELT headlines", gdelt),
]);
const market = { brent: longer(brent, old.brent), rupee: longer(rupee, old.rupee), shares: old.shares ?? [] };
if (market.brent.length < 1000) { console.error("No Brent history yet, so nothing was written"); process.exit(1); }
save("market.json", market);

const since = new Date(now - KEEP_DAYS * 86400000).toISOString(), byId = new Map([...load("news.json", []), ...(energy ?? []), ...(world ?? [])].map((n) => [n.uid, n]));
const recent = [...byId.values()].filter((n) => n.at >= since && n.at <= new Date(+now + 3600000).toISOString()), topical = new Set(recent.filter((n) => readHeadline(n.title).topics.length).map((n) => n.uid)), news = recent.filter((n) => topical.has(n.uid)).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.uid < b.uid ? 1 : -1)).slice(0, 600);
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
save("status.json", { checkedAt: nowIso, newsAt: world ? nowIso : state.newsAt ?? null, problems, sent: [...known, ...told].slice(-500) });
console.log(`Brent to ${market.brent.at(-1)?.[0]}, dollar to ${market.rupee.at(-1)?.[0]}, ${news.length} headlines, ${fired.length} alerts, problems: ${problems.join(", ") || "none"}`);
