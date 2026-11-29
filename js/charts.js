// charts.js — small SVG charts. Thin marks, hairline solid grids, one accent per
// chart, values in text tokens, a tap/hover tooltip on every mark, and a table
// view behind every chart (tooltips enhance, never gate).
import { el, svg, clear, parseDate, fmtShort } from "./util.js";

// ── shared tooltip ────────────────────────────────────────────────
let tip;
function tooltip() {
  if (!tip) {
    tip = el("div", { class: "chart-tip", role: "status", "aria-live": "polite" });
    document.body.appendChild(tip);
    const hide = () => tip.classList.remove("show");
    window.addEventListener("scroll", hide, { passive: true });
    document.addEventListener("pointerdown", (e) => { if (!e.target.closest?.("[data-tip]")) hide(); });
  }
  return tip;
}
function showTip(evt, rows) {
  const t = tooltip();
  clear(t);
  for (const r of rows) {
    t.appendChild(el("div", { class: "tip-row" },
      r.key ? el("span", { class: `tip-key ${r.key}` }) : null,
      el("strong", {}, r.value), r.label ? el("span", { class: "tip-label" }, r.label) : null));
  }
  t.classList.add("show");
  const x = evt.clientX ?? 0, y = evt.clientY ?? 0;
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2))}px`;
  t.style.top = `${Math.max(8, y - h - 14)}px`;
}

/** The same tap/hover tooltip on any node (rows: () => [{value, label}]). */
export function attachTip(node, rows) {
  node.setAttribute("data-tip", "1");
  const show = (e) => showTip(e.type === "focus" ? rectEvt(node) : e, rows());
  node.addEventListener("pointerdown", show);
  node.addEventListener("focus", show);
}

const W = (host) => Math.max(260, Math.min(640, host.clientWidth || 320));

function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
function niceRange(lo, hi) {
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = hi - lo, step = niceMax(span / 3);
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step, step];
}

/** Path for a column with a 4px rounded data end and a square baseline. */
function colPath(x, y, w, h, r = 4) {
  if (h <= 0) return "";
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
function barPath(x, y, w, h, r = 4) { // horizontal: rounded right end
  if (w <= 0) return "";
  r = Math.min(r, h / 2, w);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

/** Card wrapper with title, optional subtitle, and a Table toggle. */
export function chartCard(title, sub, chartNode, table) {
  const body = el("div", { class: "chart-body" }, chartNode);
  const card = el("section", { class: "card chart-card" },
    el("div", { class: "chart-head" },
      el("div", {}, el("h3", { class: "chart-title" }, title), sub ? el("p", { class: "chart-sub" }, sub) : null),
      table ? el("button", { class: "link-btn", "aria-pressed": "false", onclick: (e) => {
        const on = e.currentTarget.getAttribute("aria-pressed") !== "true";
        e.currentTarget.setAttribute("aria-pressed", String(on));
        e.currentTarget.textContent = on ? "Chart" : "Table";
        clear(body).appendChild(on ? tableNode(table) : chartNode);
      } }, "Table") : null),
    body);
  return card;
}
function tableNode({ cols, rows }) {
  return el("div", { class: "table-wrap" }, el("table", { class: "data-table" },
    el("thead", {}, el("tr", {}, cols.map((c) => el("th", {}, c)))),
    el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c) => el("td", {}, c ?? "—")))))));
}

// ── column chart ─────────────────────────────────────────────────
export function columnChart({ data, fmt = (v) => String(v), height = 150, target = null, targetLabel = "", partialLast = false, xLabel = (d) => d.label, max = null }) {
  const host = el("div", { class: "chart" });
  requestAnimationFrame(() => draw());
  function draw() {
    const width = W(host), m = { l: 34, r: 8, t: 16, b: 20 };
    const iw = width - m.l - m.r, ih = height - m.t - m.b;
    const vmax = max || niceMax(Math.max(...data.map((d) => d.value || 0), target || 0, 0.0001));
    const y = (v) => m.t + ih - (Math.min(v, vmax) / vmax) * ih;
    const band = iw / data.length, bw = Math.min(24, band * 0.62);
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": "Column chart" });
    for (const v of [0, vmax / 2, vmax]) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: y(v), y2: y(v), class: "grid" }));
      root.appendChild(svg("text", { x: m.l - 6, y: y(v) + 3.5, class: "tick", "text-anchor": "end" }, fmt(v, true)));
    }
    const every = Math.ceil(data.length / 6);
    data.forEach((d, i) => {
      const x = m.l + band * i + (band - bw) / 2, v = d.value || 0, h = Math.max(0, y(0) - y(v));
      const last = i === data.length - 1;
      const cls = `bar ${last && partialLast ? "bar-partial" : ""} ${d.dim ? "bar-dim" : ""} ${d.cls || ""}`;
      if (h > 0) root.appendChild(svg("path", { d: colPath(x, y(v), bw, h), class: cls }));
      const hit = svg("rect", { x: m.l + band * i, y: m.t, width: band, height: ih, class: "hit", "data-tip": "1", tabindex: "0",
        "aria-label": `${xLabel(d)}: ${fmt(v)}` });
      const show = (e) => showTip(e.type === "focus" ? rectEvt(hit) : e, [{ value: fmt(v), label: d.tip || xLabel(d) }]);
      hit.addEventListener("pointerdown", show); hit.addEventListener("pointermove", show); hit.addEventListener("focus", show);
      root.appendChild(hit);
      if ((data.length - 1 - i) % every === 0) root.appendChild(svg("text", { x: x + bw / 2, y: height - 5, class: "tick", "text-anchor": "middle" }, xLabel(d)));
      if (last && v > 0) root.appendChild(svg("text", { x: x + bw / 2, y: y(v) - 5, class: "val", "text-anchor": "middle" }, fmt(v)));
    });
    if (target) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: y(target), y2: y(target), class: "ref" }));
      if (targetLabel) root.appendChild(svg("text", { x: m.l + 4, y: y(target) - 4, class: "tick" }, targetLabel));
    }
    clear(host).appendChild(root);
  }
  return host;
}

function rectEvt(node) { const r = node.getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + 10 }; }

// ── stacked columns (sleep stages per night) ──────────────────────
/** keys: [{name, cls}] bottom → top; data: [{label, parts: [v per key], tip}]. A 2px gap between segments; legend below. */
export function stackedColumns({ data, keys, fmt = (v) => String(v), height = 150, max = null }) {
  const host = el("div", { class: "chart" });
  requestAnimationFrame(() => draw());
  function draw() {
    const width = W(host), m = { l: 34, r: 8, t: 12, b: 20 };
    const iw = width - m.l - m.r, ih = height - m.t - m.b;
    const totals = data.map((d) => d.parts.reduce((a, v) => a + (v || 0), 0));
    const vmax = max || niceMax(Math.max(...totals, 0.0001));
    const y = (v) => m.t + ih - (Math.min(v, vmax) / vmax) * ih;
    const band = iw / data.length, bw = Math.min(22, band * 0.62);
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": `Stacked columns: ${keys.map((k) => k.name).join(", ")}` });
    for (const v of [0, vmax / 2, vmax]) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: y(v), y2: y(v), class: "grid" }));
      root.appendChild(svg("text", { x: m.l - 6, y: y(v) + 3.5, class: "tick", "text-anchor": "end" }, fmt(v, true)));
    }
    const every = Math.ceil(data.length / 6);
    data.forEach((d, i) => {
      const x = m.l + band * i + (band - bw) / 2;
      const top = d.parts.reduce((t, v, k) => (v > 0 ? k : t), -1);
      let acc = 0;
      d.parts.forEach((v, k) => {
        if (!(v > 0)) return;
        const y0 = y(acc), y1 = y(acc + v);
        acc += v;
        if (k === top) root.appendChild(svg("path", { d: colPath(x, y1, bw, y0 - y1), class: `bar ${keys[k].cls}` }));
        else root.appendChild(svg("rect", { x, y: y1 + 2, width: bw, height: Math.max(0, y0 - y1 - 2), class: `bar ${keys[k].cls}` }));
      });
      const hit = svg("rect", { x: m.l + band * i, y: m.t, width: band, height: ih, class: "hit", "data-tip": "1", tabindex: "0", "aria-label": `${d.label}: ${fmt(totals[i])}` });
      const show = (e) => showTip(e.type === "focus" ? rectEvt(hit) : e, [...keys.map((k, j) => (d.parts[j] > 0 ? { value: fmt(d.parts[j]), label: k.name, key: k.cls } : null)).filter(Boolean), { value: fmt(totals[i]), label: d.tip || d.label }]);
      hit.addEventListener("pointerdown", show); hit.addEventListener("pointermove", show); hit.addEventListener("focus", show);
      root.appendChild(hit);
      if ((data.length - 1 - i) % every === 0) root.appendChild(svg("text", { x: x + bw / 2, y: height - 5, class: "tick", "text-anchor": "middle" }, d.label));
    });
    clear(host).appendChild(root);
    host.appendChild(el("div", { class: "legend" }, keys.map((k) => el("span", { class: "legend-item" }, el("span", { class: `legend-swatch ${k.cls}` }), k.name))));
  }
  return host;
}

// ── bed-to-wake windows (sleep timing) ────────────────────────────
/** nights: [{date, bed, wake}] in minutes from midnight (bed negative before it); evening at the top. clock(min) → "10:50 PM". */
export function sleepWindows({ nights, clock, height = 180 }) {
  const host = el("div", { class: "chart" });
  requestAnimationFrame(() => draw());
  function draw() {
    if (!nights.length) { clear(host).appendChild(el("p", { class: "empty" }, "No data yet.")); return; }
    const width = W(host), m = { l: 58, r: 8, t: 8, b: 20 };
    const iw = width - m.l - m.r, ih = height - m.t - m.b;
    const y0 = Math.floor((Math.min(...nights.map((n) => n.bed)) - 30) / 60) * 60, y1 = Math.ceil((Math.max(...nights.map((n) => n.wake)) + 30) / 60) * 60;
    const Y = (v) => m.t + ((v - y0) / (y1 - y0)) * ih;
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": "Bedtime and wake time each night" });
    const step = (y1 - y0) / 60 > 9 ? 180 : 120;
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
      root.appendChild(svg("text", { x: m.l - 6, y: Y(v) + 3.5, class: "tick", "text-anchor": "end" }, clock(v)));
    }
    const sorted = (k) => nights.map((n) => n[k]).sort((a, b) => a - b), mid = (a) => a[Math.floor(a.length / 2)];
    for (const [v, label] of [[mid(sorted("bed")), "usual bed"], [mid(sorted("wake")), "usual wake"]]) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: "ref" }));
      root.appendChild(svg("text", { x: width - m.r, y: Y(v) - 4, class: "tick", "text-anchor": "end" }, label));
    }
    const band = iw / nights.length, bw = Math.min(12, band * 0.5), every = Math.ceil(nights.length / 6);
    nights.forEach((n, i) => {
      const x = m.l + band * i + (band - bw) / 2;
      root.appendChild(svg("rect", { x, y: Y(n.bed), width: bw, height: Math.max(2, Y(n.wake) - Y(n.bed)), rx: Math.min(4, bw / 2), class: "bar" }));
      const hit = svg("rect", { x: m.l + band * i, y: m.t, width: band, height: ih, class: "hit", "data-tip": "1", tabindex: "0", "aria-label": `${fmtShort(n.date)}: ${clock(n.bed)} to ${clock(n.wake)}` });
      const show = (e) => showTip(e.type === "focus" ? rectEvt(hit) : e, [{ value: `${clock(n.bed)} → ${clock(n.wake)}`, label: fmtShort(n.date) }]);
      hit.addEventListener("pointerdown", show); hit.addEventListener("pointermove", show); hit.addEventListener("focus", show);
      root.appendChild(hit);
      if ((nights.length - 1 - i) % every === 0) root.appendChild(svg("text", { x: x + bw / 2, y: height - 5, class: "tick", "text-anchor": "middle" }, `${+n.date.slice(5, 7)}/${+n.date.slice(8)}`));
    });
    clear(host).appendChild(root);
  }
  return host;
}

// ── zone calendar (recovery by day) ───────────────────────────────
/** A month-style grid colored by zone. days: Map(date → {value, level}); legend: [{level, label}]. Each cell shows its value. */
export function zoneCalendar({ days, weeks = 5, end, legend = [] }) {
  const endDate = parseDate(end);
  const mon = new Date(endDate); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7) - (weeks - 1) * 7);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const grid = el("div", { class: "zone-cal", role: "grid", "aria-label": "Recovery by day" },
    ["M", "T", "W", "T", "F", "S", "S"].map((t) => el("span", { class: "zc-head", "aria-hidden": "true" }, t)));
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(mon); d.setDate(mon.getDate() + i);
    const key = iso(d), v = days.get(key), future = d > endDate;
    const cell = el("span", { class: `zc ${v ? `zc-${v.level}` : future ? "zc-future" : "zc-none"}`, role: "gridcell", "aria-label": `${fmtShort(key)}: ${v ? v.value : "no score"}` },
      el("span", { class: "zc-day" }, String(d.getDate())), v ? el("span", { class: "zc-val" }, String(v.value)) : null);
    if (v) attachTip(cell, () => [{ value: String(v.value), label: `${fmtShort(key)}${v.tip ? ` · ${v.tip}` : ""}` }]);
    grid.appendChild(cell);
  }
  return el("div", { class: "chart" }, grid, legend.length ? el("div", { class: "legend" }, legend.map((l) => el("span", { class: "legend-item" }, el("span", { class: `legend-swatch zc-${l.level}` }), l.label))) : null);
}

// ── line chart (dates on x) ───────────────────────────────────────
export function lineChart({ series, height = 150, fmt = (v) => String(v), band = null, ref = null, yPad = 0.08, legend = series.length > 1, domain = null, minSpan = 0 }) {
  const host = el("div", { class: "chart" });
  requestAnimationFrame(() => draw());
  function draw() {
    const pts = series.flatMap((s) => s.points);
    if (!pts.length) { clear(host).appendChild(el("p", { class: "empty" }, "No data yet.")); return; }
    const width = W(host), m = { l: 34, r: 30, t: 12, b: 20 };
    const iw = width - m.l - m.r, ih = height - m.t - m.b;
    const xs = pts.map((p) => parseDate(p.x).getTime());
    let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x0 === x1) { x0 -= 86400000; x1 += 86400000; }
    const ys = pts.map((p) => p.y).concat(band ? [band.lo, band.hi] : [], ref ? [ref.y] : []);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (minSpan && hi - lo < minSpan) { const c = (hi + lo) / 2; lo = c - minSpan / 2; hi = c + minSpan / 2; }
    const pad = (hi - lo || 1) * yPad;
    const [y0, y1] = domain || niceRange(lo - pad, hi + pad);
    const X = (iso) => m.l + ((parseDate(iso).getTime() - x0) / (x1 - x0)) * iw;
    const Y = (v) => m.t + ih - ((v - y0) / (y1 - y0)) * ih;
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": "Line chart" });
    for (const v of [y0, (y0 + y1) / 2, y1]) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
      root.appendChild(svg("text", { x: m.l - 6, y: Y(v) + 3.5, class: "tick", "text-anchor": "end" }, fmt(v, true)));
    }
    if (band) {
      root.appendChild(svg("rect", { x: m.l, y: Y(band.hi), width: iw, height: Math.max(1, Y(band.lo) - Y(band.hi)), class: "band" }));
      if (band.label) root.appendChild(svg("text", { x: m.l + 4, y: Y(band.hi) - 3, class: "tick" }, band.label));
    }
    if (ref) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: Y(ref.y), y2: Y(ref.y), class: "ref" }));
      if (ref.label) root.appendChild(svg("text", { x: width - m.r, y: Y(ref.y) - 4, class: "tick", "text-anchor": "end" }, ref.label));
    }
    // x ticks: first, middle, last
    const sorted = [...new Set(pts.map((p) => p.x))].sort();
    for (const iso of [sorted[0], sorted[Math.floor(sorted.length / 2)], sorted.at(-1)]) {
      root.appendChild(svg("text", { x: X(iso), y: height - 5, class: "tick", "text-anchor": "middle" }, fmtShort(iso)));
    }
    for (const s of series) {
      const p = [...s.points].sort((a, b) => a.x.localeCompare(b.x));
      if (!p.length) continue;
      const d = p.map((q, i) => `${i ? "L" : "M"}${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join("");
      root.appendChild(svg("path", { d, class: `line ${s.cls || "line-accent"}` }));
      if (s.endLabel !== false) {
        const e = p.at(-1);
        root.appendChild(svg("circle", { cx: X(e.x), cy: Y(e.y), r: 4, class: `dot ${s.cls || "line-accent"}` }));
        if (!s.cls || s.cls === "line-accent") root.appendChild(svg("text", { x: X(e.x) + 7, y: Y(e.y) + 4, class: "val" }, fmt(e.y)));
      }
    }
    // crosshair
    const cross = svg("line", { x1: 0, x2: 0, y1: m.t, y2: m.t + ih, class: "cross", visibility: "hidden" });
    root.appendChild(cross);
    const hit = svg("rect", { x: m.l, y: m.t, width: iw, height: ih, class: "hit", "data-tip": "1", tabindex: "0", "aria-label": "Show values" });
    const onMove = (e) => {
      const r = root.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * width;
      let best = sorted[0], bd = Infinity;
      for (const iso of sorted) { const dd = Math.abs(X(iso) - px); if (dd < bd) { bd = dd; best = iso; } }
      cross.setAttribute("x1", X(best)); cross.setAttribute("x2", X(best)); cross.setAttribute("visibility", "visible");
      const rows = series.map((s) => { const q = s.points.find((p) => p.x === best); return q ? { value: fmt(q.y), label: s.name, key: s.cls || "line-accent" } : null; }).filter(Boolean);
      showTip(e, [...rows, { value: fmtShort(best), label: "" }]);
    };
    hit.addEventListener("pointerdown", onMove); hit.addEventListener("pointermove", onMove);
    hit.addEventListener("pointerleave", () => cross.setAttribute("visibility", "hidden"));
    root.appendChild(hit);
    clear(host).appendChild(root);
    if (legend) host.appendChild(el("div", { class: "legend" }, series.map((s) => el("span", { class: "legend-item" }, el("span", { class: `legend-line ${s.cls || "line-accent"}` }), s.name))));
  }
  return host;
}

// ── horizontal bars with a target band (sets per muscle) ──────────
export function hbars({ rows, max, band = null, fmt = (v) => String(v) }) {
  const host = el("div", { class: "chart hbars" });
  requestAnimationFrame(() => {
    const width = W(host), labelW = 78, valW = 34, rowH = 26, barH = 12;
    const iw = width - labelW - valW;
    const vmax = max || niceMax(Math.max(...rows.map((r) => r.value), band?.hi || 0));
    const X = (v) => labelW + (Math.min(v, vmax) / vmax) * iw;
    const height = rows.length * rowH + 6;
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": "Sets per muscle" });
    if (band) root.appendChild(svg("rect", { x: X(band.lo), y: 0, width: X(band.hi) - X(band.lo), height: height, class: "band" }));
    rows.forEach((r, i) => {
      const yy = i * rowH + 6;
      root.appendChild(svg("text", { x: 0, y: yy + barH - 1, class: "row-label" }, r.label));
      root.appendChild(svg("rect", { x: labelW, y: yy, width: iw, height: barH, rx: 3, class: "track" }));
      if (r.value > 0) root.appendChild(svg("path", { d: barPath(labelW, yy, X(r.value) - labelW, barH), class: `bar ${r.dim ? "bar-dim" : ""}` }));
      if (r.planned > 0) root.appendChild(svg("path", { d: barPath(X(r.value), yy, Math.max(0, X(r.value + r.planned) - X(r.value)), barH, 3), class: "bar bar-planned" }));
      root.appendChild(svg("text", { x: width, y: yy + barH - 1, class: "val", "text-anchor": "end" }, fmt(r.value)));
      const hit = svg("rect", { x: 0, y: yy - 6, width, height: rowH, class: "hit", "data-tip": "1", tabindex: "0", "aria-label": `${r.label}: ${fmt(r.value)} sets` });
      const show = (e) => showTip(e.type === "focus" ? rectEvt(hit) : e, [{ value: `${fmt(r.value)} sets`, label: r.label }, ...(r.planned ? [{ value: `+${fmt(r.planned)}`, label: "next session" }] : [])]);
      hit.addEventListener("pointerdown", show); hit.addEventListener("focus", show);
      root.appendChild(hit);
    });
    clear(host).appendChild(root);
  });
  return host;
}

// ── sparkline (no axes; trend only) ──────────────────────────────
export function sparkline(values, { w = 96, h = 30 } = {}) {
  const v = values.filter((x) => x != null && isFinite(x));
  const root = svg("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: "spark", "aria-hidden": "true" });
  if (v.length < 2) return root;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const X = (i) => 3 + (i / (v.length - 1)) * (w - 8), Y = (x) => 4 + (1 - (x - lo) / span) * (h - 8);
  root.appendChild(svg("path", { d: v.map((x, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(x).toFixed(1)}`).join(""), class: "line line-accent" }));
  root.appendChild(svg("circle", { cx: X(v.length - 1), cy: Y(v.at(-1)), r: 3, class: "dot line-accent" }));
  return root;
}

// ── tall segmented bar (HR zones) ─────────────────────────────────
export function segBar(parts, fmt = (v) => String(v)) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const bar = el("div", { class: "segbar", role: "img", "aria-label": parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(", ") });
  for (const p of parts) {
    if (p.value <= 0) continue;
    const share = p.value / total;
    const pct = Math.round(share * 100);
    const node = el("div", { class: `seg ${p.cls}`, style: { flexGrow: String(p.value) }, "data-tip": "1", tabindex: "0" },
      share > 0.12 ? el("span", {}, `${pct}%`) : null);
    const show = (e) => showTip(e.type === "focus" ? rectEvt(node) : e, [{ value: `${pct}% · ${fmt(p.value)}`, label: p.label, key: p.cls }]);
    node.addEventListener("pointerdown", show); node.addEventListener("focus", show);
    bar.appendChild(node);
  }
  return el("div", {}, bar, el("div", { class: "legend" }, parts.map((p) => el("span", { class: "legend-item" }, el("span", { class: `legend-swatch ${p.cls}` }), p.label))));
}

// ── training calendar heat map (minutes per day) ──────────────────
export function heatCalendar({ days, weeks = 12, end, fmt = (v) => `${Math.round(v)} min` }) {
  const host = el("div", { class: "chart heat" });
  requestAnimationFrame(() => {
    const width = W(host), m = { l: 16, t: 4, r: 2 };
    const cols = weeks, gap = 3;
    const cell = Math.min(22, Math.floor((width - m.l - m.r - gap * (cols - 1)) / cols));
    const height = m.t + 7 * (cell + gap) + 16;
    const vals = [...days.values()].filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p) => vals[Math.floor(p * (vals.length - 1))] || 0;
    const cuts = [q(0.25), q(0.5), q(0.75)];
    const level = (v) => (!v ? 0 : v <= cuts[0] ? 1 : v <= cuts[1] ? 2 : v <= cuts[2] ? 3 : 4);
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": "Training calendar" });
    ["M", "", "W", "", "F", "", "S"].forEach((t, r) => t && root.appendChild(svg("text", { x: 0, y: m.t + r * (cell + gap) + cell * 0.72, class: "tick" }, t)));
    const endDate = parseDate(end);
    const endMon = new Date(endDate); endMon.setDate(endMon.getDate() - ((endMon.getDay() + 6) % 7));
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < 7; r++) {
        const d = new Date(endMon); d.setDate(d.getDate() - (cols - 1 - c) * 7 + r);
        if (d > endDate) continue;
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const v = days.get(iso) || 0;
        const rect = svg("rect", { x: m.l + c * (cell + gap), y: m.t + r * (cell + gap), width: cell, height: cell, rx: 3, class: `heat-l${level(v)}`, "data-tip": "1", tabindex: "-1" });
        rect.addEventListener("pointerdown", (e) => showTip(e, [{ value: v ? fmt(v) : "Rest", label: fmtShort(iso) }]));
        root.appendChild(rect);
      }
    }
    const ly = height - 4;
    root.appendChild(svg("text", { x: width - 5 * (10 + 3) - 34, y: ly, class: "tick", "text-anchor": "end" }, "less"));
    for (let l = 0; l <= 4; l++) root.appendChild(svg("rect", { x: width - (5 - l) * 13 - 30, y: ly - 9, width: 10, height: 10, rx: 2, class: `heat-l${l}` }));
    root.appendChild(svg("text", { x: width - 2, y: ly, class: "tick", "text-anchor": "end" }, "more"));
    clear(host).appendChild(root);
  });
  return host;
}

// ── line over a numeric x (minutes into a run) ─────────────────────
/** points: [{x, y}] sorted by x. One series; optional reference line and band. */
export function xyChart({ points, height = 150, xFmt = (v) => String(v), yFmt = (v) => String(v), ref = null, band = null, label = "Line chart", marks = [] }) {
  const host = el("div", { class: "chart" });
  requestAnimationFrame(draw);
  function draw() {
    const pts = points.filter((p) => p.y != null && isFinite(p.y));
    if (pts.length < 2) { clear(host).appendChild(el("p", { class: "empty" }, "No data.")); return; }
    const width = W(host), m = { l: 34, r: 12, t: 12, b: 20 };
    const iw = width - m.l - m.r, ih = height - m.t - m.b;
    const x0 = pts[0].x, x1 = pts.at(-1).x;
    const ys = pts.map((p) => p.y).concat(ref ? [ref.y] : [], band ? [band.lo, band.hi] : []);
    const lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo || 1) * 0.08;
    const [y0, y1] = niceRange(lo - pad, hi + pad);
    const X = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * iw;
    const Y = (v) => m.t + ih - ((v - y0) / (y1 - y0)) * ih;
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width: "100%", height, role: "img", "aria-label": label });
    for (const v of [y0, (y0 + y1) / 2, y1]) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: Y(v), y2: Y(v), class: "grid" }));
      root.appendChild(svg("text", { x: m.l - 6, y: Y(v) + 3.5, class: "tick", "text-anchor": "end" }, yFmt(v)));
    }
    if (band) {
      root.appendChild(svg("rect", { x: m.l, y: Y(band.hi), width: iw, height: Math.max(1, Y(band.lo) - Y(band.hi)), class: "band" }));
      if (band.label) root.appendChild(svg("text", { x: m.l + 4, y: Y(band.hi) - 3, class: "tick" }, band.label));
    }
    if (ref) {
      root.appendChild(svg("line", { x1: m.l, x2: width - m.r, y1: Y(ref.y), y2: Y(ref.y), class: "ref" }));
      if (ref.label) root.appendChild(svg("text", { x: width - m.r, y: Y(ref.y) - 4, class: "tick", "text-anchor": "end" }, ref.label));
    }
    for (const v of [x0, (x0 + x1) / 2, x1]) root.appendChild(svg("text", { x: X(v), y: height - 5, class: "tick", "text-anchor": v === x0 ? "start" : v === x1 ? "end" : "middle" }, xFmt(v)));
    root.appendChild(svg("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(""), class: "line line-accent" }));
    // Marked points (sets on a lift's heart-rate line): a ringed dot each, with its own tooltip.
    for (const k of marks) if (k.y != null && k.x >= x0 && k.x <= x1) root.appendChild(svg("circle", { cx: X(k.x), cy: Y(k.y), r: 4, class: "dot mark" }));
    const cross = svg("line", { x1: 0, x2: 0, y1: m.t, y2: m.t + ih, class: "cross", visibility: "hidden" });
    const dot = svg("circle", { r: 4, class: "dot line-accent", visibility: "hidden" });
    root.appendChild(cross); root.appendChild(dot);
    const hit = svg("rect", { x: m.l, y: m.t, width: iw, height: ih, class: "hit", "data-tip": "1", tabindex: "0", "aria-label": "Show values" });
    const onMove = (e) => {
      const r = root.getBoundingClientRect();
      const vx = x0 + (((e.clientX - r.left) / r.width) * width - m.l) / iw * (x1 - x0);
      let lo2 = 0, hi2 = pts.length - 1;
      while (hi2 - lo2 > 1) { const mid = (lo2 + hi2) >> 1; if (pts[mid].x < vx) lo2 = mid; else hi2 = mid; }
      const p = Math.abs(pts[lo2].x - vx) < Math.abs(pts[hi2].x - vx) ? pts[lo2] : pts[hi2];
      cross.setAttribute("x1", X(p.x)); cross.setAttribute("x2", X(p.x)); cross.setAttribute("visibility", "visible");
      dot.setAttribute("cx", X(p.x)); dot.setAttribute("cy", Y(p.y)); dot.setAttribute("visibility", "visible");
      const near = marks.filter((k) => k.y != null).sort((a, b) => Math.abs(a.x - vx) - Math.abs(b.x - vx))[0];
      const onMark = near && Math.abs(X(near.x) - X(vx)) <= 10;
      showTip(e, onMark ? [{ value: yFmt(near.y), label: near.label }] : [{ value: yFmt(p.y), label: xFmt(p.x) }]);
    };
    hit.addEventListener("pointerdown", onMove); hit.addEventListener("pointermove", onMove);
    hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); });
    root.appendChild(hit);
    clear(host).appendChild(root);
  }
  return host;
}

/** Average a long series into at most n buckets (keeps charts light). */
export function downsample(xs, ys, n = 300) {
  const out = [];
  if (!xs?.length || !ys?.length) return out;
  const step = Math.max(1, Math.ceil(xs.length / n));
  for (let i = 0; i < xs.length; i += step) {
    let sx = 0, sy = 0, k = 0;
    for (let j = i; j < Math.min(xs.length, i + step); j++) { if (ys[j] == null) continue; sx += xs[j]; sy += ys[j]; k++; }
    if (k) out.push({ x: sx / k, y: sy / k });
  }
  return out;
}

// ── route shape (no map tiles) ────────────────────────────────────
/** Google's encoded polyline (Strava's summary_polyline) → [[lat, lng]]. */
export function decodePolyline(str) {
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < (str || "").length) {
    const delta = () => {
      let b, shift = 0, res = 0;
      do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i < str.length);
      return res & 1 ? ~(res >> 1) : res >> 1;
    };
    lat += delta(); lng += delta();
    pts.push([lat / 1e5, lng / 1e5]);
  }
  return pts;
}

/** A route drawn as its shape, fitted into w × h (north up, true proportions): the line, a start dot and a finish dot. */
export function routeMap(poly, { w = 64, h = 64, pad = 7, label = "Route", cls = "" } = {}) {
  const pts = decodePolyline(poly);
  if (pts.length < 2) return null;
  const kx = Math.cos((pts.reduce((a, p) => a + p[0], 0) / pts.length) * Math.PI / 180);
  const xs = pts.map((p) => p[1] * kx), ys = pts.map((p) => -p[0]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x1 - x0 < 1e-6 && y1 - y0 < 1e-6) return null;
  const k = Math.min((w - 2 * pad) / (x1 - x0 || 1e-9), (h - 2 * pad) / (y1 - y0 || 1e-9));
  const ox = (w - (x1 - x0) * k) / 2, oy = (h - (y1 - y0) * k) / 2;
  const P = xs.map((x, i) => [ox + (x - x0) * k, oy + (ys[i] - y0) * k]);
  const r = Math.max(2.5, Math.min(5, w / 40));
  return svg("svg", { class: `route ${cls}`, viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "xMidYMid meet", role: "img", "aria-label": label },
    svg("path", { class: "route-case", d: P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("") }),
    svg("path", { class: "route-line", d: P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("") }),
    svg("circle", { class: "route-start", cx: P[0][0].toFixed(1), cy: P[0][1].toFixed(1), r }),
    svg("circle", { class: "route-end", cx: P.at(-1)[0].toFixed(1), cy: P.at(-1)[1].toFixed(1), r }));
}
