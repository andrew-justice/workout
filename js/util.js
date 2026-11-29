// util.js — DOM helpers, dates (always LOCAL), formatting, small math.
// Every date string in the app is a local calendar date "YYYY-MM-DD".

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Build an element. attrs: class, style (string|object), data-*, aria-*, on<event>, html (trusted markup only). */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  applyAttrs(node, attrs);
  appendKids(node, children);
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";
export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  appendKids(node, children);
  return node;
}

function applyAttrs(node, attrs) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (k === "value") node.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected") node[k] = !!v;
    else node.setAttribute(k, v === true ? "" : v);
  }
}

function appendKids(node, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
}

export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

// ── toast ──────────────────────────────────────────────────────────
let toastTimer;
export function toast(msg, ms = 2400) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

// ── haptics ────────────────────────────────────────────────────────
// iOS Safari has no Vibration API. Since iOS 18, toggling a <input type=checkbox switch>
// produces a system haptic tick, so we click a hidden one. Android falls back to vibrate().
let hapticLabel;
export function haptic(pattern = 18) {
  if (document.body?.dataset.haptics === "off") return;
  try {
    if (navigator.vibrate && !/iPhone|iPad/.test(navigator.userAgent)) { navigator.vibrate(pattern); return; }
    if (!hapticLabel) {
      const id = "haptic-switch";
      const input = el("input", { type: "checkbox", id, switch: true, "aria-hidden": "true", tabindex: "-1" });
      hapticLabel = el("label", { for: id, "aria-hidden": "true", style: "position:fixed;left:-999px;top:0;width:1px;height:1px;overflow:hidden" }, input);
      document.body.appendChild(hapticLabel);
    }
    const reps = Array.isArray(pattern) ? Math.ceil(pattern.length / 2) : 1;
    for (let i = 0; i < reps; i++) setTimeout(() => hapticLabel.click(), i * 120);
  } catch { /* best effort */ }
}

// ── dates (local) ─────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function parseDate(iso) {
  // Local noon avoids DST edge cases when doing day arithmetic.
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}
export function addDays(iso, n) { const d = parseDate(iso); d.setDate(d.getDate() + n); return localDate(d); }
export function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }
export function weekStart(iso) { const d = parseDate(iso); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return localDate(d); }
export function weekday(iso) { return (parseDate(iso).getDay() + 6) % 7; } // Mon=0 … Sun=6
export const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DOW1 = ["M", "T", "W", "T", "F", "S", "S"];
export function today() { return localDate(); }

export function fmtDate(iso, opts = { weekday: "short", month: "short", day: "numeric" }) {
  return parseDate(iso).toLocaleDateString(undefined, opts);
}
export const fmtDay = (iso) => fmtDate(iso, { weekday: "short", month: "short", day: "numeric" });
export const fmtShort = (iso) => fmtDate(iso, { month: "short", day: "numeric" });
export const fmtLong = (iso) => fmtDate(iso, { weekday: "long", month: "long", day: "numeric" });

export function relDay(iso) {
  const n = daysBetween(iso, today());
  if (n === 0) return "today";
  if (n === 1) return "yesterday";
  if (n > 1 && n < 7) return `${n} days ago`;
  return fmtShort(iso);
}

export function timeAgo(ms) {
  if (!ms) return "never";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

// ── numbers & units ───────────────────────────────────────────────
export const M_PER_MI = 1609.344;
export const FT_PER_M = 3.28084;
export const mi = (m) => (m || 0) / M_PER_MI;
export const ft = (m) => (m || 0) * FT_PER_M;

export function fmtDur(sec, { hours = "auto" } = {}) {
  if (sec == null || !isFinite(sec)) return "—";
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h > 0 || hours === true) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}
export function fmtMinutes(sec) { return sec == null ? "—" : `${Math.round(sec / 60)} min`; }
export function pace(secPerMile) {
  if (!secPerMile || !isFinite(secPerMile) || secPerMile > 3600) return "—";
  const m = Math.floor(secPerMile / 60), s = Math.round(secPerMile % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${pad(s)}`;
}
export const paceFromSpeed = (mps) => (mps > 0 ? M_PER_MI / mps : null);
export function fmtNum(n, digits = 0) {
  if (n == null || !isFinite(n)) return "—";
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function compact(n) {
  if (n == null || !isFinite(n)) return "—";
  if (Math.abs(n) >= 10000) return `${(n / 1000).toFixed(Math.abs(n) >= 100000 ? 0 : 1)}K`;
  return fmtNum(n);
}
export const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const sum = (a) => a.reduce((s, x) => s + (Number(x) || 0), 0);
export const mean = (a) => (a.length ? sum(a) / a.length : null);
export function median(a) {
  const v = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
export function sd(a) {
  const m = mean(a); if (m == null || a.length < 2) return null;
  return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1));
}
export function signed(n, digits = 0) {
  if (n == null || !isFinite(n)) return "—";
  const s = fmtNum(Math.abs(n), digits);
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s;
}

// ── misc ──────────────────────────────────────────────────────────
export function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
export function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""); }
export function csvEscape(v) {
  if (v == null) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function debounce(fn, ms = 400) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export function groupBy(arr, keyFn) {
  const m = new Map();
  for (const x of arr) { const k = keyFn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}

export async function shareOrDownload(text, filename, mime = "application/json") {
  const blob = new Blob([text], { type: mime });
  const file = new File([blob], filename, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return "shared"; }
    catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
  }
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return "downloaded";
}

export function pickFile(accept = ".json,application/json,text/plain", { multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = el("input", { type: "file", accept, style: "display:none", multiple });
    input.addEventListener("change", () => { resolve(multiple ? [...input.files] : input.files[0] || null); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

/** Tiny pub/sub so views can re-render after data changes. */
const listeners = new Map();
export function on(evt, fn) { if (!listeners.has(evt)) listeners.set(evt, new Set()); listeners.get(evt).add(fn); return () => listeners.get(evt).delete(fn); }
export function emit(evt, payload) { for (const fn of listeners.get(evt) || []) { try { fn(payload); } catch (e) { console.error(e); } } }

/** Modal sheet helper. Returns {close}. */
export function sheet(title, bodyNode, { actions = [], onClose } = {}) {
  const close = () => { wrap.remove(); onClose && onClose(); };
  const wrap = el("div", { class: "sheet-wrap", onclick: (e) => { if (e.target === wrap) close(); } },
    el("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": title },
      el("div", { class: "sheet-head" },
        el("h3", {}, title),
        el("button", { class: "icon-btn", "aria-label": "Close", onclick: close }, "✕")),
      el("div", { class: "sheet-body" }, bodyNode),
      actions.length ? el("div", { class: "sheet-actions" }, actions.map((a) =>
        el("button", { class: `btn ${a.kind || ""}`, onclick: async () => { const keep = await a.onClick?.(); if (keep !== true) close(); } }, a.label))) : null));
  document.body.appendChild(wrap);
  return { close, node: wrap };
}

export function confirmSheet(title, message, okLabel = "Confirm", kind = "accent") {
  return new Promise((resolve) => {
    let answered = false;
    sheet(title, el("p", { class: "muted" }, message), {
      actions: [
        { label: "Cancel", kind: "ghost", onClick: () => { answered = true; resolve(false); } },
        { label: okLabel, kind, onClick: () => { answered = true; resolve(true); } },
      ],
      onClose: () => { if (!answered) resolve(false); },
    });
  });
}
