// body.js — tape measurements and progress photos, with a side-by-side compare. The scale can't say
// whether the shoulders and arms are growing, or the waist shrinking while the glutes build; these can.
// The run plan's upper-body block tracks shoulders, chest, arm and waist; lifting only tracks waist,
// lower belly, hips and thigh. Any spot with data always shows.
// Measurements live in kv "measurements" (in the CSV backup); photos in their own store, on this phone only.
import { el, clear, today, toast, emit, fmtDay, fmtShort, fmtNum, round, sheet, confirmSheet, pickFile, uid } from "../util.js";
import { kv, photos as photoDB } from "../db.js";
import { state } from "../store.js";
import { sparkline, chartCard } from "../charts.js";
import { zipFiles } from "../csv.js";
import { changeOver } from "../insights.js";
import { pageHead, section, icon, backLink, emptyState } from "./common.js";

export const MEASURES = [
  { key: "shoulders", label: "Shoulders", hint: "around the widest point of the delts, arms relaxed" },
  { key: "chest", label: "Chest", hint: "at the nipples, arms down, after a normal breath out" },
  { key: "arm", label: "Arm (flexed)", hint: "right arm, flexed, at the peak of the biceps" },
  { key: "waist", label: "Waist", hint: "at the navel, relaxed" },
  { key: "lowbelly", label: "Lower belly", hint: "2 inches below the navel, relaxed" },
  { key: "hips", label: "Hips", hint: "around the widest part of the glutes, feet together" },
  { key: "thigh", label: "Thigh", hint: "right leg, the widest part, standing relaxed" },
];
const SPOTS = { run: ["shoulders", "chest", "arm", "waist"], lift: ["waist", "lowbelly", "hips", "thigh"] };
/** The spots this phone measures: its program's four, plus any other that already has data. */
export function measuresFor(list = []) {
  const want = new Set(SPOTS[state.settings.program === "lift" ? "lift" : "run"]);
  for (const m of list) for (const k of Object.keys(m)) if (m[k] > 0) want.add(k);
  return MEASURES.filter((m) => want.has(m.key));
}
const POSES = [["front", "Front"], ["side", "Side"], ["back", "Back"]];
const urls = new Map();
let pose = "front";

export async function measurements() { return ((await kv.get("measurements")) || []).slice().sort((a, b) => a.date.localeCompare(b.date)); }
export const measureSeries = (list, key) => list.filter((m) => m[key] > 0).map((m) => ({ x: m.date, y: +m[key] }));

function photoUrl(p) {
  if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(new Blob([p.data], { type: p.type || "image/jpeg" })));
  return urls.get(p.id);
}

/** Downscale to ≤1280 px on the long side and re-encode as JPEG (a phone photo is 3–5 MB; this is ~200 KB). */
async function shrink(file, max = 1280) {
  const src = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file isn't an image this phone can read")); i.src = src; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").drawImage(img, 0, 0, w, h);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.82));
    return { data: await blob.arrayBuffer(), w, h, type: "image/jpeg" };
  } finally { URL.revokeObjectURL(src); }
}

export async function render(root) {
  const [list, pics] = await Promise.all([measurements(), photoDB.all()]);
  root.appendChild(backLink("Stats", "#stats"));
  root.appendChild(pageHead("Body", "Tape measurements and progress photos. Same spots, same time of day (mornings are best), every 2–4 weeks."));
  root.appendChild(logCard(root, list));
  root.appendChild(trendCard(list));
  root.appendChild(await photosSection(root, pics));
}
const repaint = (root) => { const y = window.scrollY; clear(root); render(root).then(() => window.scrollTo(0, y)); };

function logCard(root, list) {
  const last = list.at(-1) || {};
  const dateIn = el("input", { class: "text-input", type: "date", value: today(), "aria-label": "Date" });
  const spots = MEASURES.filter((m) => SPOTS[state.settings.program === "lift" ? "lift" : "run"].includes(m.key));
  const inputs = Object.fromEntries(spots.map((m) => [m.key, el("input", { class: "text-input mono", type: "number", inputmode: "decimal", step: "0.1",
    placeholder: last[m.key] ? String(last[m.key]) : "in", "aria-label": `${m.label} (inches)` })]));
  return section("Log measurements", el("div", { class: "card form" },
    el("label", { class: "field" }, el("span", { class: "field-label" }, "Date"), dateIn),
    el("div", { class: "grid2" }, spots.map((m) => el("label", { class: "field" }, el("span", { class: "field-label" }, `${m.label} (in)`), inputs[m.key],
      el("span", { class: "field-hint" }, m.hint)))),
    el("button", { class: "btn accent full", onclick: async () => {
      const rec = { date: dateIn.value || today() };
      for (const m of spots) { const v = parseFloat(String(inputs[m.key].value).replace(",", ".")); if (v > 3 && v < 90) rec[m.key] = round(v, 2); }
      if (Object.keys(rec).length < 2) { toast("Enter at least one measurement in inches"); return; }
      const all = (await kv.get("measurements")) || [];
      const i = all.findIndex((x) => x.date === rec.date);
      if (i >= 0) all[i] = { ...all[i], ...rec }; else all.push(rec);
      await kv.set("measurements", all); emit("data"); toast("Measurements saved"); repaint(root);
    } }, "Save")));
}

function trendCard(list) {
  if (!list.length) return emptyState("No measurements yet. The first set is your baseline; size shows here as it changes.");
  const shown = measuresFor(list);
  const rows = shown.map((m) => {
    const pts = measureSeries(list, m.key);
    const c90 = changeOver(pts, 90), all = pts.length > 1 ? pts.at(-1).y - pts[0].y : null;
    return { m, pts, c90, all };
  }).filter((r) => r.pts.length);
  const sign = (v) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmtNum(Math.abs(v), 2)}`);
  return chartCard("Measurements", `Inches. Change over 90 days and since ${fmtShort(list[0].date)}. ${state.settings.program === "lift"
    ? "A shrinking waist and lower belly while the hips hold is fat going and muscle staying." : "Waist rising faster than arms and chest means the gain is mostly fat."}`,
    el("div", { class: "lift-trends" }, rows.map((r) => el("div", { class: "lt-row" },
      el("span", { class: "lt-name" }, r.m.label), sparkline(r.pts.map((p) => p.y), { w: 84, h: 26 }),
      el("span", { class: "lt-val mono" }, fmtNum(r.pts.at(-1).y, 1)),
      el("span", { class: `lt-delta mono ${r.c90?.change > 0 ? "up" : r.c90?.change < 0 ? "down" : ""}` }, sign(r.c90?.change))))),
    { cols: ["Date", ...shown.map((m) => m.label)], rows: list.slice().reverse().map((x) => [fmtShort(x.date), ...shown.map((m) => (x[m.key] ? fmtNum(x[m.key], 2) : "—"))]) });
}

async function photosSection(root, pics) {
  const sec = section("Progress photos");
  sec.id = "photos";
  const poseSel = el("select", { class: "select", "aria-label": "Pose" }, POSES.map(([k, l]) => el("option", { value: k, selected: k === pose }, l)));
  const dateIn = el("input", { class: "text-input", type: "date", value: today(), "aria-label": "Photo date" });
  sec.appendChild(el("div", { class: "card" },
    el("p", { class: "muted small" }, "Same spot, same light, same distance. Photos stay on this phone (shrunk to about 200 KB each); they aren't in the CSV backup, so export them now and then."),
    el("div", { class: "row gap" }, dateIn, poseSel),
    el("div", { class: "btn-row" },
      el("button", { class: "btn accent", onclick: async () => {
        const f = await pickFile("image/*"); if (!f) return;
        try {
          const img = await shrink(f);
          await photoDB.put({ id: uid(), date: dateIn.value || today(), pose: poseSel.value, ...img, at: Date.now() });
          pose = poseSel.value; toast("Photo saved"); emit("data"); repaint(root);
        } catch (e) { toast(e.message || "Couldn't read that photo", 4000); }
      } }, icon("plus"), "Add photo"),
      pics.length ? el("button", { class: "btn outline", onclick: () => exportPhotos(pics) }, "Export photos") : null)));
  if (!pics.length) return sec;

  // Compare: two dates for one pose, side by side
  const ofPose = (p) => pics.filter((x) => x.pose === p).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  const cmp = el("div", { class: "card compare" });
  const paint = () => {
    clear(cmp);
    const list = ofPose(pose);
    cmp.appendChild(el("div", { class: "chips-row", role: "tablist", "aria-label": "Pose" }, POSES.map(([k, l]) =>
      el("button", { class: `chip ${k === pose ? "on" : ""}`, role: "tab", "aria-selected": String(k === pose), onclick: () => { pose = k; paint(); } }, `${l} · ${ofPose(k).length}`))));
    if (list.length < 1) { cmp.appendChild(el("p", { class: "muted small" }, "No photos for this pose yet.")); return; }
    const opt = (sel) => list.map((p, i) => el("option", { value: String(i), selected: i === sel }, `${fmtShort(p.date)}${list.filter((x) => x.date === p.date).length > 1 ? ` · ${i + 1}` : ""}`));
    let a = 0, b = list.length - 1;
    const imgs = el("div", { class: "compare-pair" });
    const draw = () => {
      clear(imgs);
      for (const [i, label] of [[a, "Before"], [b, "After"]]) {
        const p = list[i];
        imgs.appendChild(el("figure", { class: "compare-fig" }, el("img", { src: photoUrl(p), alt: `${label}: ${POSES.find(([k]) => k === p.pose)[1]} pose, ${fmtDay(p.date)}`, loading: "lazy" }),
          el("figcaption", { class: "muted small" }, `${label} · ${fmtShort(p.date)}`)));
      }
    };
    const selA = el("select", { class: "select", "aria-label": "Before", onchange: (e) => { a = +e.target.value; draw(); } }, opt(a));
    const selB = el("select", { class: "select", "aria-label": "After", onchange: (e) => { b = +e.target.value; draw(); } }, opt(b));
    cmp.appendChild(el("div", { class: "grid2" }, selA, selB));
    cmp.appendChild(imgs);
    draw();
  };
  paint();
  sec.appendChild(cmp);

  // Every photo, newest first; tap to view or delete
  const grid = el("div", { class: "photo-grid" });
  for (const p of pics.slice().sort((x, y) => y.date.localeCompare(x.date) || y.at - x.at)) {
    grid.appendChild(el("button", { class: "photo-thumb", "aria-label": `${p.pose} photo, ${fmtDay(p.date)}`, onclick: () => viewPhoto(root, p) },
      el("img", { src: photoUrl(p), alt: "", loading: "lazy" }), el("span", { class: "photo-tag" }, `${fmtShort(p.date)} · ${p.pose}`)));
  }
  sec.appendChild(el("div", { class: "card" }, grid));
  return sec;
}

function viewPhoto(root, p) {
  const sh = sheet(`${POSES.find(([k]) => k === p.pose)?.[1] || "Photo"} · ${fmtDay(p.date)}`, el("img", { class: "photo-full", src: photoUrl(p), alt: `${p.pose} photo, ${fmtDay(p.date)}` }), {
    actions: [{ label: "Delete", kind: "ghost danger", onClick: async () => {
      if (!(await confirmSheet("Delete this photo?", "It's removed from this phone. This can't be undone unless you exported it.", "Delete", "danger"))) return true;
      await photoDB.del(p.id); urls.delete(p.id); emit("data"); toast("Photo deleted"); repaint(root);
    } }, { label: "Done", kind: "accent" }],
  });
  return sh;
}

async function exportPhotos(pics) {
  const files = pics.map((p, i) => new File([p.data], `workout_photo_${p.date}_${p.pose}_${i + 1}.jpg`, { type: "image/jpeg" }));
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: "Progress photos" }); return; } catch (e) { if (e?.name === "AbortError") return; }
  }
  const zip = zipFiles(pics.map((p, i) => ({ name: `workout_photo_${p.date}_${p.pose}_${i + 1}.jpg`, data: new Uint8Array(p.data) })));
  const url = URL.createObjectURL(zip);
  const a = el("a", { href: url, download: `workout_photos_${today()}.zip` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast("Photos saved as a .zip");
}
