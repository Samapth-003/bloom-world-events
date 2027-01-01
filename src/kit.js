/* Bloom interface kit: forms, tables, charts, file loading and offline support. No dependencies.
 All outside text reaches the page through textContent, never as markup. */
import * as C from "./lib.js";
import { BloomError } from "../shared/bloom-core.js";
import { h as el, mountPage, connectFrame, storage, shareResult, download as save } from "../shared/bloom-ui.js";
const svg = el;
function add(node, kids) { node.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)); return node; }
/* ---- saved settings: private to this browser ---- */
let space = "";
const store = { get: (k, fallback) => storage.get(space + k, fallback), set: (k, v) => storage.set(space + k, v), remove: (k) => storage.remove(space + k) };
const download = (name, content, type = "text/csv") => save(name, (type === "text/csv" ? "\ufeff" : "") + content, type + ";charset=utf-8");
/* ---- pieces ---- */
const tiles = (list) => el("dl", { class: "tiles" }, list.filter(Boolean).map((t) => el("div", { class: "tile" }, el("dt", null, t.label), el("dd", null, el("div", { class: "v " + (t.tone || "") }, t.value), t.note && el("div", { class: "n" }, t.note)))));
const tone = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
const errorBox = (e) => el("div", { class: "notice error", role: "alert" }, el("b", null, "This can't be calculated yet. "), typeof e === "string" ? e : e instanceof BloomError ? e.message : (console.error(e), "Something unexpected went wrong with these values."));
const message = (...kids) => el("div", { class: "notice" }, kids);

/* columns: {key,label,format,left,tone,csv}. Sorts, pages and downloads. */
function table(columns, records, opt = {}) {
  const size = opt.size || 60, left = (c) => c.left || (c.left === undefined && typeof records.find((r) => r[c.key] != null)?.[c.key] === "string");
  let sort = opt.sort || null, page = 0;
  const box = el("div", { class: "ktable" }), body = el("tbody"), head = el("tr");
  const tools = el("div", { class: "tabletools" });
  function ordered() {
    if (!sort) return records;
    const s = sort.dir;
    return [...records].sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      if (x == null || y == null) return (x == null) - (y == null);
      return s * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)));
    });
  }
  function draw() {
    head.replaceChildren(...columns.map((c) => el("th", { class: left(c) ? null : "right", scope: "col", "aria-sort": sort?.key === c.key ? (sort.dir > 0 ? "ascending" : "descending") : null },
      opt.fixed ? c.label : el("button", { type: "button", onclick: () => { sort = { key: c.key, dir: sort?.key === c.key ? -sort.dir : left(c) ? 1 : -1 }; page = 0; draw(); } }, c.label))));
    const all = ordered(), pages = Math.max(1, Math.ceil(all.length / size));
    page = Math.min(page, pages - 1);
    const rowOf = (r, sum) => el("tr", { class: (sum ? "sum " : "") + (opt.onpick && !sum ? "pick" : ""), onclick: opt.onpick && !sum ? () => opt.onpick(r) : null },
      columns.map((c, i) => { const v = r[c.key], t = c.tone ? (c.tone === true ? tone(v) : c.tone(v, r)) : ""; return el("td", { class: [left(c) ? "" : "right", i === 0 ? "first" : "", t].join(" "), "data-l": c.label }, c.format && v !== undefined ? c.format(v, r) : v ?? "–"); }));
    body.replaceChildren(...all.slice(page * size, page * size + size).map((r) => rowOf(r)), ...(opt.total ? [rowOf(opt.total, true)] : []));
    tools.replaceChildren(el("span", null, `${C.group(all.length)} ${all.length === 1 ? "row" : "rows"}`), el("span", { class: "row" },
      pages > 1 && el("button", { class: "small", type: "button", disabled: page === 0, onclick: () => { page--; draw(); } }, "Previous"), pages > 1 && `${page + 1} of ${pages}`,
      pages > 1 && el("button", { class: "small", type: "button", disabled: page === pages - 1, onclick: () => { page++; draw(); } }, "Next"),
      opt.csv && el("button", { class: "small", type: "button", onclick: () => download(opt.csv, C.toCSV(ordered().map((r) => Object.fromEntries(columns.map((c) => [c.label, c.csv ? c.csv(r[c.key], r) : r[c.key]]))))) }, "Download CSV")));
  }
  if (!records.length) return el("p", { class: "muted" }, opt.empty || "Nothing to show.");
  draw();
  return add(box, [el("div", { class: "table-box", tabindex: "0", role: "region", "aria-label": opt.caption || "Table" }, el("table", { class: opt.stack === false ? null : "stacked" }, opt.caption && el("caption", { class: "sr" }, opt.caption), el("thead", null, head), body)), !opt.plain && tools]);
}

/* fields: {key,label,type,min,max,options,hint,wide,show}. Invalid entries stay visible and are not applied. */
let fid = 0;
function form(fields, values, onchange) {
  const box = el("div", { class: "fields" }), redraw = [], later = el("div", { class: "fields" });
  for (const f of fields) {
    const id = `f-${f.key}-${++fid}`;
    let input; const err = el("span", { class: "err", role: "alert", hidden: true });
    const set = (v, why) => {
      input.setAttribute("aria-invalid", why ? "true" : "false");
      err.hidden = !why; err.textContent = why || "";
      if (!why) { values[f.key] = v; redraw.forEach((r) => r()); onchange(values, f.key); }
    };
    if (f.type === "select") {
      input = el("select", { id, onchange: () => { const o = opts()[input.selectedIndex]; set(Array.isArray(o) ? o[0] : o); } });
      const opts = () => (typeof f.options === "function" ? f.options(values) : f.options);
      const fill = () => { const o = opts(); input.replaceChildren(...o.map((x) => el("option", null, Array.isArray(x) ? x[1] : x))); const i = o.findIndex((x) => (Array.isArray(x) ? x[0] : x) === values[f.key]); input.selectedIndex = Math.max(0, i); if (i < 0 && o.length) values[f.key] = Array.isArray(o[0]) ? o[0][0] : o[0]; };
      fill(); if (typeof f.options === "function") redraw.push(fill);
    } else if (f.type === "check") {
      input = el("input", { type: "checkbox", id, onchange: () => set(input.checked) }); input.checked = !!values[f.key];
    } else if (f.type === "date") {
      input = el("input", { type: "date", id, value: values[f.key] || "", onchange: () => (!input.value && f.optional ? set(null) : C.isDate(input.value) ? set(input.value) : set(null, "Choose a date")) });
    } else if (f.type === "text" || f.type === "area") {
      input = el(f.type === "area" ? "textarea" : "input", { id, value: values[f.key] ?? "", placeholder: f.placeholder, autocomplete: "off", spellcheck: "false", oninput: () => set(input.value) });
    } else {
      const show = (v) => (v === null || v === undefined ? "" : Math.abs(v) >= 1000 ? C.group(v, (String(v).split(".")[1] || "").length).replace("−", "-") : String(v));
      input = el("input", { id, inputmode: f.min < 0 || f.min === undefined ? "text" : "decimal", autocomplete: "off", value: show(values[f.key]), placeholder: f.placeholder,
        oninput: () => {
          if (!input.value.trim() && f.optional) return set(null);
          const v = C.parseNumber(input.value.replace("−", "-"));
          if (v === null) return set(null, "Enter a number");
          if (f.integer && !Number.isInteger(v)) return set(null, "Use a whole number");
          if (f.min !== undefined && v < f.min) return set(null, `Use ${C.group(f.min, (String(f.min).split(".")[1] || "").length)} or more`);
          if (f.above !== undefined && v <= f.above) return set(null, `Use more than ${f.above}`);
          if (f.max !== undefined && v > f.max) return set(null, `Use ${C.group(f.max)} or less`);
          set(v);
        }, onblur: () => { if (input.getAttribute("aria-invalid") !== "true") input.value = show(values[f.key]); } });
    }
    const wrap = el("div", { class: "field" + (f.wide || f.type === "area" ? " wide" : "") + (f.type === "check" ? " check" : "") });
    add(wrap, f.type === "check" ? [input, el("label", { for: id }, f.label)] : [el("label", { for: id }, f.label), input, f.hint && el("small", null, f.hint), err]);
    if (f.show) { const vis = () => { wrap.hidden = !f.show(values); wrap.style.display = wrap.hidden ? "none" : ""; }; vis(); redraw.push(vis); }
    (f.more ? later : box).append(wrap);
  }
  // Less used settings fold away on phones and stay open on wide screens.
  if (later.children.length) { const d = el("details", { class: "more wide" }, el("summary", {}, "More settings"), later); d.open = matchMedia("(min-width: 900px)").matches; box.append(d); }
  return box;
}
function chips(options, current, onpick) {
  const box = el("div", { class: "chips", role: "group" });
  options.forEach(([v, label]) => box.append(el("button", { type: "button", "aria-pressed": String(v === current), onclick: (e) => { box.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false")); e.currentTarget.setAttribute("aria-pressed", "true"); onpick(v); } }, label)));
  return box;
}

/* ---- charts ---- */
const color = (i) => `var(--series-${i})`;
function ticks(lo, hi, n = 5) {
  if (!(hi > lo)) { const d = Math.abs(lo) * 0.05 || 1; lo -= d; hi += d; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p, step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  const a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9), out = [];
  for (let i = a; i <= b; i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}
function axisText(n) {
  const a = Math.abs(n), s = n < 0 ? "−" : "", t = (v) => String(Number(v.toFixed(2)));
  return a >= 1e7 ? s + C.group(a / 1e7, a / 1e7 % 1 ? 1 : 0) + " cr" : a >= 1e5 ? s + t(a / 1e5) + " L" : a >= 1000 ? s + C.group(a) : s + t(a);
}
/* Shared frame: title, legend, resize, tooltip, keyboard. paint(width) returns {node, count, xs, tip} */
function frame(o, paint) {
  const plot = el("div", { style: "position:relative" }), tip = el("div", { class: "ktip", hidden: true });
  const fig = el("figure", { class: "chart" }, el("figcaption", null, o.title), o.sub && el("div", { class: "sub" }, o.sub), o.legend?.length > 1 && el("div", { class: "legend" }, o.legend.map((l) => el("span", null, el("i", { class: l.box ? "box" : "", style: `background:${l.color}` }), l.name))), plot);
  let last = 0, at = -1, view = null;
  function show(i) {
    if (!view || i < 0 || i >= view.count) { tip.hidden = true; view?.cursor?.setAttribute("visibility", "hidden"); at = -1; return; }
    at = i; tip.hidden = false; tip.textContent = view.tip(i);
    if (view.cursor) { view.cursor.setAttribute("visibility", "visible"); view.cursor.setAttribute("transform", `translate(${view.xs[i]},0)`); }
    const w = tip.offsetWidth, x = view.xs[i];
    tip.style.left = Math.max(0, Math.min(last - w, x + (x + w + 14 > last ? -w - 12 : 12))) + "px"; tip.style.top = (view.ys ? Math.max(0, view.ys[i] - 10) : 4) + "px";
  }
  const draw = () => {
    const w = Math.floor(plot.clientWidth);
    if (!w || w === last) return;
    last = w; view = paint(w);
    view.node.setAttribute("role", "img"); view.node.setAttribute("tabindex", "0"); view.node.setAttribute("aria-label", o.title + ". " + (o.sub || "") + " Use the arrow keys to read values.");
    const near = (e) => { const b = view.node.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best = 0, d = Infinity; const along = view.vertical ? view.ys : view.xs, p = view.vertical ? y : x; along.forEach((v, i) => { const q = Math.abs(v - p); if (q < d) { d = q; best = i; } }); show(best); };
    view.node.addEventListener("pointermove", near); view.node.addEventListener("pointerdown", near);
    view.node.addEventListener("pointerleave", () => show(-1)); view.node.addEventListener("blur", () => show(-1));
    view.node.addEventListener("keydown", (e) => { const back = e.key === "ArrowLeft" || e.key === "ArrowUp", fwd = e.key === "ArrowRight" || e.key === "ArrowDown"; if (back || fwd) { e.preventDefault(); show(Math.max(0, Math.min(view.count - 1, at < 0 ? (fwd ? 0 : view.count - 1) : at + (fwd ? 1 : -1)))); } });
    plot.replaceChildren(view.node, tip); tip.hidden = true; at = -1;
  };
  new ResizeObserver(draw).observe(plot);
  return fig;
}
/* A price or value chart. series: [{name, values, color?, area?, dash?}], candles?: bars, marks?: [{value,name}], x labels: array */
function line(o) {
  const n = o.x.length, series = (o.series || []).map((s, i) => ({ color: color(i + 1), ...s })), fmt = o.format || ((v) => C.group(v, 2));
  if (n < 2) return el("p", { class: "muted" }, `${o.title}: at least two readings are needed for a chart.`);
  const legend = series.map((s) => ({ name: s.name, color: s.color }));
  if (o.candles) legend.unshift({ name: "Price: hollow = up day, filled = down day", color: "var(--muted)", box: true });
  return frame({ ...o, legend }, (W) => {
    const H = o.height || Math.round(Math.min(360, Math.max(210, W * 0.42))), vals = series.flatMap((s) => s.values).concat(o.candles ? o.candles.flatMap((b) => [b.low, b.high]) : [], (o.marks || []).map((m) => m.value), o.zero ? [0] : []).filter(Number.isFinite);
    const tk = ticks(Math.min(...vals), Math.max(...vals), H < 200 ? 3 : 5), lo = tk[0], hi = tk.at(-1), af = o.axis || axisText;
    const L = Math.max(34, ...tk.map((t) => af(t).length * 7 + 10)), R = 12, T = 8, B = 24;
    const sx = o.xs ? (i) => L + ((o.xs[i] - o.xs[0]) / (o.xs.at(-1) - o.xs[0])) * (W - L - R) : (i) => L + (o.candles ? (i + 0.5) / n : i / (n - 1)) * (W - L - R), sy = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
    const g = svg("svg", { height: H, viewBox: `0 0 ${W} ${H}` });
    for (const t of tk) add(g, [svg("line", { x1: L, x2: W - R, y1: sy(t), y2: sy(t), stroke: "var(--grid)" }), svg("text", { x: L - 6, y: sy(t) + 4, "text-anchor": "end" }, af(t))]);
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - L) / 95))));
    let used = -99;
    for (let i = 0; i < n; i += o.xs ? 1 : every) { if (i && sx(i) > W - 34) break; if (o.xs && sx(i) - used < 46) continue; used = sx(i) + (i ? 0 : 20); g.append(svg("text", { x: sx(i), y: H - 6, "text-anchor": i ? "middle" : "start" }, o.x[i])); }
    for (const m of o.marks || []) { add(g, [svg("line", { x1: L, x2: W - R, y1: sy(m.value), y2: sy(m.value), stroke: "var(--muted)", "stroke-width": 1.5, "stroke-dasharray": "6 4" }), svg("text", { x: W - R, y: sy(m.value) - 5, "text-anchor": "end", class: "strong" }, m.name)]); }
    if (o.candles) { const bw = Math.max(1, Math.min(14, ((W - L - R) / n) * 0.66)); o.candles.forEach((b, i) => { const up = b.close >= b.open, c = up ? "var(--up)" : "var(--down)", x = sx(i), y1 = sy(Math.max(b.open, b.close)), y2 = sy(Math.min(b.open, b.close)); add(g, [svg("line", { x1: x, x2: x, y1: sy(b.high), y2: sy(b.low), stroke: c }), bw >= 2 && svg("rect", { x: x - bw / 2, y: y1, width: bw, height: Math.max(1, y2 - y1), fill: up ? "var(--surface)" : c, stroke: c })]); }); }
    for (const s of series) {
      const runs = []; let run = [];
      s.values.forEach((v, i) => { if (Number.isFinite(v)) run.push([sx(i), sy(v)]); else if (run.length) { runs.push(run); run = []; } });
      if (run.length) runs.push(run);
      for (const r of runs) {
        const d = r.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
        if (s.area) g.append(svg("path", { d: d + `L${r.at(-1)[0]} ${sy(Math.max(lo, Math.min(hi, 0)))}L${r[0][0]} ${sy(Math.max(lo, Math.min(hi, 0)))}Z`, fill: s.color, opacity: 0.1 }));
        g.append(r.length === 1 ? svg("circle", { cx: r[0][0], cy: r[0][1], r: 4, fill: s.color }) : svg("path", { d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round", "stroke-dasharray": s.dash ? "5 4" : null }));
      }
    }
    const cursor = svg("line", { y1: T, y2: H - B, stroke: "var(--ink)", visibility: "hidden" }); g.append(cursor);
    return { node: g, count: n, xs: o.x.map((_, i) => sx(i)), cursor, tip: (i) => [o.tipX?.[i] ?? o.x[i], ...(o.candles ? [`Open ${fmt(o.candles[i].open)}, high ${fmt(o.candles[i].high)}`, `Low ${fmt(o.candles[i].low)}, close ${fmt(o.candles[i].close)}`] : []), ...series.filter((s) => Number.isFinite(s.values[i])).map((s) => `${s.name}: ${fmt(s.values[i])}`), ...(o.marks || []).map((m) => m.name)].join("\n") };
  });
}
/* Ranked horizontal bars: items [{name, value, note}] */
function bars(o) {
  const items = o.items.filter((x) => Number.isFinite(x.value)), fmt = o.format || ((v) => C.group(v, 1));
  if (!items.length) return el("p", { class: "muted" }, `${o.title}: nothing to chart.`);
  return frame(o, (W) => {
    const rowH = 34, H = items.length * rowH + 6, hi = Math.max(0, ...items.map((x) => x.value)), lo = Math.min(0, ...items.map((x) => x.value));
    const L = Math.min(W * 0.4, Math.max(...items.map((x) => x.name.length)) * 7.4 + 12), V = Math.max(...items.map((x) => fmt(x.value).length)) * 7.5 + 10;
    const left = L + (lo < 0 ? V : 0), sx = (v) => left + ((v - lo) / (hi - lo || 1)) * (W - left - V), g = svg("svg", { height: H, viewBox: `0 0 ${W} ${H}` });
    items.forEach((x, i) => {
      const y = i * rowH + 7, a = sx(0), b = sx(x.value), w = Math.abs(b - a), r = Math.min(4, w), h = 20, max = Math.floor((L - 10) / 7.1);
      const d = x.value >= 0 ? `M${a} ${y}H${b - r}Q${b} ${y} ${b} ${y + r}V${y + h - r}Q${b} ${y + h} ${b - r} ${y + h}H${a}Z` : `M${a} ${y}H${b + r}Q${b} ${y} ${b} ${y + r}V${y + h - r}Q${b} ${y + h} ${b + r} ${y + h}H${a}Z`;
      add(g, [svg("text", { x: L - 8, y: y + 14, "text-anchor": "end", class: "strong" }, x.name.length > max ? x.name.slice(0, Math.max(1, max - 1)) + "…" : x.name), svg("path", { d, fill: x.color || (x.value < 0 ? "var(--down)" : "var(--series-1)") }), svg("text", { x: b + (x.value >= 0 ? 6 : -6), y: y + 14, "text-anchor": x.value >= 0 ? "start" : "end" }, fmt(x.value))]);
    });
    g.append(svg("line", { x1: sx(0), x2: sx(0), y1: 0, y2: H, stroke: "var(--muted)" }));
    return { node: g, count: items.length, vertical: true, xs: items.map((x) => sx(Math.max(0, x.value))), ys: items.map((_, i) => i * rowH + 17), tip: (i) => `${items[i].name}: ${fmt(items[i].value)}${items[i].note ? "\n" + items[i].note : ""}` };
  });
}
/* Columns over an ordered axis: series [{name, values}] side by side */
function columns(o) {
  const n = o.x.length, series = o.series.map((s, i) => ({ color: color(i + 1), ...s })), fmt = o.format || ((v) => C.group(v, 1));
  if (!n) return el("p", { class: "muted" }, `${o.title}: nothing to chart.`);
  return frame({ ...o, legend: series.map((s) => ({ name: s.name, color: s.color, box: true })) }, (W) => {
    const H = o.height || 230, vals = series.flatMap((s) => s.values).filter(Number.isFinite).concat(0), tk = ticks(Math.min(...vals), Math.max(...vals), 4), lo = tk[0], hi = tk.at(-1), af = o.axis || axisText;
    const L = Math.max(34, ...tk.map((t) => af(t).length * 7 + 10)), T = 8, B = 24, R = 8, slot = (W - L - R) / n, bw = Math.max(1, Math.min(24, (slot * 0.76) / series.length - 2)), sy = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B), cx = (i) => L + slot * (i + 0.5);
    const g = svg("svg", { height: H, viewBox: `0 0 ${W} ${H}` });
    for (const t of tk) add(g, [svg("line", { x1: L, x2: W - R, y1: sy(t), y2: sy(t), stroke: "var(--grid)" }), svg("text", { x: L - 6, y: sy(t) + 4, "text-anchor": "end" }, af(t))]);
    const chars = Math.max(...o.x.map((x) => String(x).length)), every = Math.max(1, Math.ceil((chars * 7 + 12) / slot));
    o.x.forEach((x, i) => { if (i % every === 0) g.append(svg("text", { x: cx(i), y: H - 6, "text-anchor": "middle" }, x)); });
    series.forEach((s, k) => s.values.forEach((v, i) => {
      if (!Number.isFinite(v) || v === 0) return;
      const x = cx(i) + (k - series.length / 2) * (bw + 2) + 1, a = sy(0), b = sy(v), r = Math.min(4, bw / 2, Math.abs(a - b)), q = v > 0 ? 1 : -1;
      g.append(svg("path", { d: `M${x} ${a}V${b + q * r}Q${x} ${b} ${x + r} ${b}H${x + bw - r}Q${x + bw} ${b} ${x + bw} ${b + q * r}V${a}Z`, fill: typeof s.color === "function" ? s.color(v, i) : s.color }));
    }));
    for (const m of o.at || []) { const x = L + slot * (m.index + 0.5); add(g, [svg("line", { x1: x, x2: x, y1: T, y2: H - B, stroke: "var(--muted)", "stroke-width": 1.5, "stroke-dasharray": "6 4" }), svg("text", { x: x + (x > W * 0.6 ? -5 : 5), y: T + 10, "text-anchor": x > W * 0.6 ? "end" : "start", class: "strong" }, m.name)]); }
    g.append(svg("line", { x1: L, x2: W - R, y1: sy(0), y2: sy(0), stroke: "var(--muted)" }));
    const cursor = svg("line", { y1: T, y2: H - B, stroke: "var(--muted)", visibility: "hidden" }); g.append(cursor);
    return { node: g, count: n, xs: o.x.map((_, i) => cx(i)), cursor, tip: (i) => [o.tipX?.[i] ?? o.x[i], ...series.map((s) => `${s.name}: ${fmt(s.values[i])}`)].join("\n") };
  });
}

/* ---- page shell ----
   app({id,name,about,foot,data:{kinds:[{id,label,help,template,read(text,name)}],build(own)},tabs:[{id,label,render(ctx)}]})
   Each kind's id is also the name of the input the dashboard sends. */
function app(o) {
  space = o.id + ".";
  const main = mountPage({ title: o.name, description: o.about, sample: false });
  const nav = el("div", { class: "tabs", role: "tablist", "aria-label": "Sections" }), status = el("p", { class: "status", "aria-live": "polite" }), bar = el("div", { class: "databar" }), view = el("div", { role: "tabpanel", id: "view" });
  let data, own = {}, active = null, framed = null, stuck = null;
  const kinds = o.data?.kinds || [];
  const ctx = {
    get data() { return data; }, get own() { return own; }, store,
    /* state kept between visits, limited to keys the tool still uses */
    state(key, defaults) {
      const s = store.get(key, {}), v = { ...defaults };
      if (C.isObject(s)) for (const k of Object.keys(defaults)) if (k in s && (defaults[k] === null || s[k] === null || typeof s[k] === typeof defaults[k])) v[k] = s[k];
      Object.defineProperty(v, "save", { value: () => store.set(key, Object.fromEntries(Object.keys(defaults).map((k) => [k, v[k]]))) });
      return v;
    },
    /* a live region that recalculates and shows problems in place */
    live(fn) {
      const out = el("div", { class: "out" }); let wait;
      const now = () => { try { out.replaceChildren(...[fn()].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false)); } catch (e) { out.replaceChildren(errorBox(e)); } };
      now();
      return { node: out, now, run: () => { clearTimeout(wait); wait = setTimeout(now, 120); } };
    },
    refresh: () => open(active), /* refuses data the tool can't use, and leaves what was there */
    setData(id, value) {
      const next = { ...own, [id]: value }; o.data.build(next);
      // Rows added to a list the dashboard supplies are kept apart, because that list arrives again and again.
      if (sent[id] && Array.isArray(value)) { const from = new Set(sent[id]); store.set("added", { ...store.get("added", {}), [id]: value.filter((r) => !from.has(r)) }); }
      own = next; keep(); rebuild();
    },
  };
  let sent = {}; // lists the dashboard sends again each time, so they are not saved here
  const keep = () => store.set("own", Object.fromEntries(Object.entries(own).filter(([k]) => !sent[k])));
  function rebuild() {
    const strict = framed?.mode === "live"; // live dashboard: say what is missing, never fill in sample data
    try { data = o.data.build(strict ? { ...Object.fromEntries(kinds.map((k) => [k.id, []])), ...own } : own); stuck = null; }
    catch (e) { if (strict) { data = null; stuck = e; } else { own = {}; data = o.data.build(own); if (!framed) warn(e); } }
    const mine = kinds.filter((k) => own[k.id]).map((k) => k.label.toLowerCase()), sample = framed ? framed.mode !== "live" : !mine.length;
    bar.className = "databar " + (sample ? "sample" : "own");
    const labels = (ids) => kinds.filter((k) => ids.includes(k.id)).map((k) => k.label.toLowerCase()).join(", "), absent = framed ? labels((framed.missing ?? []).filter((id) => !own[id])) : "";
    status.replaceChildren(...(framed ? [el("b", {}, sample ? "Sample data" : "Dashboard data"), mine.length ? `: ${mine.join(", ")}.` : sample ? " with made-up companies and prices." : ".", absent && ` Not connected: ${absent}.`] : [el("b", {}, sample ? "Sample data" : "Your data"), mine.length ? ` in use for ${mine.join(", ")}.${mine.length < kinds.length ? " Everything else is sample data." : ""}` : " with made-up companies and prices. Load your own to use this for real."]).filter(Boolean));
    bar.replaceChildren(status, ...(!framed || !sample ? [el("button", { class: "primary", type: "button", onclick: loader }, "Load data")] : []), ...(!framed && mine.length ? [el("button", { type: "button", onclick: () => { own = {}; store.remove("own"); rebuild(); } }, "Back to sample")] : []),
      ...(framed && (Object.keys(own).some((k) => !sent[k] && own[k]) || Object.keys(store.get("added", {})).length) ? [el("button", { type: "button", onclick: (e) => { if (!e.target.dataset.sure) { e.target.dataset.sure = "1"; e.target.textContent = "Press again to remove"; return; } store.remove("own"); store.remove("added"); own = { ...sent }; rebuild(); } }, "Remove what I added")] : []));
    if (framed && o.share) { let out = {}; try { out = data ? o.share(ctx) : {}; } catch { /* shown on the page itself */ } for (const k of o.shares) shareResult(k, out[k] ?? []); }
    if (active) open(active);
  }
  function warn(e) { const box = errorBox(e); view.before(box); setTimeout(() => box.remove(), 12000); }
  function loader() {
    let kind = kinds[0];
    const d = el("dialog", { "aria-label": "Load data" }), body = el("div"), out = el("div", { "aria-live": "polite" });
    const take = (txt, name) => {
      try {
        const next = { ...own, [kind.id]: kind.read(txt, name) };
        o.data.build(next); own = next;
        const kept = keep(); d.close(); rebuild();
        if (!kept) { const m = message("The data is loaded for this visit. This browser can't keep it for next time, so load the file again when you return."); view.before(m); setTimeout(() => m.remove(), 15000); }
      } catch (e) { out.replaceChildren(errorBox(e)); }
    };
    const draw = () => {
      out.replaceChildren();
      const paste = el("textarea", { id: "paste", "aria-label": "Paste data", placeholder: "Or paste rows here, with the heading row first" });
      body.replaceChildren(el("p", {}, kind.help), el("label", { for: "file", class: "field" }, "CSV or JSON file", el("input", { type: "file", id: "file", accept: ".csv,.txt,.tsv,.json,text/csv,application/json", onchange: async (e) => { const f = e.target.files[0]; if (!f) return; if (f.size > 40e6) return out.replaceChildren(errorBox("This file is over 40 MB. Cut it down to the companies or dates you need.")); take(await f.text(), f.name); } })), paste,
        el("div", { class: "row" }, el("button", { class: "primary", type: "button", onclick: () => (paste.value.trim() ? take(paste.value, "pasted") : out.replaceChildren(errorBox("Choose a file or paste some rows first."))) }, "Use pasted rows"), el("button", { type: "button", onclick: () => download(`bloom-${kind.id}-template.csv`, kind.template()) }, "Download a template"), el("button", { class: "plain", type: "button", onclick: () => d.close() }, "Close")), out);
    };
    add(d, [el("h2", {}, "Load your data"), kinds.length > 1 && chips(kinds.map((k) => [k.id, k.label]), kind.id, (id) => { kind = kinds.find((k) => k.id === id); draw(); }), body, el("p", { class: "muted small" }, "Files are read on this device. Nothing is uploaded.")]);
    draw(); document.body.append(d); d.addEventListener("close", () => d.remove()); d.showModal();
  }
  function open(id) {
    const t = o.tabs.find((x) => x.id === id) || o.tabs[0]; active = t.id;
    for (const b of nav.children) { const on = b.id === "tab-" + t.id; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = b.offsetLeft - nav.offsetLeft - 40; }
    view.setAttribute("aria-labelledby", "tab-" + t.id);
    if (o.data && !data && !t.free) { view.replaceChildren(message("This needs data that isn't connected or loaded yet. ", stuck instanceof BloomError ? stuck.message + "." : "")); return; }
    try { view.replaceChildren(...[t.render(ctx)].flat(Infinity).filter(Boolean)); } catch (e) { view.replaceChildren(errorBox(e)); }
  }
  o.tabs.forEach((t) => nav.append(el("button", { type: "button", role: "tab", id: "tab-" + t.id, "aria-controls": "view", onclick: () => { try { history.replaceState(null, "", "#" + t.id); } catch { /* inside a sandbox */ } open(t.id); } }, t.label)));
  nav.addEventListener("keydown", (e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!d) return; const all = [...nav.children], i = all.findIndex((b) => b.getAttribute("aria-selected") === "true"), next = all[(i + d + all.length) % all.length]; next.focus(); next.click(); });
  window.addEventListener("hashchange", () => open(location.hash.slice(1)));
  main.append(nav, ...(o.data ? [bar] : []), view, el("footer", { class: "foot" }, (o.foot || []).map((p) => el("p", {}, p)), el("p", {}, "For study and record keeping. This is not investment or tax advice, and it places no orders.")));
  const inFrame = connectFrame(({ input, context }) => {
    framed = context || {}; const kept = store.get("own", {}), added = store.get("added", {});
    sent = Object.fromEntries(kinds.filter((k) => Array.isArray(input[k.id]) && input[k.id].length).map((k) => [k.id, input[k.id]]));
    own = { ...(C.isObject(kept) ? kept : {}), ...sent };
    for (const [k, list] of Object.entries(C.isObject(added) ? added : {})) if (Array.isArray(list)) own[k] = [...(own[k] ?? []), ...list];
    if (framed.instrument) ctx.instrument = framed.instrument;
    if (o.data) rebuild();
  });
  if (o.data) { if (!inFrame) { own = store.get("own", {}); if (!C.isObject(own)) own = {}; } rebuild(); }
  open(location.hash.slice(1));
  if (!inFrame && "serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("./sw.js").catch(() => {});
  return ctx;
}
/* reads CSV or JSON text into plain rows */
function readRows(txt, key) {
  const s = txt.trim();
  if (!/^[[{]/.test(s)) return C.parseCSV(txt);
  let v; try { v = JSON.parse(s); } catch { throw new BloomError("INVALID_INPUT", "This JSON file is damaged or incomplete"); }
  if (!Array.isArray(v)) v = v[key] || v.records || v.data;
  return C.rows(v, "The file");
}
/* The usual price file: contract JSON, an NSE or broker CSV, or a single company history named after the company */
const priceKind = { id: "quotes", label: "Prices", help: "Daily prices with Date and Close columns, and ideally Symbol, Open, High, Low and Volume. NSE bhavcopy files, NSE history downloads and most broker exports work as they are. For one company without a Symbol column, name the file after it, such as INFY.csv.",
  template: () => C.toCSV([{ Symbol: "NSE:INFY", Date: "2026-12-31", Open: "", High: "", Low: "", Close: "", Volume: "" }]),
  read(txt, name) { const r = readRows(txt, "quotes"); const shares = r.filter((x) => !(x.SctySrs ?? x.SERIES ?? x.Series) || /^(EQ|BE|BZ|SM|ST)$/i.test(String(x.SctySrs ?? x.SERIES ?? x.Series).trim())); return r[0]?.instrument && r[0]?.at ? r : C.quotesFrom(shares, /^pasted$/.test(name) ? null : name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9&-].*$/, "")); } };
const shortName = (key) => String(key).replace(/^SAMPLE:([A-Z])([A-Z]*)$/, (_, a, b) => a + b.toLowerCase()).replace(/^(NSE|BSE|MCX|FX):/, "");
export { el, svg, store, download, tiles, tone, table, form, chips, line, bars, columns, message, errorBox, app, readRows, priceKind, shortName, color, C };
