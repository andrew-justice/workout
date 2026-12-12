// musclemap.js — front and back body outlines shaded by hard sets per muscle group, so a lagging
// muscle stands out at a glance. Shade = where the week sits against the growth band; tap for the number.
import { el, svg, fmtNum } from "./util.js";
import { attachTip } from "./charts.js";
import { GROUP_LABEL } from "./library.js";

// [group | null, tag, attrs] in one figure's coordinates (centre x = 65); null = outline only.
const LIMBS = [
  [null, "ellipse", { cx: 65, cy: 18, rx: 11, ry: 13 }], [null, "rect", { x: 60, y: 29, width: 10, height: 9, rx: 3 }],
  [null, "ellipse", { cx: 32, cy: 102, rx: 5.5, ry: 13 }], [null, "ellipse", { cx: 98, cy: 102, rx: 5.5, ry: 13 }],
  [null, "circle", { cx: 30, cy: 122, r: 5 }], [null, "circle", { cx: 100, cy: 122, r: 5 }],
  [null, "circle", { cx: 57, cy: 174, r: 5 }], [null, "circle", { cx: 73, cy: 174, r: 5 }],
  [null, "ellipse", { cx: 56, cy: 229, rx: 7, ry: 4 }], [null, "ellipse", { cx: 74, cy: 229, rx: 7, ry: 4 }],
];
const FRONT = [
  ...LIMBS,
  [null, "rect", { x: 50, y: 104, width: 30, height: 14, rx: 6 }],
  ["core", "rect", { x: 53, y: 63, width: 24, height: 42, rx: 8 }],
  ["chest", "rect", { x: 47, y: 40, width: 17, height: 22, rx: 7 }], ["chest", "rect", { x: 66, y: 40, width: 17, height: 22, rx: 7 }],
  ["delts", "ellipse", { cx: 42, cy: 47, rx: 10, ry: 9 }], ["delts", "ellipse", { cx: 88, cy: 47, rx: 10, ry: 9 }],
  ["biceps", "ellipse", { cx: 36, cy: 73, rx: 6.5, ry: 13.5 }], ["biceps", "ellipse", { cx: 94, cy: 73, rx: 6.5, ry: 13.5 }],
  ["quads", "ellipse", { cx: 57, cy: 146, rx: 10, ry: 25 }], ["quads", "ellipse", { cx: 73, cy: 146, rx: 10, ry: 25 }],
  ["calves", "ellipse", { cx: 57, cy: 203, rx: 7, ry: 21 }], ["calves", "ellipse", { cx: 73, cy: 203, rx: 7, ry: 21 }],
];
const BACK = [
  ...LIMBS,
  ["back", "rect", { x: 55, y: 86, width: 20, height: 20, rx: 6 }],
  ["back", "rect", { x: 47, y: 50, width: 17, height: 34, rx: 7 }], ["back", "rect", { x: 66, y: 50, width: 17, height: 34, rx: 7 }],
  ["back", "path", { d: "M52 37 L78 37 L72 55 L58 55 Z" }],
  ["delts", "ellipse", { cx: 42, cy: 47, rx: 10, ry: 9 }], ["delts", "ellipse", { cx: 88, cy: 47, rx: 10, ry: 9 }],
  ["triceps", "ellipse", { cx: 36, cy: 73, rx: 6.5, ry: 13.5 }], ["triceps", "ellipse", { cx: 94, cy: 73, rx: 6.5, ry: 13.5 }],
  ["glutes", "ellipse", { cx: 57, cy: 116, rx: 10, ry: 9 }], ["glutes", "ellipse", { cx: 73, cy: 116, rx: 10, ry: 9 }],
  ["hams", "ellipse", { cx: 57, cy: 148, rx: 9.5, ry: 22 }], ["hams", "ellipse", { cx: 73, cy: 148, rx: 9.5, ry: 22 }],
  ["calves", "ellipse", { cx: 57, cy: 203, rx: 7.5, ry: 20 }], ["calves", "ellipse", { cx: 73, cy: 203, rx: 7.5, ry: 20 }],
];

function shift(attrs, dx) {
  const a = { ...attrs };
  if ("cx" in a) a.cx += dx;
  if ("x" in a) a.x += dx;
  if (a.d) a.d = a.d.replace(/([ML])(\d+(?:\.\d+)?)/g, (m, c, x) => `${c}${+x + dx}`);
  return a;
}

/** sets: {group: number}; lo/hi: the weekly growth band. */
export function muscleMap({ sets, lo, hi, unit = "sets" }) {
  const level = (v) => (!(v > 0) ? 0 : v < lo ? 1 : v <= hi ? 2 : 3);
  const fmt = (v) => fmtNum(v || 0, (v || 0) % 1 ? 1 : 0);
  const groups = ["delts", "chest", "back", "biceps", "triceps", "core", "glutes", "quads", "hams", "calves"];
  const root = svg("svg", { viewBox: "0 0 260 252", class: "muscle-map", role: "img",
    "aria-label": `Hard ${unit} per muscle: ${groups.map((g) => `${GROUP_LABEL[g]} ${fmt(sets[g])}`).join(", ")}` });
  const figure = (shapes, dx, label) => {
    for (const [g, tag, attrs] of shapes) {
      const node = svg(tag, { ...shift(attrs, dx), class: g ? `mm mm-${level(sets[g])}` : "mm-base" });
      if (g) attachTip(node, () => [{ value: `${fmt(sets[g])} ${unit}`, label: GROUP_LABEL[g] }]);
      root.appendChild(node);
    }
    root.appendChild(svg("text", { x: 65 + dx, y: 248, class: "tick", "text-anchor": "middle" }, label));
  };
  figure(FRONT, 0, "Front");
  figure(BACK, 130, "Back");
  const sw = (lvl, label) => el("span", { class: "legend-item" }, el("span", { class: `legend-swatch mm-sw mm-${lvl}` }), label);
  return el("div", { class: "chart mm-wrap" }, root,
    el("div", { class: "legend" }, sw(0, "none"), sw(1, `under ${lo}`), sw(2, `${lo}–${hi}`), sw(3, `over ${hi}`)));
}
