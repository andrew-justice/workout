// sleep.js — a sleep score, how much sleep you need, and a bedtime for tonight, from the Health import's
// nights (asleep minutes, stages, awake time, bed and wake times; each night belongs to the day you woke).
//
//   need    your baseline (Settings, 8 h to start) + 4 min per strain point over 10 the day before (≤45)
//           + a quarter of the last three nights' shortfall (≤45)
//   score   hours against need 50% · efficiency (asleep ÷ time in bed, 80% → 0, 95% → full) 15%
//           · consistency (bed + wake vs the 4 nights before, 2 h off → 0) 20% · deep + REM share (40% → full) 15%
//           85+ is optimal, 70–84 enough, under 70 short
import { addDays, localDate, mean, median, clamp, sum, weekday } from "./util.js";

const LATENCY = 15; // minutes to fall asleep
export const hm = (min) => (min == null ? "—" : `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`);
export const minsOfDay = (ms) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
/** Bedtime as minutes from midnight, negative before it (10:50 PM → −70), so nights line up. */
export const bedClock = (ms) => { const m = minsOfDay(ms); return m >= 12 * 60 ? m - 1440 : m; };
/** "10:50 PM" for minutes from midnight (negative = the evening before). */
export function clockText(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Extra sleep after a hard day: 4 minutes per strain point over 10, up to 45. */
export const strainNeed = (strain) => clamp(Math.round(((strain ?? 0) - 10) * 4), 0, 45);

function scoreNight(r, need, byDate) {
  const slept = r.sleepMin, parts = [];
  parts.push({ key: "hours", label: "Hours", w: 0.5, score: clamp(slept / need, 0, 1) * 100, detail: `${hm(slept)} of ${hm(need)}` });
  const span = r.bedAt && r.wakeAt ? (r.wakeAt - r.bedAt) / 60000 : r.awakeMin != null ? slept + r.awakeMin : null;
  if (span > 0) {
    const eff = clamp(slept / span, 0, 1);
    parts.push({ key: "eff", label: "Efficiency", w: 0.15, score: clamp((eff - 0.8) / 0.15, 0, 1) * 100, detail: `${Math.round(eff * 100)}% asleep in bed` });
  }
  if (r.bedAt && r.wakeAt) {
    const prev = [1, 2, 3, 4].map((k) => byDate.get(addDays(r.date, -k))).filter((x) => x?.bedAt && x?.wakeAt);
    if (prev.length >= 2) {
      const off = Math.abs(bedClock(r.bedAt) - mean(prev.map((x) => bedClock(x.bedAt)))) + Math.abs(minsOfDay(r.wakeAt) - mean(prev.map((x) => minsOfDay(x.wakeAt))));
      parts.push({ key: "cons", label: "Consistency", w: 0.2, score: clamp(1 - off / 120, 0, 1) * 100, detail: `${Math.round(off)} min off your usual` });
    }
  }
  if (r.deepMin != null && r.remMin != null && r.deepMin + r.remMin > 0) {
    const share = (r.deepMin + r.remMin) / slept;
    parts.push({ key: "rest", label: "Deep + REM", w: 0.15, score: clamp(share / 0.4, 0, 1) * 100, detail: `${Math.round(share * 100)}% of sleep` });
  }
  const score = Math.round(sum(parts.map((p) => p.score * p.w)) / sum(parts.map((p) => p.w)));
  for (const p of parts) p.score = Math.round(p.score);
  return {
    slept, score, parts, level: score >= 85 ? "good" : score >= 70 ? "warn" : "bad",
    bed: r.bedAt ? bedClock(r.bedAt) : null, wake: r.wakeAt ? minsOfDay(r.wakeAt) : null,
    deep: r.deepMin ?? null, rem: r.remMin ?? null, core: r.coreMin ?? null, awake: r.awakeMin ?? null,
  };
}

/** Night by night from `from` to `to` (the dates you woke): need, debt, score and parts. strainOn(date) → 0–21. */
export function sleepNights(days, strainOn, settings, from, to) {
  const base = +settings.sleepNeed || 480;
  const byDate = new Map(days.map((d) => [d.date, d]));
  const needs = new Map(), out = [];
  for (let d = addDays(from, -10); d <= to; d = addDays(d, 1)) {
    const short = [1, 2, 3].map((k) => { const p = addDays(d, -k), r = byDate.get(p), n = needs.get(p); return r?.sleepMin != null && n ? Math.max(0, n - r.sleepMin) : 0; });
    const debt = Math.min(45, Math.round(sum(short) / 4));
    const need = base + strainNeed(strainOn(addDays(d, -1))) + debt;
    needs.set(d, need);
    const r = byDate.get(d);
    if (d >= from && r?.sleepMin) out.push({ date: d, need, debt, ...scoreNight({ ...r, date: d }, need, byDate) });
  }
  return out;
}

/**
 * Tonight's bedtime: tomorrow's wake (your usual wake for that kind of day, or 30 minutes before a planned
 * morning run if that's earlier) minus tonight's need and 15 minutes to fall asleep.
 */
export function bedtimePlan(days, nights, strainToday, settings, { date = localDate(), runStart = null } = {}) {
  const tomorrow = addDays(date, 1), weekend = weekday(tomorrow) >= 5;
  const wakes = days.filter((d) => d.wakeAt && d.date > addDays(date, -21) && d.date <= date && (weekday(d.date) >= 5) === weekend).map((d) => minsOfDay(d.wakeAt));
  let wake = Math.round((wakes.length >= 3 ? median(wakes) : weekend ? 420 : 360) / 5) * 5, forRun = false;
  if (runStart != null && runStart - 30 < wake) { wake = Math.floor((runStart - 30) / 5) * 5; forRun = true; }
  const last = nights.filter((n) => n.date > addDays(date, -3) && n.date <= date);
  const debt = Math.min(45, Math.round(sum(last.map((n) => Math.max(0, n.need - n.slept))) / 4));
  const extra = strainNeed(strainToday);
  const need = (+settings.sleepNeed || 480) + extra + debt;
  const bed = Math.floor((wake - need - LATENCY) / 5) * 5;
  return { wake, bed, need, debt, extra, forRun };
}
