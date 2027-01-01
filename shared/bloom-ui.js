/**
 * Bloom page helpers, contract v2. Browser only, no dependencies.
 * Source of truth: bloom-infrastructure/docs/shared/bloom-ui.js
 */
import { FRESHNESS, formatIST, formatNumber, freshness, marketStatus, toBloomError, BloomError } from "./bloom-core.js";

const SVG = "http://www.w3.org/2000/svg";
const SVG_TAGS = new Set(["svg", "path", "line", "circle", "g", "rect", "text"]);

/** h("button", { class: "primary", onclick: fn }, "Save"). Text is always inserted as text. */
export function h(tag, props = {}, ...children) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === "value" || k === "checked" || k === "disabled") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const clear = (el, ...children) => { el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false)); return el; };

/**
 * Storage that never throws. Inside the dashboard the browser blocks a page's own storage, so the dashboard keeps the
 * values. It hands them over in the frame's name, which a page can read before its first line runs.
 */
const SHELF = "bloom:store:";
const memory = new Map();
const bridge = (() => {
  try {
    if (window.parent === window || !window.name.startsWith(SHELF)) return null;
    return new Map(Object.entries(JSON.parse(window.name.slice(SHELF.length))));
  } catch { return null; }
})();
function shelve(key, text) {
  if (text === null) bridge.delete(key); else bridge.set(key, text);
  window.name = SHELF + JSON.stringify(Object.fromEntries(bridge));
  window.parent.postMessage({ type: "bloom:store", key, value: text }, "*");
}
export const storage = {
  get(key, fallback = null) {
    try { const v = bridge ? bridge.get(key) ?? null : localStorage.getItem("bloom." + key); if (v !== null) return JSON.parse(v); } catch { /* blocked or damaged */ }
    return memory.has(key) ? memory.get(key) : fallback;
  },
  set(key, value) {
    if (bridge) { const text = JSON.stringify(value); if (bridge.get(key) !== text) shelve(key, text); return true; }
    memory.set(key, value);
    try { localStorage.setItem("bloom." + key, JSON.stringify(value)); return true; } catch { return false; }
  },
  remove(key) { memory.delete(key); if (bridge) return shelve(key, null); try { localStorage.removeItem("bloom." + key); } catch { /* blocked */ } },
};

export const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};
export function setTheme(theme, save = true) {
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  if (save) storage.set("theme", theme);
}

/** The Bloom mark: a marigold. */
export function mark() {
  const petals = [];
  for (let i = 0; i < 8; i++) petals.push(h("path", { d: "M16 15C12.4 11.6 12.6 5.4 16 2c3.4 3.4 3.6 9.6 0 13Z", transform: `rotate(${i * 45} 16 16)`, fill: "currentColor", opacity: i % 2 ? ".62" : "1" }));
  return h("svg", { viewBox: "0 0 32 32", "aria-hidden": "true" }, petals, h("circle", { cx: 16, cy: 16, r: 3.6, fill: "var(--surface)" }));
}

/** state: a result of freshness(). at adds the time. */
export function badge(state, at) {
  return h("span", { class: `badge ${state}` }, FRESHNESS[state] ?? FRESHNESS.unknown, at && state !== "sample" ? `, ${formatIST(at, "short")}` : null);
}
export const recordBadge = (r, options = {}) => badge(freshness(r.at, { quality: r.quality, ...options }), r.at);
/** Signed value with an arrow, so colour is never the only cue. */
export function change(value, text) {
  const dir = value > 0 ? "up" : value < 0 ? "down" : "";
  return h("span", { class: `num ${dir}` }, dir ? h("span", { "aria-hidden": "true" }, dir === "up" ? "▲ " : "▼ ") : null, text);
}

let toastTimer;
export function toast(message) {
  let el = document.getElementById("bloom-toast");
  if (!el) document.body.append((el = h("div", { id: "bloom-toast", class: "toast", role: "status" })));
  el.hidden = false; el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}
export const notice = (message, kind = "") => h("p", { class: `notice ${kind}`, role: kind === "error" ? "alert" : null }, message);

/**
 * columns: [{ key, label, right?, sort?(row), cell?(row) -> text or node }]
 * The first column is the row header. Long lists render in steps.
 */
export function table({ columns, rows, caption, empty = "Nothing here yet.", step = 200 }) {
  if (!rows.length) return h("div", { class: "empty" }, empty);
  let list = rows, shown = step, sorted = null;
  const body = h("tbody"), more = h("button", { class: "plain", onclick: () => { shown += step; draw(); } });
  const draw = () => {
    clear(body, list.slice(0, shown).map((r) => h("tr", {}, columns.map((c, i) =>
      h(i ? "td" : "th", { scope: i ? null : "row", class: c.right ? "right" : null }, c.cell ? c.cell(r) : r[c.key] ?? "–")))));
    more.hidden = shown >= list.length;
    more.textContent = `Show more (${formatNumber(list.length - shown)} left)`;
  };
  const heads = columns.map((c) => {
    const th = h("th", { scope: "col", class: c.right ? "right" : null });
    if (!c.sort) { th.append(c.label); return th; }
    const arrow = h("span", { "aria-hidden": "true" }, "↕");
    th.append(h("button", { type: "button", onclick: () => {
      const dir = sorted?.c === c && sorted.dir === -1 ? 1 : sorted?.c === c ? -1 : c.right ? -1 : 1;
      sorted = { c, dir };
      const missing = (v) => v === null || v === undefined || Number.isNaN(v);
      list = [...rows].sort((a, b) => {
        const x = c.sort(a), y = c.sort(b);
        if (missing(x) || missing(y)) return missing(x) - missing(y);
        return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir;
      });
      for (const t of heads) { t.removeAttribute("aria-sort"); const s = t.querySelector("span[aria-hidden]"); if (s) s.textContent = "↕"; }
      th.setAttribute("aria-sort", dir === 1 ? "ascending" : "descending");
      arrow.textContent = dir === 1 ? "↑" : "↓";
      draw();
    } }, c.label, arrow));
    return th;
  });
  draw();
  return h("div", {}, h("div", { class: "table-box", tabindex: "0", role: "region", "aria-label": caption },
    h("table", {}, h("caption", { class: "sr" }, caption), h("thead", {}, h("tr", {}, heads)), body)), more);
}

const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
function ticks(min, max, count) {
  const raw = (max - min) / count, mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
  const size = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  const out = [];
  for (let k = Math.ceil(min / size - 1e-9); k * size <= max + size * 1e-9; k++) out.push(k * size);
  return { values: out, decimals: Math.max(0, -Math.floor(Math.log10(size) + 1e-9) + (Math.abs(size / 10 ** Math.floor(Math.log10(size)) - 2.5) < 1e-6 ? 1 : 0)) };
}
/**
 * One to four lines on one axis.
 * x: times (ms) or labels. series: [{ name, values }] where null leaves a gap.
 * format(value) and formatX(x) shape the tooltip and the table.
 */
export function lineChart({ x, series, label, format = (v) => formatNumber(v, 2), formatX = (v) => (typeof v === "number" ? formatIST(v, "short") : v), formatTick = formatX, height = 260, area = series.length === 1 }) {
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  if (x.length < 2 || !all.length) return h("div", { class: "empty" }, "Not enough data to draw a line yet.");
  if (series.length > 4) throw new Error("Use four lines or fewer");
  const root = h("figure", { class: "chart" }), tip = h("div", { class: "tip", hidden: true });
  const svg = h("svg", { role: "img", tabindex: "0", "aria-label": `${label}. Use the left and right arrow keys to read values.` });
  const live = h("p", { class: "sr", "aria-live": "polite" });
  let lo = Math.min(...all.slice(0, 1)), hi = lo;
  for (const v of all) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const room = (hi - lo || Math.abs(hi) * 0.02 || 1) * 0.08;
  lo -= room; hi += room;
  let W = 0, xs, ys, cross, dots, at = -1;
  const draw = () => {
    W = Math.max(240, Math.round(root.clientWidth || 640));
    const H = W < 480 ? Math.round(height * 0.85) : height, t = ticks(lo, hi, 4);
    const names = t.values.map((v) => formatNumber(v, t.decimals));
    const right = Math.max(...names.map((n) => n.length)) * 7 + 12, B = H - 24;
    xs = (i) => (i / (x.length - 1)) * (W - right - 6) + 3;
    ys = (v) => B - ((v - lo) / (hi - lo)) * (B - 10);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const parts = t.values.flatMap((v, i) => [h("line", { class: "grid", x1: 0, x2: W - right, y1: ys(v), y2: ys(v) }), h("text", { x: W, y: ys(v) + 4, "text-anchor": "end" }, names[i])]);
    const n = Math.min(x.length, W < 480 ? 3 : 5);
    for (let k = 0; k < n; k++) {
      const i = Math.round((k / (n - 1)) * (x.length - 1));
      parts.push(h("text", { x: k === n - 1 ? W - right : xs(i), y: H - 4, "text-anchor": k === 0 ? "start" : k === n - 1 ? "end" : "middle" }, formatTick(x[i])));
    }
    series.forEach((s, si) => {
      // Keep the extremes of each pixel column: fast on phones, no lost spikes.
      let d = "", pen = false, first = null, last = null;
      const put = (i) => { d += `${pen ? "L" : "M"}${xs(i).toFixed(1)} ${ys(s.values[i]).toFixed(1)}`; pen = true; first ??= i; last = i; };
      const size = Math.max(1, Math.floor(x.length / W));
      for (let i = 0; i < x.length; i += size) {
        const idx = [];
        for (let j = i; j < Math.min(i + size, x.length); j++) Number.isFinite(s.values[j]) ? idx.push(j) : size === 1 && (pen = false);
        if (!idx.length) { pen = false; continue; }
        if (idx.length < 4) idx.forEach(put);
        else {
          let a = idx[0], b = idx[0];
          for (const j of idx) { if (s.values[j] < s.values[a]) a = j; if (s.values[j] > s.values[b]) b = j; }
          [...new Set([idx[0], a, b, idx.at(-1)])].sort((p, q) => p - q).forEach(put);
        }
      }
      if (area && si === 0 && first !== null && !s.values.slice(first, last + 1).some((v) => !Number.isFinite(v)))
        parts.push(h("path", { d: `${d}L${xs(last)} ${B}L${xs(first)} ${B}Z`, fill: COLORS[0], opacity: ".1" }));
      parts.push(h("path", { class: "line", d, stroke: COLORS[si] }));
    });
    cross = h("line", { class: "cross", y1: 4, y2: B, visibility: "hidden" });
    dots = series.map((_, i) => h("circle", { r: 4.5, fill: COLORS[i], stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" }));
    clear(svg, parts, cross, dots);
    if (at >= 0) show(at);
  };
  const show = (i) => {
    at = Math.max(0, Math.min(x.length - 1, i));
    const px = xs(at);
    cross.setAttribute("x1", px); cross.setAttribute("x2", px); cross.setAttribute("visibility", "visible");
    series.forEach((s, k) => {
      const ok = Number.isFinite(s.values[at]);
      dots[k].setAttribute("visibility", ok ? "visible" : "hidden");
      if (ok) { dots[k].setAttribute("cx", px); dots[k].setAttribute("cy", ys(s.values[at])); }
    });
    clear(tip, h("div", { class: "muted" }, formatX(x[at])), series.map((s) => h("div", {}, h("b", {}, Number.isFinite(s.values[at]) ? format(s.values[at]) : "–"), series.length > 1 ? " " + s.name : null)));
    tip.hidden = false;
    const scale = svg.clientWidth / W || 1, w = tip.offsetWidth;
    tip.style.transform = `translate(${Math.max(0, Math.min(px * scale + 12 + w > svg.clientWidth ? px * scale - w - 12 : px * scale + 12, svg.clientWidth - w))}px, 4px)`;
  };
  const hide = () => { at = -1; tip.hidden = true; [cross, ...dots].forEach((e) => e?.setAttribute("visibility", "hidden")); };
  const point = (e) => { const r = svg.getBoundingClientRect(); show(Math.round(((((e.clientX - r.left) / r.width) * W - 3) / (xs(x.length - 1) - 3)) * (x.length - 1))); };
  svg.addEventListener("pointermove", point);
  svg.addEventListener("pointerdown", point);
  svg.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hide(); });
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (e) => {
    const to = { ArrowLeft: at < 0 ? x.length - 1 : at - 1, ArrowRight: at + 1, Home: 0, End: x.length - 1 }[e.key];
    if (e.key === "Escape") return hide();
    if (to === undefined) return;
    e.preventDefault(); show(to);
    live.textContent = tip.textContent;
  });
  const legend = series.length > 1 ? h("div", { class: "legend" }, series.map((s, i) => h("span", {}, h("i", { style: { background: COLORS[i] } }), s.name))) : null;
  const details = h("details", {}, h("summary", {}, "Show as a table"));
  details.addEventListener("toggle", () => {
    if (details.open && details.children.length === 1) details.append(table({ caption: label, rows: x.map((v, i) => ({ v, i })).reverse(), columns: [{ label: "Time", cell: (r) => formatX(r.v) }, ...series.map((s) => ({ label: s.name, right: true, cell: (r) => (Number.isFinite(s.values[r.i]) ? format(s.values[r.i]) : "–") }))] }));
  });
  root.append(...[legend, h("div", { style: { position: "relative" } }, svg, tip), live, details].filter(Boolean));
  new ResizeObserver(() => { if (Math.abs((root.clientWidth || W) - W) > 1 || !svg.firstChild) draw(); }).observe(root);
  return root;
}
/** Small trend line with no axis. Decorative: put the numbers beside it. */
export function sparkline(values, { width = 88, height = 30 } = {}) {
  const v = values.filter(Number.isFinite);
  const svg = h("svg", { viewBox: `0 0 ${width} ${height}`, width, height, "aria-hidden": "true" });
  if (v.length < 2) return svg;
  const size = Math.max(1, Math.floor(v.length / width)), p = v.filter((_, i) => i % size === 0 || i === v.length - 1);
  const lo = Math.min(...p), span = Math.max(...p) - lo || 1;
  svg.append(h("path", { d: p.map((y, i) => `${i ? "L" : "M"}${((i / (p.length - 1)) * (width - 2) + 1).toFixed(1)} ${(height - 2 - ((y - lo) / span) * (height - 4)).toFixed(1)}`).join(""), fill: "none", stroke: "var(--series-1)", "stroke-width": 1.5, "stroke-linejoin": "round" }));
  return svg;
}
/** Horizontal bars for values of zero or more. rows: [{ label, value }] */
export function barList({ rows, label, format = (v) => formatNumber(v) }) {
  const top = rows.reduce((m, r) => Math.max(m, r.value || 0), 0) || 1;
  return h("div", { class: "bars", role: "list", "aria-label": label }, rows.map((r) => h("div", { role: "listitem" }, h("span", {}, r.label), h("span", { class: "track" }, h("span", { class: "fill", style: { display: "block", width: `${(Math.max(0, r.value || 0) / top) * 100}%` } })), h("span", { class: "right" }, format(r.value)))));
}

export function download(name, data, type = "application/json") {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
/** Spreadsheet-safe CSV: text that looks like a formula is quoted with an apostrophe. */
export function toCSV(columns, rows) {
  const cell = (v) => {
    if (v === null || v === undefined) return "";
    const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return "\ufeff" + [columns.map((c) => cell(c.label ?? c)), ...rows.map((r) => columns.map((c) => cell(c.value ? c.value(r) : r[c.key ?? c])))].map((l) => l.join(",")).join("\r\n");
}
/** CSV text to objects keyed by the header row. */
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const src = String(text).replace(/^\ufeff/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) { if (c !== '"') cell += c; else if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === ",") { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoted) throw new BloomError("INVALID_INPUT", "The file has an unfinished quoted value");
  if (cell.trim() || row.length) { row.push(cell.trim()); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some(Boolean));
  if (!head) return [];
  return rest.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ""])));
}
export async function readFile(file, limit = 8 * 1024 * 1024) {
  if (file.size > limit) throw new BloomError("TOO_LARGE", `Choose a file smaller than ${Math.round(limit / 1048576)} MB`);
  const text = await file.text();
  if (/\.csv$/i.test(file.name)) return parseCSV(text);
  try { return JSON.parse(text.replace(/^\ufeff/, "")); } catch { throw new BloomError("INVALID_INPUT", "This file is not valid JSON or CSV"); }
}
export const errorText = (e) => (e instanceof BloomError ? e.message : toBloomError(e).message);

/**
 * Receive input from the dashboard. callback({ input, context }) may run many times.
 * Returns true inside the dashboard frame, false when the page is open on its own.
 */
export function connectFrame(callback) {
  if (window.parent === window) return false;
  document.documentElement.classList.add("framed");
  addEventListener("message", (e) => {
    if (e.source !== window.parent || e.data?.type !== "bloom:input") return;
    const { input = {}, context = {} } = e.data;
    if (context.theme) setTheme(context.theme, false);
    callback({ input, context });
  });
  const tell = (message) => window.parent.postMessage(message, "*");
  new ResizeObserver(() => tell({ type: "bloom:height", height: Math.ceil(document.body.getBoundingClientRect().height) })).observe(document.body);
  tell({ type: "bloom:ready" });
  return true;
}
/** Gives a result to the dashboard, which passes it to the functions that read this one. Does nothing when opened alone. */
export function shareResult(name, records) {
  if (window.parent !== window) window.parent.postMessage({ type: "bloom:output", name, records }, "*");
}
let asked = 0;
/** Asks the dashboard to save records in this function. Resolves to { received, changed, companies }. */
export function saveThroughDashboard(records) {
  const ask = ++asked;
  return new Promise((done, fail) => {
    const hear = (e) => {
      if (e.source !== window.parent || e.data?.type !== "bloom:saved" || e.data.ask !== ask) return;
      removeEventListener("message", hear);
      if (e.data.error) fail(new BloomError(e.data.error.code, e.data.error.message)); else done(e.data.result);
    };
    addEventListener("message", hear);
    window.parent.postMessage({ type: "bloom:save", ask, records }, "*");
  });
}
/** Header for a function opened on its own. Returns the main element to fill. */
export function mountPage({ title, description, sample = true, segment = null }) {
  setTheme(storage.get("theme"), false);
  const main = h("main", { class: "page" }, h("div", { class: "stack", style: { gap: "6px" } }, h("h1", {}, title), h("p", { class: "muted" }, description)));
  const state = h("span", { class: "small muted" });
  const names = { open: "Market open", "pre-open": "Pre-open", "closing-auction": "Closing auction", "post-close": "Post-close session", closed: "Market closed", unannounced: "Special session today", unknown: "" };
  const tick = () => { state.textContent = names[marketStatus(Date.now(), segment).phase]; };
  if (segment) { tick(); setInterval(tick, 30000); }
  const sampleBadge = h("span", { hidden: !sample }, badge("sample"));
  document.body.prepend(h("header", { class: "page-bar" }, h("span", { class: "brand" }, mark(), "Bloom"), sampleBadge, state,
    h("button", { class: "plain push", type: "button", onclick: () => setTheme(isDark() ? "light" : "dark") }, "Light or dark")), main);
  return Object.assign(main, { setSample: (on) => { sampleBadge.hidden = !on; } });
}
