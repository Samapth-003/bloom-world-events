/* Readers for the public sources. Each takes the text a source sends and gives plain data, or throws. */
import { BloomError } from "../shared/bloom-core.js";
import { inflateRawSync } from "node:zlib";
import { newsRecord as news, text, tidy } from "../src/feed.js";
const fail = (m) => { throw new BloomError("UPSTREAM_INVALID", m); };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** EIA daily history page: one row a week, Monday to Friday. */
export function readEia(page) {
  const out = [];
  for (const row of page.match(/<tr>[\s\S]*?<\/tr>/g) ?? []) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1])), head = cells[0]?.match(/^(\d{4}) ([A-Z][a-z]{2})-\s*(\d{1,2}) to /);
    if (!head || cells.length !== 6) continue;
    const monday = Date.UTC(+head[1], MONTHS.indexOf(head[2]), +head[3]);
    cells.slice(1).forEach((v, i) => { if (/^\d+(\.\d+)?$/.test(v) && +v > 0) out.push([new Date(monday + i * 86400000).toISOString().slice(0, 10), +v]); });
  }
  if (out.length < 5000) fail("The EIA price page has changed or is incomplete");
  return out;
}
/** Federal Reserve H.10 history page: "31-DEC-26" and a rate, or ND for no data. */
export function readFed(page) {
  const out = [];
  for (const row of page.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
    const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => text(m[1])), d = cells[0]?.match(/^(\d{1,2})-([A-Z]{3})-(\d{2})$/i);
    if (!d || !/^\d+(\.\d+)?$/.test(cells[1] ?? "")) continue;
    const m = MONTHS.findIndex((x) => x.toLowerCase() === d[2].toLowerCase()); if (m >= 0) out.push([iso(2000 + +d[3], m, +d[1]), +cells[1]]);
  }
  if (out.length < 4000) fail("The Federal Reserve rate page has changed or is incomplete");
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
/** EIA Today in Energy feed. */
export function readEnergy(xml) {
  const items = xml.match(/<item>[\s\S]*?<\/item>/g); if (!items) fail("The EIA article feed has changed");
  return items.flatMap((x) => { const g = (k) => text((x.match(new RegExp(`<${k}>([\\s\\S]*?)</${k}>`)) ?? [])[1]?.replace(/^<!\[CDATA\[|\]\]>$/g, "") ?? ""), at = Date.parse(g("pubDate").replace(/\s+/g, " ")), url = g("link"); return g("title") && url && Number.isFinite(at) ? [news("eia", g("title"), url, new Date(at).toISOString(), "US Energy Information Administration")] : []; });
}
/** The first file inside a zip archive, as text. */
export function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); if (end < 0) fail("A GDELT file arrived incomplete");
  const c = buf.readUInt32LE(end + 16), method = buf.readUInt16LE(c + 10), size = buf.readUInt32LE(c + 20), at = buf.readUInt32LE(c + 42), from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), body = buf.subarray(from, from + size);
  return (method === 0 ? body : method === 8 ? inflateRawSync(body, { maxOutputLength: 2e8 }) : fail("A GDELT file uses an unknown packing")).toString("utf8");
}
/** GDELT knowledge graph, one article a line: time, site and address in columns 2, 4 and 5, the title among the extras in column 27. */
export function readGraph(tsv) {
  return tsv.split("\n").flatMap((line) => {
    const c = line.split("\t"), t = c[1]?.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/), title = tidy(c[26]?.match(/<PAGE_TITLE>([\s\S]*?)<\/PAGE_TITLE>/)?.[1] ?? ""), url = (c[4] ?? "").trim().replace(/^(https:\/\/[^/:]+):443\//, "$1/");
    return t && title && /^https?:\/\/[^\s]+$/.test(url) && url.length < 1000 ? [news("gdelt", title, url, `${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}.000Z`, `${c[3]}, found through GDELT`)] : [];
  });
}
