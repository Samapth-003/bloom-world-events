/* Readers for the public sources. Each takes the text a source sends and gives plain data, or throws. */
import { BloomError } from "../shared/bloom-core.js";
import { newsRecord as news, text } from "../src/feed.js";
export { readGdelt } from "../src/feed.js";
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
