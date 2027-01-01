/* Reads GDELT's list of news articles into Bloom news records. Used by the page; the collector shares the record format.
   GDELT Project, https://www.gdeltproject.org/ : free for any use with a citation and link. Only headlines and links are kept. */
import { BloomError } from "../shared/bloom-core.js";

export const GDELT = "https://api.gdeltproject.org/api/v2/doc/doc?query=" + encodeURIComponent('(houthi OR hormuz OR "red sea" OR "crude oil" OR "iran war") (oil OR crude OR tanker) sourcelang:english') + "&mode=artlist&format=json&maxrecords=100&timespan=1d&sort=datedesc";
/* Takes text out of markup. Entities last, so nothing decoded is read as a tag. */
export const text = (s) => String(s).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&#x([0-9a-f]{1,6});/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
/* A short stable id for an address. */
function hash(s) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); }
export const newsRecord = (prefix, title, url, at, name) => ({ uid: `${prefix}-${hash(url)}`, instrument: "NSE:NIFTY 50", at, source: { name: name.slice(0, 120), url }, quality: "reported", title: title.slice(0, 240), category: "Energy", country: "IN", language: "en", tags: ["world-events"] });
/* GDELT puts spaces around punctuation: "1. 3 %" and "word , word". */
export const tidy = (s) => text(s).replace(/\s+/g, " ").replace(/(\d)\. (\d)/g, "$1.$2").replace(/(\d) %/g, "$1%").replace(/\s+([,.:;!?])/g, "$1").replace(/ \/ /g, "/");
/** Times look like 20270101T081500Z. */
export function readGdelt(body) {
  let j; try { j = JSON.parse(body); } catch { throw new BloomError("UPSTREAM_INVALID", "GDELT did not send a list"); }
  return (Array.isArray(j?.articles) ? j.articles : []).flatMap((a) => {
    const t = String(a?.seendate ?? "").match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/), title = tidy(a?.title ?? ""), url = String(a?.url ?? "").replace(/(%20|\s)+title=.*$/, "");
    return t && title && /^https?:\/\/[^\s]+$/.test(url) && url.length < 1000 ? [newsRecord("gdelt", title, url, `${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}.000Z`, `${a.domain}, found through GDELT`)] : [];
  });
}
