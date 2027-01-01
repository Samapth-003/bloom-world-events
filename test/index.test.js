import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { run, series, after, fit, alerts, whatIf, headlines, readHeadline, companies, india, weekly, standing } from "../src/index.js";
import { EXPOSURES, TOPICS } from "../src/rules.js";
import { readGdelt } from "../src/feed.js";
import { deflateRawSync } from "node:zlib";
import { readEia, readFed, readEnergy, readGraph, unzip } from "../tools/sources.mjs";
import { parseManifest, isInstrument, parseBatch, defineRecord, f } from "../shared/bloom-core.js";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const flat = (n, v = 80, from = "2026-01-01") => Array.from({ length: n }, (_, i) => [addDays(from, i), v]);

test("event moves start from the last price before the event", () => {
  const s = [["2026-02-26", 70], ["2026-02-27", 100], ["2026-03-02", 110], ["2026-03-03", 120], ["2026-03-04", 90]];
  const e = after(s, "2026-02-28", [1, 2, 3, 4]); assert.equal(e.from, "2026-02-27");
  near(e.moves[0], 10); near(e.moves[1], 20); near(e.moves[2], -10); assert.equal(e.moves[3], null);
  near(after(s, "2026-02-27", [1]).moves[0], 100 * (100 / 70 - 1)); // the event day itself is not "before"
  assert.equal(after(s, "2026-02-01"), null); assert.equal(after(s, "2026-06-01"), null);
});
test("fit matches a worked example", () => {
  const r = fit([1, 2, 3, 4, 5, 6, 7, 8], [2, 1, 4, 3, 7, 8, 9, 9]); near(r.slope, 1.25); near(r.r, 52.5 / Math.sqrt(42 * 73.875)); assert.ok(r.clear);
  assert.equal(fit([1, 1, 1, 1, 1, 1, 1, 1], [1, 2, 3, 4, 5, 6, 7, 8]), null);
});
test("bad series are refused", () => {
  assert.throws(() => series([["2026-01-01", 1], ["2026-01-01", 2]], "X"), /twice/); assert.throws(() => series([["2026-02-30", 1]], "X")); assert.throws(() => series([["2026-02-03", 0]], "X"), /more than zero/); assert.throws(() => run({ brent: [] }), /at least 22/);
});
test("the running month is left out of monthly links", () => {
  const b = [], r = []; for (let i = 0; i < 1200; i++) { const d = addDays("2022-01-01", i); b.push([d, 80 + 10 * Math.sin(i / 50)]); r.push([d, 90 + 2 * Math.sin(i / 50)]); }
  assert.equal(b.at(-1)[0].slice(0, 7), "2025-04"); assert.equal(india(b, r).points.at(-1).month, "2025-03");
});
test("weeks end on Friday", () => { const w = weekly([["2026-12-28", 1], ["2026-12-31", 2], ["2027-01-01", 3], ["2027-01-02", 4]]); assert.deepEqual([...w], [["2027-01-01", 3], ["2027-01-08", 4]]); });
test("a company built to fall when crude rises is found, and market moves are taken out", () => {
  const brent = [], quotes = []; let b = 80, c = 100, m = 20000; const put = (instrument, d, price) => quotes.push({ instrument, at: d + "T15:30:00+05:30", price, span: "day" });
  for (let i = 0; i < 60; i++) { const d = addDays("2025-01-03", 7 * i), x = 3 * Math.sin(i * 1.7), y = 2 * Math.cos(i * 2.3); b *= 1 + x / 100; m *= 1 + y / 100; c *= 1 + (-0.4 * x + y) / 100; brent.push([d, b]); put("NSE:BPCL", d, c); put("NSE:NIFTY 50", d, m); put("SAMPLE:TRIVA", d, c); }
  const { records } = companies(brent, quotes), r = records.find((x) => x.instrument === "NSE:BPCL"); near(r.beyondMarketPer10, -4, 0.01); assert.ok(r.beyondClear); assert.equal(r.group, "marketing"); assert.ok(!records.some((x) => x.instrument.startsWith("SAMPLE")));
});
test("alerts: levels, moves, and no repeat for the same facts", () => {
  const up = [...flat(30, 95), ["2026-02-01", 101]], a = alerts({ brent: up }); assert.deepEqual(a.map((x) => x.id), ["above:100:2026-02-01", "day:2026-02-01"]); assert.deepEqual(alerts({ brent: up }), a);
  assert.deepEqual(alerts({ brent: flat(30, 90) }), []); assert.equal(alerts({ brent: flat(30, 120) })[0].id, "above:100:holding");
  const t = alerts({ brent: flat(30, 90), price: { value: 97, date: "2026-02-02" } }); assert.deepEqual(t.map((x) => x.id), ["day:2026-02-02"]);
  assert.deepEqual(alerts({ brent: flat(30, 90), price: { value: 150, date: "2026-01-02" } }), []); // an older typed price is ignored
  assert.deepEqual(alerts({ brent: up, settings: { above: null, dayPct: null } }), []);
});
const item = (uid, title, hour = 10) => ({ uid, title, at: `2027-01-01T${hour}:00:00.000Z`, source: { name: "x", url: "https://example.org/" + uid } });
test("news alerts need several sites and words of trouble", () => {
  const t = "Houthis attack tanker near Yanbu port in Red Sea", two = [item("a", t), item("b", t + " - Daily News", 11)], b = flat(30, 90);
  assert.equal(headlines(two).length, 1); assert.equal(headlines(two)[0].copies, 2); assert.equal(alerts({ brent: b, news: two, settings: { sources: 3 } }).length, 0); assert.equal(alerts({ brent: b, news: [...two, item("c", t, 12)], settings: { sources: 3 } })[0].id, "news:a");
  assert.equal(alerts({ brent: b, news: [1, 2, 3].map((i) => item("p" + i, "Houthis agree to ceasefire and peace talks on Red Sea ships")), settings: { sources: 3 } }).length, 0);
});
test("headline words", () => {
  assert.deepEqual(readHeadline("Iran's navy seizes tanker in Strait of Hormuz"), { topics: ["hormuz", "supply"], words: "trouble" }); assert.deepEqual(readHeadline("Warner Bros shares rise").topics, []); assert.equal(readHeadline("Iran peace deal reached").words, "easing"); assert.deepEqual(readHeadline("Award for Hollywood star").topics, []);
});
test("what if scales the published studies", () => { const x = whatIf({ price: 100, changePct: 10, usdinr: 90 }); near(x.to, 110); near(x.inflationPts, 0.2); near(x.currentAccountPts, 0.43); near(x.importBillUsd, 12.5e9, 1); near(x.rupeesThen, 9900, 1e-6); assert.throws(() => whatIf({ price: 100, changePct: -95, usdinr: 90 })); });

test("source readers", () => {
  const weeks = Array.from({ length: 1300 }, (_, i) => { const d = new Date(Date.UTC(2005, 11, 5) + i * 7 * 86400000); return `<tr> <td class='B6'>&nbsp;&nbsp;${d.getUTCFullYear()} ${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}-${String(d.getUTCDate()).padStart(2)} to X</td>${["1.5", "2", "", "4", "5"].map((v) => `<td class='B3'>${v}</td>`).join("")}</tr>`; }).join("");
  const e = readEia(weeks); assert.deepEqual(e.slice(0, 4), [["2005-12-05", 1.5], ["2005-12-06", 2], ["2005-12-08", 4], ["2005-12-09", 5]]); assert.throws(() => readEia("<html>busy</html>"), /changed/);
  const rows = Array.from({ length: 4100 }, (_, i) => { const d = new Date(Date.UTC(2010, 0, 1) + i * 86400000); return `<tr><th>${d.getUTCDate()}-${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" }).toUpperCase()}-${String(d.getUTCFullYear()).slice(2)} </th><td> ${i === 1 ? "ND" : "45.5"} </td></tr>`; }).join("");
  const r = readFed(rows); assert.deepEqual(r.slice(0, 2), [["2010-01-01", 45.5], ["2010-01-03", 45.5]]);
  const g = readGdelt(JSON.stringify({ articles: [{ url: "https://a.example/x%20title=", title: "Oil up 1. 3 % , says &lt;b&gt;report", seendate: "20270101T081500Z", domain: "a.example" }, { url: "javascript:alert(1)", title: "x", seendate: "20270101T081500Z" }, { title: "no address" }, null] }));
  assert.equal(g.length, 1); assert.equal(g[0].title, "Oil up 1.3%, says <b>report"); assert.equal(g[0].source.url, "https://a.example/x"); assert.equal(g[0].at, "2027-01-01T08:15:00.000Z"); assert.deepEqual(readGdelt("{}"), []); assert.throws(() => readGdelt("Please limit requests"));
  assert.equal(readEnergy("<item><title>A &amp; B</title><link>https://www.eia.gov/a</link><pubDate>Wed, 30 Dec 2026  09:00:00 EST</pubDate></item>")[0].at, "2026-12-30T14:00:00.000Z");
});
test("GDELT files are unpacked and read", () => {
  const row = Array(27).fill(""); row[1] = "20270101134500"; row[3] = "a.example"; row[4] = "https://a.example:443/x"; row[26] = "<PAGE_TITLE>Iran &#x2018;ready&#x2019; for war</PAGE_TITLE>"; const body = Buffer.from(row.join("\t") + "\nbroken line\n"), z = deflateRawSync(body), local = Buffer.alloc(31), dir = Buffer.alloc(47), end = Buffer.alloc(22);
  local.writeUInt16LE(1, 26); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(z.length, 20); end.set([0x50, 0x4b, 5, 6]); end.writeUInt32LE(31 + z.length, 16);
  const [n, ...rest] = readGraph(unzip(Buffer.concat([local, z, dir, end]))); assert.equal(rest.length, 0); assert.equal(n.title, "Iran ‘ready’ for war"); assert.equal(n.source.url, "https://a.example/x"); assert.equal(n.at, "2027-01-01T13:45:00.000Z"); assert.throws(() => unzip(Buffer.from("<html>")), /incomplete/);
});
test("bundled data is complete and sound", () => {
  const m = read("../src/data/market.json"), ev = read("../src/timeline.json"), out = run({ ...m, events: ev, news: read("../src/data/news.json") });
  assert.ok(m.brent.length > 4900 && m.rupee.length > 4900 && m.shares.length >= 240); assert.ok(out.shares.periods.length === 3 && out.events.length === ev.length); assert.equal(new Set(ev.map((e) => e.id)).size, ev.length);
  for (const e of ev) { assert.match(e.source.url, /^https:\/\//); assert.ok(["war", "attack", "blockade", "shipping", "easing"].includes(e.kind)); } assert.ok(standing(m.brent).high.value >= standing(m.brent).value);
  const News = defineRecord({ title: f.text(240), category: f.text(40), country: f.text(2), language: f.text(5), tags: f.list(f.text(40)) }), Price = defineRecord({ price: f.positive(), previousClose: f.optional(f.positive()) });
  if (read("../src/data/news.json").length) parseBatch(News, read("../src/data/news.json")); parseBatch(Price, read("../src/data/crude.json"));
});
test("manifest, symbols and offline list", () => {
  parseManifest(read("../bloom.json")); const ids = EXPOSURES.flatMap((g) => g.companies.map((c) => c.id)); assert.equal(new Set(ids).size, ids.length); assert.ok(ids.every(isInstrument)); assert.equal(EXPOSURES.find((g) => g.id === "banks").companies.length, 14);
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8"); for (const x of readdirSync(new URL("../src", import.meta.url)).filter((x) => !/^(sample\.json|hi\.json|data)$/.test(x))) assert.ok(sw.includes(`src/${x}`), x);
});
test("every sentence has a Hindi text with the same inserted values", () => {
  const hi = read("../src/hi.json"), page = readFileSync(new URL("../src/page.js", import.meta.url), "utf8"), own = [...page.matchAll(/\bT\("((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
  const data = [...EXPOSURES.flatMap((g) => [g.name, g.why]), ...TOPICS.list.map((t) => t.name), ...read("../src/timeline.json").flatMap((e) => [e.title, e.detail])];
  const missing = [...new Set([...own, ...data])].filter((s) => !hi[s]); assert.deepEqual(missing, []);
  for (const [k, v] of Object.entries(hi)) assert.deepEqual([...k.matchAll(/\{\w+\}/g)].map(String).sort(), [...v.matchAll(/\{\w+\}/g)].map(String).sort(), k);
});
