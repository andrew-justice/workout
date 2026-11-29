// health.js — Apple Health import.
//
// A home-screen web app can't read HealthKit, so an iOS Shortcut ("Health → Workout")
// gathers samples and copies plain text to the clipboard. The format is deliberately
// easy to build with one Shortcuts "Text" action — sections of one-value-per-line lists:
//
//   WTH1
//   #rhr.date      ← Health Samples › Start Date (ISO 8601), one per line
//   #rhr.value     ← Health Samples › Value, one per line (units after the number are fine)
//   #hrv.date / #hrv.value / #vo2.* / #weight.* / #bodyfat.* / #lean.*
//   #steps.date / #steps.value     (Find Health Samples grouped by Day)
//   #energy.date / #energy.value   (Active Energy, grouped by Day)
//   #sleep.start / #sleep.end / #sleep.value  (Sleep samples, not grouped)
//   optional #weight.unit etc. (Health Sample › Unit) so kg/lb is never guessed
//
// Everything is aggregated to one row per local calendar day.

import { localDate, addDays, median, mean } from "./util.js";
import { health as healthDB, kv } from "./db.js";

const METRICS = ["rhr", "hrv", "vo2", "weight", "bodyfat", "lean", "steps", "energy", "resp", "walkhr"];

/** Parse a date written by Shortcuts: ISO 8601 preferred; falls back to "Nov 28, 2026 at 6:51 AM". */
export function parseShortcutDate(raw) {
  if (!raw) return null;
  const s = String(raw).replace(/[  ]/g, " ").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    if (s.length === 10) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); }
    const d = new Date(s); return isNaN(d) ? null : d;
  }
  const m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})(?: at)?(?: (\d{1,2}):(\d{2})(?::(\d{2}))? ?([AaPp][Mm])?)?/);
  if (m) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const mon = months.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mon < 0) return null;
    let h = m[4] ? +m[4] : 12; const min = m[5] ? +m[5] : 0;
    if (m[7]) { const pm = /p/i.test(m[7]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    return new Date(+m[3], mon, +m[2], h, min, m[6] ? +m[6] : 0);
  }
  const d = new Date(s); return isNaN(d) ? null : d;
}

export function parseNumber(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/[  ]/g, " ").trim();
  const m = s.replace(/,(?=\d{3}\b)/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

/** → { lists: {"rhr.date": [...], ...}, sectionsFound } */
export function parseWTH(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  if (!lines.some((l) => l.trim().toUpperCase() === "WTH1")) throw new Error("This isn't a Health export (missing WTH1 header).");
  const lists = {};
  let cur = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.toUpperCase() === "WTH1") continue;
    const h = line.match(/^#\s*([a-z0-9]+)\.([a-z]+)\s*$/i);
    if (h) { cur = `${h[1].toLowerCase()}.${h[2].toLowerCase()}`; lists[cur] = []; continue; }
    if (cur) lists[cur].push(line);
  }
  return lists;
}

/** Turn parsed lists into daily rows. */
export function aggregate(lists) {
  const byDay = new Map();
  const row = (d) => { if (!byDay.has(d)) byDay.set(d, { date: d }); return byDay.get(d); };
  const notes = [];

  const pairs = (key) => {
    const ds = lists[`${key}.date`] || [], vs = lists[`${key}.value`] || [], us = lists[`${key}.unit`] || [];
    if (ds.length !== vs.length && (ds.length || vs.length)) notes.push(`${key}: ${ds.length} dates vs ${vs.length} values; matched the first ${Math.min(ds.length, vs.length)}.`);
    const out = [];
    for (let i = 0; i < Math.min(ds.length, vs.length); i++) {
      const t = parseShortcutDate(ds[i]); const v = parseNumber(vs[i]);
      // An optional "#key.unit" list (Health Sample › Unit) disambiguates kg vs lb.
      if (t && v != null) out.push({ t, v, raw: us[i] ? `${vs[i]} ${us[i]}` : vs[i] });
    }
    return out;
  };

  const perDay = (key, how, transform = (v) => v) => {
    const groups = new Map();
    for (const { t, v, raw } of pairs(key)) {
      const d = localDate(t);
      const val = transform(v, raw);
      if (val == null || !isFinite(val)) continue;
      if (!groups.has(d)) groups.set(d, []);
      groups.get(d).push({ t, val });
    }
    for (const [d, arr] of groups) {
      const vals = arr.map((a) => a.val);
      let out;
      if (how === "sum") out = vals.reduce((a, b) => a + b, 0);
      else if (how === "last") out = arr.sort((a, b) => a.t - b.t).at(-1).val;
      else if (how === "median") out = median(vals);
      else out = mean(vals);
      row(d)[key] = Math.round(out * 10) / 10;
    }
  };

  perDay("rhr", "mean");
  perDay("hrv", "mean");
  perDay("vo2", "last");
  perDay("resp", "mean");
  perDay("walkhr", "mean");
  perDay("weight", "last", (v, raw) => (/kg/i.test(raw) ? v * 2.20462 : v));
  perDay("lean", "last", (v, raw) => (/kg/i.test(raw) ? v * 2.20462 : v));
  perDay("bodyfat", "last", (v, raw) => (v <= 1 && !/%/.test(raw) ? v * 100 : v));
  perDay("steps", "sum");
  perDay("energy", "sum");

  // Sleep: chain samples into sessions (gaps under 2 h), and credit each session to the day it ended,
  // so the 11 pm segments count for the next morning. Stage samples win over a generic "Asleep".
  const ss = lists["sleep.start"] || [], se = lists["sleep.end"] || [], sv = lists["sleep.value"] || [];
  const samples = [];
  for (let i = 0; i < Math.min(ss.length, se.length, sv.length); i++) {
    const a = parseShortcutDate(ss[i]), b = parseShortcutDate(se[i]);
    if (!a || !b || b <= a || (b - a) / 60000 > 16 * 60) continue;
    const v = sv[i].toLowerCase();
    const stage = /deep/.test(v) ? "deep" : /rem/.test(v) ? "rem" : /core|light/.test(v) ? "core" : /awake/.test(v) ? "awake"
      : /in ?bed/.test(v) ? "inbed" : /asleep|sleep/.test(v) ? "asleep" : null;
    if (stage) samples.push({ a, b, stage, minutes: (b - a) / 60000 });
  }
  samples.sort((x, y) => x.a - y.a);
  const sessions = [];
  for (const smp of samples) {
    const cur = sessions.at(-1);
    if (cur && smp.a - cur.end <= 2 * 3600 * 1000) { cur.items.push(smp); if (smp.b > cur.end) cur.end = smp.b; }
    else sessions.push({ start: smp.a, end: smp.b, items: [smp] });
  }
  const nights = new Map();
  for (const sess of sessions) {
    const night = localDate(sess.end);
    if (!nights.has(night)) nights.set(night, { deep: 0, rem: 0, core: 0, awake: 0, inbed: 0, asleep: 0 });
    const n = nights.get(night);
    for (const smp of sess.items) n[smp.stage] += smp.minutes;
  }
  for (const [d, n] of nights) {
    const staged = n.deep + n.rem + n.core;
    const asleep = staged > 0 ? staged : n.asleep;
    if (asleep <= 0) continue;
    Object.assign(row(d), {
      sleepMin: Math.round(asleep), deepMin: Math.round(n.deep), remMin: Math.round(n.rem), coreMin: Math.round(n.core),
      awakeMin: Math.round(n.awake),
    });
  }
  return { days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)), notes };
}

/** Import text (clipboard or file). Merges into stored days metric-by-metric. */
export async function importHealthText(text) {
  const lists = parseWTH(text);
  const { days, notes } = aggregate(lists);
  if (!days.length) throw new Error("No Health samples found in that text.");
  const existing = new Map((await healthDB.all()).map((r) => [r.date, r]));
  const merged = days.map((d) => ({ ...(existing.get(d.date) || {}), ...d, importedAt: Date.now() }));
  await healthDB.bulkPut(merged);
  const meta = { at: Date.now(), days: days.length, from: days[0].date, to: days.at(-1).date,
    metrics: METRICS.filter((m) => days.some((d) => d[m] != null)).concat(days.some((d) => d.sleepMin) ? ["sleep"] : []), notes };
  await kv.set("healthMeta", meta);
  return meta;
}

export async function healthDays() {
  return (await healthDB.all()).sort((a, b) => a.date.localeCompare(b.date));
}

/** Latest non-null value of a metric on or before `date` (within `maxAge` days). */
export function latest(days, key, date = localDate(), maxAge = 3650) {
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (d.date > date) continue;
    if (d[key] != null) return addDays(d.date, maxAge) >= date ? d : null;
  }
  return null;
}

/** Text a person can paste to try the import without the Shortcut (used by tests and the demo button). */
export function sampleText() {
  const out = ["WTH1"];
  const base = new Date(); base.setHours(6, 30, 0, 0);
  const iso = (d) => d.toISOString();
  const dates = [], rhr = [], hrv = [], steps = [];
  for (let i = 20; i >= 0; i--) { const d = new Date(base); d.setDate(d.getDate() - i); dates.push(iso(d)); rhr.push(52 + (i % 4)); hrv.push(44 + (i % 6)); steps.push(6500 + i * 90); }
  out.push("#rhr.date", ...dates, "#rhr.value", ...rhr.map((v) => `${v} count/min`));
  out.push("#hrv.date", ...dates, "#hrv.value", ...hrv.map((v) => `${v} ms`));
  out.push("#steps.date", ...dates, "#steps.value", ...steps.map(String));
  return out.join("\n");
}
