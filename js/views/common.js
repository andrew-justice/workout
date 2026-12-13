// common.js — shared UI bits: icons, chips, stat tiles, card headers, rings, autocomplete, steppers.
import { el, svg, clear } from "../util.js";

const I = (d, extra = "") => `<svg viewBox="0 0 24 24" aria-hidden="true" ${extra}><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</g></svg>`;
export const ICON = {
  today: I('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/>'),
  lift: I('<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>'),
  run: I('<circle cx="14.5" cy="4.5" r="1.8"/><path d="m8 21 3.2-5.3 3.3 2.3v4M7 11.5l3.2-3.4 3.3 1.2 2.2 3.2 3 .9"/><path d="m11.2 15.7 1.4-5.2"/>'),
  stats: I('<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="7" rx="1"/><rect x="10.5" y="6" width="3" height="12" rx="1"/><rect x="15.5" y="13.5" width="3" height="4.5" rx="1"/>'),
  log: I('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'),
  gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  sync: I('<path d="M20 11a8 8 0 0 0-14.6-4.5M4 13a8 8 0 0 0 14.6 4.5"/><path d="M5 3v4h4M19 21v-4h-4"/>'),
  heart: I('<path d="M12 20s-7-4.4-9-8.6C1.6 8.3 3.6 5 7 5c2 0 3.3 1.1 5 3 1.7-1.9 3-3 5-3 3.4 0 5.4 3.3 4 6.4-2 4.2-9 8.6-9 8.6z"/>'),
  moon: I('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  wave: I('<path d="M3 12h3l2-5 4 10 2-5h7"/>'),
  check: I('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  x: I('<path d="M6 6l12 12M18 6 6 18"/>'),
  chev: I('<path d="m9 6 6 6-6 6"/>'),
  back: I('<path d="m15 6-6 6 6 6"/>'),
  play: I('<path d="M8 5.5v13l10-6.5z"/>'),
  pause: I('<path d="M8 5v14M16 5v14"/>'),
  next: I('<path d="M6 5.5v13l9-6.5zM18 5v14"/>'),
  prev: I('<path d="M18 5.5v13l-9-6.5zM6 5v14"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  erg: I('<circle cx="7" cy="16.5" r="3.5"/><path d="M10.5 16.5H17l2.5-7M13 9.5h6.5M8.5 12 12 6h3"/>'),
  walk: I('<circle cx="13" cy="4.5" r="1.8"/><path d="m10 21 2-6 3 3v3M9 12l2-4 3 1 1.5 3 2.5 1M12 15l1-6"/>'),
  yoga: I('<circle cx="12" cy="5" r="1.8"/><path d="M4 20h16M7 17l5-3 5 3M12 7.5V14M6 11l6-1.5 6 1.5"/>'),
  flag: I('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  clipboard: I('<rect x="6" y="4.5" width="12" height="16" rx="2"/><path d="M9.5 3h5v3h-5z"/>'),
  watch: I('<rect x="7" y="6" width="10" height="12" rx="3"/><path d="M9 6l.7-3h4.6l.7 3M9 18l.7 3h4.6l.7-3M12 9.5V12l1.5 1"/>'),
  info: I('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  alert: I('<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.5"/>'),
  trophy: I('<path d="M8 4h8v5.5a4 4 0 0 1-8 0z"/><path d="M8 6H5.5a3 3 0 0 0 3 4.2M16 6h2.5a3 3 0 0 1-3 4.2M12 13.5V17M8.5 20.5h7M9.5 17h5v3.5h-5z"/>'),
  flask: I('<path d="M9.5 3.5h5M10.5 3.5v6.2L5.2 18.8A1.6 1.6 0 0 0 6.6 21h10.8a1.6 1.6 0 0 0 1.4-2.2l-5.3-9.1V3.5"/><path d="M7.6 15h8.8"/>'),
  flame: I('<path d="M12 21c-3.8 0-6.5-2.7-6.5-6.3 0-3.5 2.4-5.4 3.7-8.4.5 1.9 1.5 3 2.6 3.7.4-2.5 1.4-4.8 3.3-6.5.3 3.2 3.4 5.6 3.4 10.6 0 4-2.7 6.9-6.5 6.9z"/>'),
  cloud: I('<path d="M7 18.5h10.3a4 4 0 0 0 .7-7.9A6 6 0 0 0 6.6 9 4.8 4.8 0 0 0 7 18.5z"/>'),
  pencil: I('<path d="M4.5 19.5 5.6 15 15.8 4.8a1.8 1.8 0 0 1 2.6 0l.8.8a1.8 1.8 0 0 1 0 2.6L9 18.4z"/><path d="m14 6.6 3.4 3.4"/>'),
  route: I('<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16"/>'),
  swap: I('<path d="M5 8h13l-3.5-3.5M19 16H6l3.5 3.5"/>'),
  up: I('<path d="M12 19.5V5M6 10.5 12 4.5l6 6"/>'),
  steps: I('<path d="M8.6 3.5c1.7 0 2.6 1.9 2.4 4.3-.2 2.2-1 3.4-2.4 3.4S6.2 10 6.2 7.8 6.9 3.5 8.6 3.5zM6.6 13.8h4l-.4 2.9a1.9 1.9 0 0 1-3.3.7zM15.4 8c1.7 0 2.4 2.1 2.4 4.3s-1 3.4-2.4 3.4-2.2-1.2-2.4-3.4C12.8 9.9 13.7 8 15.4 8zM13.4 18.3h4l-.4 2.4a1.9 1.9 0 0 1-3.3.4z"/>'),
  save: I('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>'),
};

export const icon = (name, cls = "") => el("span", { class: `ico ${cls}`, html: ICON[name] || "" });

export const KIND_ICON = { run: "run", race: "flag", lift: "lift", erg: "erg", fplus: "yoga", walk: "walk", mobility: "yoga", other: "wave" };
/** Each kind of session's category color (see the c-* classes in app.css). */
export const KIND_CAT = { run: "run", race: "run", lift: "lift", erg: "erg", fplus: "mobility", walk: "walk", mobility: "mobility", other: "other" };

/** Apple Health-style card header: the category's icon and name in its color, something small on the right. */
export function cardHead(cat, label, right = null, ic = null) {
  const ICONS = { heart: "heart", sleep: "moon", strain: "flame", run: "run", lift: "lift", erg: "erg", weather: "cloud", journal: "pencil", pr: "trophy",
    lab: "flask", review: "stats", walk: "walk", mobility: "yoga", other: "wave" };
  return el("div", { class: `card-head c-${cat}` }, icon(ic || ICONS[cat] || "info"), el("span", { class: "card-head-label" }, label),
    right ? el("span", { class: "card-head-right" }, right) : null);
}

/** A progress ring with round caps (0–100), its number in the middle. */
export function ring(pct, num, { size = 58, w = 6, cls = "", label = "" } = {}) {
  const r = (size - w) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0)) / 100, mid = size / 2;
  return el("div", { class: `ring ${cls}`, style: { width: `${size}px`, height: `${size}px` }, role: "img", "aria-label": label },
    svg("svg", { viewBox: `0 0 ${size} ${size}`, width: size, height: size, "aria-hidden": "true" },
      svg("circle", { class: "ring-track", cx: mid, cy: mid, r, "stroke-width": w }),
      p > 0 ? svg("circle", { class: "ring-fill", cx: mid, cy: mid, r, "stroke-width": w, "stroke-dasharray": `${(c * p).toFixed(2)} ${c.toFixed(2)}`, transform: `rotate(-90 ${mid} ${mid})` }) : null),
    num);
}

/** Status chip: color + icon + label (never color alone). */
export function statusChip(level, label) {
  const ic = { good: "check", warn: "alert", bad: "alert", unknown: "info", done: "check", skipped: "x" }[level] || "info";
  return el("span", { class: `status status-${level}` }, icon(ic), el("span", {}, label));
}

export function gradeChip(grade) {
  const cls = { A: "good", B: "warn", C: "bad", "★": "star" }[grade] || "none";
  return el("span", { class: `grade grade-${cls}`, title: "Grade vs prescription" }, grade || "—");
}

export function statTile(label, value, sub = "", opts = {}) {
  return el("div", { class: `tile ${opts.cls || ""}` },
    el("div", { class: "tile-label" }, label),
    el("div", { class: "tile-value" }, value),
    sub ? el("div", { class: `tile-sub ${opts.subCls || ""}` }, sub) : null);
}

export function section(title, ...kids) {
  return el("section", { class: "section" }, title ? el("h2", { class: "section-title" }, title) : null, ...kids);
}

export function pageHead(title, sub) {
  return el("div", { class: "page-head" }, el("h1", { class: "page-title", html: title }), sub ? el("p", { class: "page-sub" }, sub) : null);
}

export function emptyState(text, action) {
  return el("div", { class: "empty-state" }, el("p", {}, text), action || null);
}

export function backLink(label, href) {
  return el("a", { class: "back-link", href }, icon("back"), label);
}

/** Number stepper used by set rows. */
export function stepper({ value, step, placeholder, onChange, label, inputmode = "decimal" }) {
  const input = el("input", { type: "text", inputmode, value: value ?? "", placeholder: placeholder ?? "", "aria-label": label,
    onchange: () => onChange(input.value), onfocus: () => input.select() });
  const bump = (d) => {
    const cur = parseFloat(input.value || input.placeholder) || 0;
    const nv = Math.max(0, Math.round((cur + d) * 100) / 100);
    input.value = String(nv); onChange(input.value);
  };
  return el("div", { class: "stepper" },
    el("button", { class: "step-btn", "aria-label": `Less ${label}`, onclick: () => bump(-step) }, "−"),
    input,
    el("button", { class: "step-btn", "aria-label": `More ${label}`, onclick: () => bump(step) }, "+"));
}

/**
 * Autocomplete for exercise names (iOS <datalist> is unreliable in home-screen apps).
 * Flips above the input when the keyboard leaves no room below.
 */
export function autocomplete(input, getItems, onPick) {
  const list = el("div", { class: "ac-list", role: "listbox" });
  const wrap = el("div", { class: "ac-wrap" });
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input); wrap.appendChild(list);
  input.setAttribute("autocomplete", "off");
  let hi = -1;
  const position = () => {
    const r = input.getBoundingClientRect();
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    const below = vh - r.bottom - 8, above = r.top - 8;
    const flip = below < 200 && above > below;
    list.classList.toggle("flip", flip);
    list.style.maxHeight = `${Math.max(140, Math.min(280, flip ? above : below))}px`;
  };
  const render = () => {
    const q = input.value.trim().toLowerCase();
    const items = getItems();
    const scored = items.map((it) => {
      const n = it.name.toLowerCase();
      const s = !q ? 1 : n.startsWith(q) ? 1000 - n.length : n.includes(` ${q}`) ? 800 - n.length : n.includes(q) ? 500 - n.length : -1;
      return { it, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 40);
    clear(list);
    if (!scored.length) list.appendChild(el("div", { class: "ac-empty" }, q ? `No match — "${input.value.trim()}" will be added as typed` : "Type to search"));
    for (const { it } of scored) {
      const idx = q ? it.name.toLowerCase().indexOf(q) : -1;
      const nameNode = idx >= 0 ? el("span", {}, it.name.slice(0, idx), el("mark", {}, it.name.slice(idx, idx + q.length)), it.name.slice(idx + q.length)) : el("span", {}, it.name);
      list.appendChild(el("div", { class: "ac-item", role: "option", onpointerdown: (e) => { e.preventDefault(); pick(it.name); } },
        nameNode, it.group ? el("span", { class: "ac-group" }, it.group) : null));
    }
    position(); list.classList.add("open"); hi = -1;
  };
  const pick = (name) => { input.value = name; list.classList.remove("open"); onPick && onPick(name); input.dispatchEvent(new Event("change")); };
  input.addEventListener("focus", render);
  input.addEventListener("input", render);
  input.addEventListener("blur", () => setTimeout(() => list.classList.remove("open"), 150));
  input.addEventListener("keydown", (e) => {
    const items = [...list.querySelectorAll(".ac-item")];
    if (e.key === "ArrowDown") { e.preventDefault(); hi = Math.min(items.length - 1, hi + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); hi = Math.max(0, hi - 1); }
    else if (e.key === "Enter" && hi >= 0) { e.preventDefault(); items[hi]?.dispatchEvent(new Event("pointerdown")); return; }
    else if (e.key === "Escape") { list.classList.remove("open"); return; }
    items.forEach((n, i) => n.classList.toggle("hi", i === hi));
  });
  return wrap;
}
