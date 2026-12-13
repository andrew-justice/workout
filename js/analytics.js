// analytics.js — every number the app shows is computed here, from local data only.
import { addDays, weekStart, weekday, localDate, daysBetween, median, mean, sd, sum, mi, ft, round, groupBy, paceFromSpeed, pace, fmtDur, M_PER_MI } from "./util.js";
import { canon, classify, isWarmup, isTimed, GROUPS, focusGroups } from "./library.js";
import { RUN_SPORTS } from "./strava.js";
import { parseRepRange } from "./plans/lift-plans.js";
import { nextUp, nextDown, snap, EQUIP_LABEL } from "./equipment.js";

// ════════════════════════════ strength ════════════════════════════
/** Weight × reps; holds and carries log seconds, so they add no volume. */
export const setVolume = (s, name = s.exercise) => (isTimed(name) ? 0 : (+s.weight || 0) * (+s.reps || 0));
export function e1rm(weight, reps) {
  const w = +weight, r = +reps;
  if (!w || !r || r < 1 || r > 12) return 0;
  return w * (1 + r / 30);
}
export const workingSets = (sets) => sets.filter((s) => !isWarmup(s.exercise) && (+s.reps > 0 || +s.weight > 0));

/** Lift sessions grouped by date+workout name. */
export function liftSessions(sets) {
  const g = groupBy(workingSets(sets), (s) => `${s.date}|${s.workoutName || ""}`);
  return [...g.entries()].map(([k, arr]) => {
    const [date, name] = k.split("|");
    return { date, name: name || "Session", sets: arr, volume: sum(arr.map((s) => setVolume(s))),
      exercises: [...new Set(arr.map((s) => s.exercise))] };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

/** Hard sets per muscle group in [from, to]. Primary = 1 set, secondary = 0.5. */
export function muscleSets(sets, from, to) {
  const out = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  for (const s of workingSets(sets)) {
    if (s.date < from || s.date > to) continue;
    if (s.rpe != null && s.rpe !== "" && +s.rpe < 6) continue; // obvious warm-up/back-off sets
    const { primary, secondary } = classify(s.exercise);
    if (out[primary] != null) out[primary] += 1;
    for (const g of secondary) if (out[g] != null) out[g] += 0.5;
  }
  return out;
}

/** Sets a planned day will add per muscle (for "after Upper B you'll be at …"). */
export function plannedMuscleSets(dayItems, setsOverride) {
  const out = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  for (const it of dayItems || []) {
    if (isWarmup(it.exercise)) continue;
    const planned = parseInt(it.targetSets, 10) || 0;
    const n = setsOverride ? Math.min(planned || setsOverride, setsOverride) : planned;
    const { primary, secondary } = classify(it.exercise);
    if (out[primary] != null) out[primary] += n;
    for (const g of secondary) if (out[g] != null) out[g] += n * 0.5;
  }
  return out;
}

/** Per-date history for one exercise (canonical name), newest last. */
export function exerciseHistory(sets, name) {
  const key = canon(name);
  const mine = sets.filter((s) => canon(s.exercise) === key && (+s.reps > 0));
  const byDate = groupBy(mine, (s) => s.date);
  return [...byDate.entries()].map(([date, arr]) => {
    arr.sort((a, b) => (a.setNum || 0) - (b.setNum || 0));
    const top = arr.reduce((best, s) => (e1rm(s.weight, s.reps) > e1rm(best.weight, best.reps) ? s : best), arr[0]);
    return { date, sets: arr, top, e1rm: Math.max(...arr.map((s) => e1rm(s.weight, s.reps))), volume: sum(arr.map((s) => setVolume(s))) };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** Bests per canonical exercise: e1RM and max reps at each weight. */
export function computeBests(sets, snapshot) {
  const bests = new Map();
  const get = (n) => { const k = canon(n); if (!bests.has(k)) bests.set(k, { e1rm: 0, repsAt: new Map() }); return bests.get(k); };
  for (const pr of snapshot?.allTimePRs || []) { const b = get(pr.exercise); b.e1rm = Math.max(b.e1rm, +pr.e1rm || 0); }
  for (const s of sets) {
    if (isWarmup(s.exercise) || !(+s.reps > 0)) continue;
    const b = get(s.exercise);
    b.e1rm = Math.max(b.e1rm, e1rm(s.weight, s.reps));
    const w = +s.weight || 0;
    b.repsAt.set(w, Math.max(b.repsAt.get(w) || 0, +s.reps));
  }
  return bests;
}

/** Is this set a PR vs bests (computed before it was logged)? → null | "e1RM" | "reps" */
export function prKind(bests, name, weight, reps) {
  const b = bests.get(canon(name));
  if (!b) return null;
  const e = e1rm(weight, reps);
  if (e > 0 && b.e1rm > 0 && e > b.e1rm + 0.05) return "e1RM";
  let bestReps = 0;
  for (const [w, r] of b.repsAt) if (w >= +weight) bestReps = Math.max(bestReps, r);
  if (bestReps > 0 && +reps > bestReps && +weight > 0) return "reps";
  return null;
}

/**
 * Double progression: what to do next time for a plan item, given history.
 * opts.equip ("db" | "bb" | "kb") keeps every weight on a setting the gear has, and turns "add weight"
 * into a rep/tempo target once the gear tops out; opts.deload asks for a ~10% lighter reset week.
 */
/**
 * Today's target for one exercise from its history. `equip` snaps weights to what the gear can be set to,
 * `deload` gives a stalled lift its lighter reset week, and `ready` ("easy" | "recover") holds or lightens
 * the weight on a low-readiness day.
 */
export function nextTarget(item, history, inc = 5, { equip = null, deload = false, ready = null } = {}) {
  const range = parseRepRange(item.targetReps);
  const last = history.at(-1);
  const planned = item.targetWeight;
  if (!last) return { text: /^bw$/i.test(String(planned || "").trim()) ? `Body weight × ${item.targetReps}` : planned ? `Start at ${planned} × ${item.targetReps}` : `Find a weight for ${item.targetReps}`, weight: planned || "" };
  const working = last.sets.filter((s) => +s.reps > 0);
  if (range.unit !== "reps" || range.lo == null) {
    const totalReps = sum(working.map((s) => +s.reps));
    return { text: `Beat last time: ${working.map((s) => s.reps).join(" / ")} (${totalReps} total)`, weight: last.top.weight };
  }
  const weights = working.map((s) => +s.weight || 0);
  const w = median(weights) || 0;
  const up = (x) => (equip ? nextUp(x, equip) : x + inc);
  const down = (x) => (equip ? nextDown(x, equip) ?? x : Math.max(0, x - inc));
  const rangeTxt = `${range.lo}–${range.hi}`;
  if (deload && w > 0) {
    let dw = equip ? snap(w * 0.9, equip) : Math.round((w * 0.9) / inc) * inc;
    if (!(dw < w)) dw = down(w);
    return { text: `Reset week: ${dw} × ${rangeTxt}, about 10% lighter. Stalled lifts move again after a lighter week — build back from here`, weight: dw, deload: true };
  }
  const atW = working.filter((s) => (+s.weight || 0) >= w);
  const allTop = atW.length >= Math.min(working.length, parseInt(item.targetSets, 10) || working.length) && atW.every((s) => +s.reps >= range.hi);
  const anyLow = working.some((s) => +s.reps < range.lo);
  const rpes = working.map((s) => +s.rpe).filter((x) => x > 0);
  const hardest = rpes.length ? Math.max(...rpes) : null;
  const repsTxt = working.map((s) => s.reps).join("/");
  if (ready === "recover" && w > 0) {
    let rw = equip ? snap(w * 0.9, equip) : Math.round((w * 0.9) / inc) * inc;
    if (!(rw < w)) rw = down(w);
    return { text: `Recovery day: ${rw} × ${rangeTxt}, about 10% lighter. Stop 3 reps short of failure`, weight: rw, ready: true };
  }
  if (ready === "easy" && w > 0) {
    const hw = anyLow && hardest != null && hardest >= 9.5 ? down(w) : w;
    return { text: `Go-easy day: ${hw} × ${rangeTxt}. Match last time (${repsTxt}) with 2 reps in reserve; add weight next session`, weight: hw, ready: true };
  }
  if (!w) { // body weight: harder by tempo and range, not load
    if (allTop && (hardest == null || hardest <= 9.5)) return { text: `Top of the range (${repsTxt}). Make it harder: lower over 3 seconds and pause a second at the hardest point`, weight: last.top.weight, up: true };
    if (anyLow && hardest != null && hardest >= 9.5) return { text: `Below ${range.lo} at RPE ${hardest} (${repsTxt}). Use an easier version (bend the knees, shorter range) and own ${rangeTxt}`, weight: last.top.weight };
    return { text: `Beat ${repsTxt}: add a rep where you can`, weight: last.top.weight };
  }
  if (allTop && (hardest == null || hardest <= 9.5)) {
    const nw = w ? up(w) : w;
    if (w && nw == null) return { text: `Top of the range at ${w}, the most your ${EQUIP_LABEL[equip]} go. Keep ${w}: push past ${range.hi} reps, lower over 3–4 s, or pause a second in the stretch`, weight: w, cap: true };
    const jump = w ? (nw - w) / w : 0;
    if (jump >= 0.2 && range.hi < 20) return { text: `Hit ${range.hi}s at ${w} (${repsTxt}). Go to ${nw} × ${range.lo}+, or stay and push to ${range.hi + 3}`, weight: nw, up: true };
    return { text: `Hit the top of the range at ${w} (${repsTxt}). Go up to ${nw} × ${rangeTxt}`, weight: nw, up: true };
  }
  if (anyLow && hardest != null && hardest >= 9.5) return { text: `Below ${range.lo} at RPE ${hardest} (${repsTxt}). Drop to ${down(w)} and own the range`, weight: down(w) };
  return { text: `Stay at ${w}: beat ${repsTxt} — add a rep where you can`, weight: w };
}

// ════════════════════════════ cardio ════════════════════════════
export const isRun = (a) => RUN_SPORTS.has(a.sport);
export const isErg = (a) => ["Rowing", "VirtualRide", "Ride", "VirtualRow"].includes(a.sport) || /bikeerg|rowerg|\brow\b|erg/i.test(a.name || "");
export const isWalk = (a) => a.sport === "Walk" || a.sport === "Hike";
export const isLiftAct = (a) => ["WeightTraining", "Crossfit"].includes(a.sport);
export const isMobility = (a) => ["Yoga", "Pilates"].includes(a.sport) || /fitness\+ (yoga|pilates)/i.test(a.name || "");

export function categorize(a) {
  if (isRun(a)) return "run";
  if (isErg(a) && !isWalk(a)) return "erg";
  if (isWalk(a)) return "walk";
  if (isLiftAct(a)) return "lift";
  if (isMobility(a)) return "mobility";
  return "other";
}

/** Weekly roll-up, oldest → newest. */
export function weekly(acts, sets, nWeeks, endIso = localDate()) {
  const end = weekStart(endIso);
  const weeks = [];
  for (let i = nWeeks - 1; i >= 0; i--) weeks.push(addDays(end, -7 * i));
  const rows = weeks.map((w) => ({ week: w, miles: 0, runMin: 0, runs: 0, longestMin: 0, ergMin: 0, walkMi: 0, liftDays: 0, sufferRun: 0, easyHrRuns: 0, hrRuns: 0 }));
  const idx = new Map(weeks.map((w, i) => [w, i]));
  for (const a of acts) {
    const i = idx.get(weekStart(a.date));
    if (i == null) continue;
    const r = rows[i];
    const c = categorize(a);
    if (c === "run") {
      r.miles += mi(a.distance); r.runMin += a.moving / 60; r.runs++; r.longestMin = Math.max(r.longestMin, a.moving / 60);
      r.sufferRun += a.suffer || 0;
    } else if (c === "erg") r.ergMin += a.moving / 60;
    else if (c === "walk") r.walkMi += mi(a.distance);
  }
  const liftDates = new Set([...workingSets(sets).map((s) => s.date), ...acts.filter(isLiftAct).map((a) => a.date)]);
  for (const d of liftDates) { const i = idx.get(weekStart(d)); if (i != null) rows[i].liftDays++; }
  for (const r of rows) { r.miles = round(r.miles, 1); r.runMin = Math.round(r.runMin); r.ergMin = Math.round(r.ergMin); r.longestMin = Math.round(r.longestMin); }
  return rows;
}

// ── run analysis from streams ────────────────────────────────────
// Minetti et al. (2002): energy cost of running vs gradient (J/kg/m); flat ≈ 3.6.
export function minetti(g) {
  const x = Math.max(-0.45, Math.min(0.45, g));
  return 155.4 * x ** 5 - 30.4 * x ** 4 - 43.3 * x ** 3 + 46.3 * x ** 2 + 19.5 * x + 3.6;
}

export function zoneEdges(settings) {
  const cap = settings.easyCap, tl = settings.thrLo, th = settings.thrHi;
  return [
    { key: "easy", label: `Easy ≤${cap}`, lo: 0, hi: cap },
    { key: "steady", label: `Steady ${cap + 1}–${tl - 1}`, lo: cap + 1, hi: tl - 1 },
    { key: "thr", label: `Threshold ${tl}–${th}`, lo: tl, hi: th },
    { key: "hard", label: `Hard >${th}`, lo: th + 1, hi: 999 },
  ];
}

/** Seconds in each HR zone (moving time only). */
export function hrZones(st, settings) {
  const zones = zoneEdges(settings).map((z) => ({ ...z, sec: 0 }));
  if (!st?.hr || !st?.t) return null;
  for (let i = 1; i < st.t.length; i++) {
    const dt = st.t[i] - st.t[i - 1];
    if (dt <= 0 || dt > 30) continue;
    if (st.moving && st.moving[i] === false) continue;
    const h = st.hr[i];
    const z = zones.find((z) => h >= z.lo && h <= z.hi) || zones[zones.length - 1];
    z.sec += dt;
  }
  return zones;
}

/** Per-mile splits from streams: time, pace, grade-adjusted pace, HR, climb. */
export function streamSplits(st) {
  if (!st?.d || !st?.t) return [];
  const out = [];
  let startI = 0, nextMark = M_PER_MI;
  const seg = (a, b, last) => {
    const dist = st.d[b] - st.d[a], time = st.t[b] - st.t[a];
    let hrSum = 0, hrW = 0, gain = 0, loss = 0, eq = 0;
    for (let i = a + 1; i <= b; i++) {
      const dt = st.t[i] - st.t[i - 1], dd = st.d[i] - st.d[i - 1];
      if (st.hr) { hrSum += st.hr[i] * dt; hrW += dt; }
      if (st.alt) { const dz = st.alt[i] - st.alt[i - 1]; dz > 0 ? (gain += dz) : (loss -= dz); }
      const g = dd > 0.5 && st.alt ? (st.alt[i] - st.alt[i - 1]) / dd : 0;
      eq += dt * minetti(0) / minetti(g);
    }
    return { n: out.length + 1, dist, time, pace: time / (dist / M_PER_MI), gap: eq / (dist / M_PER_MI), hr: hrW ? hrSum / hrW : null, gainFt: ft(gain), lossFt: ft(loss), partial: last };
  };
  for (let i = 1; i < st.d.length; i++) {
    if (st.d[i] >= nextMark) { out.push(seg(startI, i, false)); startI = i; nextMark += M_PER_MI; }
  }
  const last = st.d.length - 1;
  if (last > startI && st.d[last] - st.d[startI] > 160) out.push(seg(startI, last, true));
  return out;
}

/** Aerobic decoupling (grade-adjusted pace:HR), first vs second half after a 10-min warm-up. % > 0 = drift. */
export function decoupling(st) {
  if (!st?.hr || !st?.d || !st?.t) return null;
  const t0 = 600, tEnd = st.t.at(-1);
  if (tEnd - t0 < 1800) return null;
  const mid = (t0 + tEnd) / 2;
  const ef = (a, b) => {
    let eqDist = 0, hrSum = 0, time = 0;
    for (let i = 1; i < st.t.length; i++) {
      if (st.t[i] <= a || st.t[i] > b) continue;
      const dt = st.t[i] - st.t[i - 1], dd = st.d[i] - st.d[i - 1];
      if (dt <= 0 || dt > 30) continue;
      const g = dd > 0.5 && st.alt ? (st.alt[i] - st.alt[i - 1]) / dd : 0;
      eqDist += dd * minetti(g) / minetti(0);
      hrSum += st.hr[i] * dt; time += dt;
    }
    return time ? (eqDist / time) / (hrSum / time) : null;
  };
  const e1 = ef(t0, mid), e2 = ef(mid, tEnd);
  return e1 && e2 ? round(((e1 - e2) / e1) * 100, 1) : null;
}

/** Verdict against what was prescribed. planned may be null (unplanned run). */
export function analyzeRun(act, st, planned, settings) {
  const cap = settings.easyCap;
  const zones = hrZones(st, settings);
  const movingSec = zones ? sum(zones.map((z) => z.sec)) : act.moving;
  const overSec = zones ? sum(zones.filter((z) => z.key !== "easy").map((z) => z.sec)) : null;
  const pctOver = zones && movingSec ? Math.round((overSec / movingSec) * 100) : null;
  const drift = decoupling(st);
  const splits = st ? streamSplits(st) : [];
  const type = planned?.type || guessType(act, settings);
  const lines = [];
  let grade = "—", title = "";
  const min = Math.round(act.moving / 60);

  if (["easy", "long", "rw", "check"].includes(type)) {
    if (pctOver == null) {
      const ok = act.avgHr != null && act.avgHr <= cap;
      grade = act.avgHr == null ? "—" : ok ? "A" : act.avgHr <= cap + 6 ? "B" : "C";
      title = act.avgHr == null ? "No heart rate on this one" : ok ? "Easy, by average HR" : `Average HR ${Math.round(act.avgHr)} — over the ${cap} cap`;
    } else if (pctOver < 10) { grade = "A"; title = "Easy done right"; lines.push(`${100 - pctOver}% of the run at or under ${cap}.`); }
    else if (pctOver < 25) { grade = "B"; title = "Mostly easy"; lines.push(`${pctOver}% of the run was over ${cap}. Walk sooner on the climbs.`); }
    else { grade = "C"; title = "This turned into a moderate run"; lines.push(`${pctOver}% of the run was over ${cap}. Easy days are what make the hard days work: set the watch alert to ${cap} and walk when it buzzes.`); }
    if (type === "long" && planned?.run) {
      const target = planned.run - 3;
      if (min < target * 0.85) lines.push(`${min} min vs ${target} prescribed.`);
      else if (min > target * 1.15) lines.push(`${min} min — ${min - target} over the ${target} prescribed. Fine once; don't make it the trend.`);
      else lines.push(`${min} min, right on the ${target} prescribed.`);
    }
    if (drift != null) lines.push(drift < 5 ? `HR drift ${drift}%: aerobically solid.` : drift < 10 ? `HR drift ${drift}%: some fade late.` : `HR drift ${drift}%: big fade — fueling, heat, or the start wasn't easy enough.`);
  } else if (type === "threshold") {
    const z = zones ? Object.fromEntries(zones.map((x) => [x.key, Math.round(x.sec / 60)])) : null;
    grade = "B"; title = "Threshold session";
    if (z) {
      lines.push(`${z.thr} min in the threshold band (${settings.thrLo}–${settings.thrHi}), ${z.hard} min above it.`);
      if (z.hard > z.thr) { grade = "C"; title = "Ran it too hot"; lines.push("Threshold is comfortably hard — 3–4 word sentences. Most of the work should sit inside the band."); }
      else if (z.thr >= (planned?.run || 20) * 0.4) { grade = "A"; title = "Threshold on target"; }
    }
  } else if (["quick", "fartlek", "hills", "kpace", "racepace", "longhills"].includes(type)) {
    grade = "B"; title = "Quality session";
    const laps = (act.laps || []).filter((l) => l.moving > 15);
    if (laps.length >= 4) {
      const work = laps.filter((l) => l.avgSpeed > median(laps.map((x) => x.avgSpeed)));
      if (work.length >= 2) {
        const hrs = work.map((l) => l.maxHr).filter(Boolean);
        lines.push(`${work.length} faster laps · peak HR ${hrs.length ? `${Math.min(...hrs)}–${Math.max(...hrs)}` : "—"}.`);
        const first = work[0].avgSpeed, rest = mean(work.slice(1).map((l) => l.avgSpeed));
        if (first > rest * 1.03) lines.push("Rep 1 was your fastest — it should be the slowest. Start controlled.");
        else { grade = "A"; title = "Quality session, well paced"; lines.push("Rep 1 controlled, the rest built from it. That's the pattern."); }
      }
    } else if (zones) {
      const hard = Math.round((zones[2].sec + zones[3].sec) / 60);
      lines.push(`${hard} min at threshold or harder. Use the watch's custom workout so each rep gets its own lap.`);
    }
  } else if (type === "race") {
    grade = "★"; title = "Race";
    if (splits.length >= 2) {
      const full = splits.filter((s) => !s.partial);
      if (full.length >= 2) {
        const h = Math.floor(full.length / 2);
        const a = mean(full.slice(0, h).map((s) => s.pace)), b = mean(full.slice(h).map((s) => s.pace));
        lines.push(b < a ? `Negative split: the second half was ${pace(a - b)}/mi faster than the first.` : `Faded ${pace(b - a)}/mi in the second half — start a touch slower next time.`);
      }
    }
    const km = act.distance / 1000, target = settings.raceKm || 12;
    if (settings.program !== "lift" && km >= 4.8 && km <= 10.6 && act.moving > 0 && Math.abs(km - target) > 1) {
      const std = km < 7 ? 5 : 10;
      const eff = (act.bestEfforts || []).find((b) => b.name.toLowerCase() === `${std}k`);
      const t = eff ? eff.time : act.moving * (std / km);
      lines.push(`Projects to ${fmtDur(riegel(t, std, target) + (settings.hillPenaltySec ?? 60))} for ${settings.raceName || `${target} km`}.`);
    }
    if (act.avgHr) lines.push(`Average HR ${Math.round(act.avgHr)}${act.maxHr ? `, max ${Math.round(act.maxHr)}` : ""}.`);
    if (act.maxHr && act.maxHr > (settings.maxHR || 0)) lines.push(`Max HR ${act.maxHr} is above your setting (${settings.maxHR}). Update it in Settings.`);
  } else {
    title = pctOver == null ? "Run" : pctOver < 15 ? "Easy run" : pctOver < 45 ? "Moderate run" : "Hard run";
    if (pctOver != null) lines.push(`${pctOver}% over ${cap}.`);
  }
  return { type, zones, pctOver, drift, splits, grade, title, lines };
}

function guessType(act, settings) {
  if (act.workoutType === 1) return "race";
  if (act.avgHr && act.avgHr > settings.thrLo) return "hard";
  return act.moving > 50 * 60 ? "long" : "easy";
}

// ════════════════════════════ plan adherence ════════════════════════════
export function completion(session, dayActs, daySets, checks) {
  if (checks && checks[session.id] != null) return checks[session.id] ? "done" : "skipped";
  const k = session.kind;
  if (k === "run" || k === "race") {
    const runs = dayActs.filter(isRun);
    if (runs.length) return "done";
  } else if (k === "lift") {
    if (workingSets(daySets).length || dayActs.some(isLiftAct)) return "done";
  } else if (k === "erg") {
    if (dayActs.some((a) => categorize(a) === "erg")) return "done";
  } else if (k === "fplus") {
    if (dayActs.some(isMobility) || dayActs.some((a) => /fitness\+/i.test(a.name || "") && !isRun(a))) return "done";
  } else if (k === "walk") {
    if (dayActs.some(isWalk)) return "done";
  }
  return null;
}

// ════════════════════════════ recovery ════════════════════════════
/** Readiness from resting HR, HRV, sleep and recent hard efforts. Rule-based and explained. */
export function readiness(days, acts, date, settings) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const window = (key, from, to) => {
    const out = [];
    for (let d = from; d <= to; d = addDays(d, 1)) { const r = byDate.get(d); if (r?.[key] != null) out.push(r[key]); }
    return out;
  };
  const res = { level: "unknown", reasons: [], advice: "", rhr: null, hrv: null, sleep: null, illness: [] };
  // Resting HR: baseline = median of days −33…−4
  const rhrBase = median(window("rhr", addDays(date, -33), addDays(date, -4)));
  const recentRhr = [0, 1, 2].map((i) => byDate.get(addDays(date, -i))?.rhr ?? null);
  const rhrToday = recentRhr[0] ?? recentRhr[1];
  if (rhrBase && rhrToday) res.rhr = { today: rhrToday, base: round(rhrBase, 1), delta: round(rhrToday - rhrBase, 1) };
  const rhrRule = rhrBase && recentRhr.every((v) => v != null && v >= rhrBase + 5);
  // HRV: last 3 days vs baseline −30…−4
  const hrvBaseArr = window("hrv", addDays(date, -30), addDays(date, -4));
  const hrvBase = mean(hrvBaseArr), hrvSd = sd(hrvBaseArr);
  const hrvNow = mean(window("hrv", addDays(date, -2), date));
  if (hrvBase && hrvNow) res.hrv = { now: round(hrvNow, 1), base: round(hrvBase, 1), pct: Math.round((hrvNow / hrvBase - 1) * 100) };
  const hrvLow = hrvBase && hrvNow && (hrvNow < hrvBase - Math.max(hrvSd || 0, hrvBase * 0.1));
  // Sleep
  const lastNight = byDate.get(date)?.sleepMin ?? null;
  const sleep3 = mean(window("sleepMin", addDays(date, -2), date));
  if (lastNight != null || sleep3 != null) res.sleep = { last: lastNight, avg3: sleep3 && Math.round(sleep3) };
  const sleepShort = (lastNight != null && lastNight < 360) || (sleep3 != null && sleep3 < 390);
  // Recent hard effort
  const hard = acts.filter((a) => a.date >= addDays(date, -2) && a.date < date && isRun(a) && (a.workoutType === 1 || (a.suffer || 0) >= 100 || (a.avgHr || 0) >= settings.thrHi));
  const flags = [];
  if (rhrRule) flags.push({ w: 2, t: `Resting HR has been ${Math.round(Math.min(...recentRhr) - rhrBase)}+ above your ${Math.round(rhrBase)} baseline for 3 days.` });
  else if (res.rhr && res.rhr.delta >= 7) flags.push({ w: 1.5, t: `Resting HR ${rhrToday} is ${Math.round(res.rhr.delta)} above baseline.` });
  else if (res.rhr && res.rhr.delta >= 4) flags.push({ w: 1, t: `Resting HR ${rhrToday}, ${Math.round(res.rhr.delta)} above baseline.` });
  if (hrvLow) flags.push({ w: 1, t: `HRV ${Math.round(hrvNow)} ms is ${Math.abs(res.hrv.pct)}% under your ${Math.round(hrvBase)} ms baseline.` });
  if (sleepShort) flags.push({ w: 1, t: lastNight != null && lastNight < 360 ? `Only ${Math.floor(lastNight / 60)}h ${lastNight % 60}m of sleep last night.` : "Short sleep three nights running." });
  if (hard.length) flags.push({ w: 0.5, t: `Hard effort ${daysBetween(hard[0].date, date) === 1 ? "yesterday" : "2 days ago"} (${hard[0].name}).` });
  // Early signs of getting sick: breathing rate in sleep and wrist temperature above their own baselines.
  const rrNow = byDate.get(date)?.resp ?? null, rrBase = window("resp", addDays(date, -30), addDays(date, -3));
  if (rrNow != null && rrBase.length >= 5 && rrNow >= median(rrBase) + 1.5) res.illness.push(`Breathing rate in sleep ${round(rrNow, 1)}/min, above your ${round(median(rrBase), 1)} baseline.`);
  const wtNow = byDate.get(date)?.wtemp ?? null, wtBase = window("wtemp", addDays(date, -30), addDays(date, -3));
  if (wtNow != null && wtBase.length >= 5) {
    const dev = wtNow - median(wtBase), devF = wtNow > 50 ? dev : dev * 1.8;
    if (devF >= 0.9) res.illness.push(`Wrist temperature ${round(devF, 1)} °F above your baseline.`);
  }
  for (const t of res.illness) flags.push({ w: 1, t });
  res.reasons = flags.map((f) => f.t);
  const score = sum(flags.map((f) => f.w));
  if (!res.rhr && !res.hrv && !res.sleep) { res.level = "unknown"; res.advice = "Paste your Health data to see readiness."; return res; }
  if (rhrRule || score >= 2.5) {
    res.level = "bad";
    res.advice = `Recovery day. Plan rule: resting HR 5+ above baseline for 3 days → swap any quality run for an easy 30–40 min at HR ≤${settings.easyCap}, lift at 2 sets${settings.readyLifts === "off" ? "" : " about 10% lighter"}, and check sleep and food.`;
  } else if (score >= 1) {
    res.level = "warn";
    res.advice = `Train, but keep it honest: easy runs at HR ≤${settings.easyCap}, and cut a quality session to its first half if the effort feels high.${settings.readyLifts === "off" ? "" : " Lifts: one set fewer, no weight increases."}`;
  } else { res.level = "good"; res.advice = "All markers normal. Train as planned."; }
  return res;
}

// ════════════════════════════ predictions ════════════════════════════
export const riegel = (t, d1, d2, k = 1.06) => t * (d2 / d1) ** k;

/** Best recent efforts from run details (Strava best_efforts) within `days`. */
export function recentBests(acts, date = localDate(), days = 120) {
  const since = addDays(date, -days);
  const want = { "5k": 5000, "10k": 10000, "1 mile": M_PER_MI, "2 mile": 2 * M_PER_MI };
  const best = {};
  for (const a of acts) {
    if (!isRun(a) || a.date < since) continue;
    for (const b of a.bestEfforts || []) {
      const key = b.name.toLowerCase();
      if (!want[key]) continue;
      if (!best[key] || b.time < best[key].time) best[key] = { ...b, date: a.date, activity: a.name, id: a.id };
    }
  }
  return best;
}

/** Bloomsday projection: 5K × (12/5)^1.06 + Doomsday penalty, and the same from the 10K. */
export function projectRace(bests, settings) {
  const km = settings.raceKm || 12, pen = settings.hillPenaltySec ?? 60;
  const out = [];
  if (bests["10k"]) out.push({ from: "10K", src: bests["10k"], time: riegel(bests["10k"].time, 10, km) + pen });
  if (bests["5k"]) out.push({ from: "5K", src: bests["5k"], time: riegel(bests["5k"].time, 5, km) + pen });
  // The effort closest to race distance predicts best, so it leads.
  out.sort((a, b) => Math.abs(parseFloat(a.from) - km) - Math.abs(parseFloat(b.from) - km));
  return out;
}
export function parseHMS(s) {
  const p = String(s || "").split(":").map(Number);
  if (p.some((x) => isNaN(x))) return null;
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : null;
}

// ════════════════════════════ coach notes ════════════════════════════
export function coachNotes({ acts, sets, days, date, settings, weeklyRows, plannedNow, plannedPrev }) {
  const notes = [];
  const cap = settings.easyCap;
  // Running volume vs 10% rule
  const cur = weeklyRows.at(-1), prev = weeklyRows.at(-2);
  if (prev && prev.runMin > 30 && cur && weekStart(date) === cur.week) {
    const projected = plannedNow;
    if (cur.runMin > prev.runMin * 1.25 && cur.runMin > 60) notes.push({ kind: "warn", tag: "Load", text: `Running is ${cur.runMin} min this week vs ${prev.runMin} last week. Keep weekly growth near 10% to protect the shins.` });
    else if (projected && cur.runMin < projected * 0.5 && daysBetween(cur.week, date) >= 5) notes.push({ kind: "info", tag: "Plan", text: `${cur.runMin} of ${projected} planned run minutes so far. Protect the weekend runs; skip, don't stack, what you missed.` });
  }
  // Easy-run discipline (last 3 easy-ish runs by avg HR)
  const recentRuns = acts.filter((a) => isRun(a) && a.date >= addDays(date, -21) && a.avgHr).sort((a, b) => b.date.localeCompare(a.date));
  const easyish = recentRuns.filter((a) => a.workoutType !== 1 && a.moving > 15 * 60).slice(0, 4);
  const hot = easyish.filter((a) => a.avgHr > cap + 4);
  if (easyish.length >= 2 && hot.length >= Math.ceil(easyish.length / 2)) {
    notes.push({ kind: "warn", tag: "Easy", text: `${hot.length} of your last ${easyish.length} runs averaged over ${cap} bpm. On the hills, walk when the watch buzzes.` });
  }
  // VO2max trend
  const vo2 = days.filter((d) => d.vo2 != null);
  if (vo2.length >= 2) {
    const last = vo2.at(-1), old = vo2.find((d) => d.date >= addDays(last.date, -120)) || vo2[0];
    if (last.vo2 - old.vo2 >= 1) notes.push({ kind: "up", tag: "Engine", text: `VO₂ max ${last.vo2} — up ${round(last.vo2 - old.vo2, 1)} since ${old.date.slice(5).replace("-", "/")}.` });
  }
  // Strength: days since last lift, weekly sets per focus muscle
  const ws = workingSets(sets);
  const lastLift = ws.map((s) => s.date).sort().at(-1);
  const liftMode = settings.program === "lift";
  if (!lastLift) notes.push({ kind: "info", tag: "Lift", text: liftMode ? "No lifts logged yet. The plan's first day is the place to start — about 30 minutes." : "No lifts logged yet. Lift A is the first session — about 40 minutes." });
  else {
    const gap = daysBetween(lastLift, date);
    if (gap >= 8) notes.push({ kind: "warn", tag: "Lift", text: `${gap} days since your last lift. Muscle needs the signal twice a week — next free evening, do the next session in the plan.` });
  }
  const wkSets = muscleSets(sets, weekStart(date), date);
  const lo = settings.muscleTargetLo;
  if (!liftMode && weekday(date) >= 3 && weekday(date) <= 5 && lastLift) {
    const short = focusGroups(settings).filter((g) => wkSets[g] < lo * 0.6);
    if (short.length) notes.push({ kind: "info", tag: "Volume", text: `Under ${Math.round(lo * 0.6)} sets this week: ${short.map((g) => ({ delts: "shoulders" })[g] || g).join(", ")}. Upper C (20 min) fills it.` });
  }
  // PRs in the last 7 days
  const prs = ws.filter((s) => s.pr && s.date >= addDays(date, -7));
  if (prs.length) notes.push({ kind: "up", tag: "PR", text: `${prs.length} PR${prs.length > 1 ? "s" : ""} this week — ${[...new Set(prs.map((s) => s.exercise))].slice(0, 3).join(", ")}.` });
  return notes;
}

export { fmtDur, paceFromSpeed };

// ════════════════════════════ lifting dashboard (formerly the workbook + Python report) ════════════════════════════
const vol = (s) => setVolume(s);

/** Lifting totals in [from, to]: sessions (days lifted), working sets, reps, volume (lb). */
export function liftTotals(sets, from, to) {
  const ws = workingSets(sets).filter((s) => s.date >= from && s.date <= to);
  return { sessions: new Set(ws.map((s) => s.date)).size, sets: ws.length, reps: sum(ws.map((s) => +s.reps || 0)), volume: sum(ws.map(vol)) };
}

/** Per-exercise records, best first: best e1RM (and the set that made it), heaviest weight, sets, volume, last done. */
export function exerciseTable(sets) {
  const rows = new Map();
  for (const s of workingSets(sets)) {
    if (!(+s.reps > 0)) continue;
    const k = canon(s.exercise);
    const r = rows.get(k) || { key: k, name: s.exercise, bestE1rm: 0, bestSet: null, heaviest: 0, sets: 0, volume: 0, last: "" };
    const e = e1rm(s.weight, s.reps);
    if (e > r.bestE1rm) { r.bestE1rm = e; r.bestSet = { weight: +s.weight || 0, reps: +s.reps, date: s.date }; }
    r.heaviest = Math.max(r.heaviest, +s.weight || 0);
    r.sets++; r.volume += vol(s);
    if (s.date >= r.last) { r.last = s.date; r.name = s.exercise; }
    rows.set(k, r);
  }
  return [...rows.values()].sort((a, b) => b.bestE1rm - a.bestE1rm || b.volume - a.volume);
}

/**
 * Four weeks against the four before (what the Python report used to print): which lifts are
 * climbing, dropping or stuck at a high effort, and whether total lifting volume swung by > 25%.
 */
export function liftInsights(sets, date = localDate()) {
  const ws = workingSets(sets).filter((s) => +s.reps > 0);
  const cut = addDays(date, -28), prior = addDays(date, -56);
  const recent = ws.filter((s) => s.date > cut && s.date <= date), previous = ws.filter((s) => s.date > prior && s.date <= cut);
  const out = [];
  for (const [key, r] of groupBy(recent, (s) => canon(s.exercise))) {
    const p = previous.filter((s) => canon(s.exercise) === key);
    if (r.length < 2 || p.length < 2) continue;
    const rE = Math.max(...r.map((s) => e1rm(s.weight, s.reps))), pE = Math.max(...p.map((s) => e1rm(s.weight, s.reps)));
    if (!rE || !pE) continue;
    const diff = rE - pE, name = r.at(-1).exercise;
    if (diff > 5) out.push({ kind: "up", tag: "Up", key, diff, text: `${name}: estimated 1RM up ${Math.round(diff)} lb on the 4 weeks before. Keep adding load.` });
    else if (diff < -10) out.push({ kind: "warn", tag: "Down", key, diff, text: `${name}: estimated 1RM down ${Math.round(-diff)} lb on the 4 weeks before. Unless it was a planned light week, check sleep and take a lighter week.` });
    else if (Math.abs(diff) <= 2) {
      const rpes = r.map((s) => +s.rpe).filter((x) => x > 0);
      if (rpes.length && mean(rpes) >= 8.5) out.push({ kind: "warn", tag: "Stalled", key, diff, text: `${name}: flat for 4 weeks at RPE ${round(mean(rpes), 1)}. Drop the load about 10% for a week, then build back.` });
    }
  }
  const rv = sum(recent.map(vol)), pv = sum(previous.map(vol));
  if (pv > 0 && rv > 0) {
    const ch = ((rv - pv) / pv) * 100;
    if (ch > 25) out.push({ kind: "warn", tag: "Volume", text: `Lifting volume is up ${Math.round(ch)}% on the 4 weeks before. Fine while running is easy; ease off if runs feel heavy.` });
    else if (ch < -25) out.push({ kind: "info", tag: "Volume", text: `Lifting volume is down ${Math.round(-ch)}% on the 4 weeks before — expected in down weeks and the race block, otherwise get both sessions in.` });
  }
  const order = { warn: 0, up: 1, info: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || Math.abs(b.diff || 0) - Math.abs(a.diff || 0));
}

/** Latest, 30-day change and average for a dated value list [{x: iso, y}]. */
export function trendSummary(points, date = localDate()) {
  const p = points.filter((q) => q.y != null).sort((a, b) => a.x.localeCompare(b.x));
  if (!p.length) return null;
  const last = p.at(-1);
  const ref = [...p].reverse().find((q) => q.x <= addDays(date, -30));
  return { last, change30: ref ? last.y - ref.y : null, ref, avg: mean(p.map((q) => q.y)), n: p.length };
}
