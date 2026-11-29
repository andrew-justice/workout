// ergcoach.js — the voice coach on the BikeErg. The plan's erg sessions and runs swapped for weather become
// timed steps with targets: watts scaled from your own easy rides, heart rate from the run bands about
// 7 beats lower (the bike reads 5–10 under running at the same effort), plus the PM5 / ErgData setup for
// the main set. ErgData still records the ride exactly as before; this only keeps time and calls targets.
import { addDays, localDate, median, sum } from "./util.js";
import { ergSessions } from "./insights.js";

export const BIKE_HR = 7;
const DEFAULT_EASY_W = 108; // the plan's 100–115 W
// Rough power for each effort as a multiple of easy watts; heart rate has the final say.
const LEVEL = { check: 1.25, thr: 1.45, race: 1.5, k5: 1.65 };

const r5 = (w) => Math.round(w / 5) * 5;
const fmt = (sec) => { sec = Math.round(sec || 0); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`; };
const spokenRep = (label) => label.replace(/\s*(\d+)\/(\d+)$/, " $1 of $2");

/** Easy watts: the median of BikeErg rides (15 min+, last 120 days) that averaged at or under the easy cap. */
export function easyWatts(acts, settings, date = localDate()) {
  const rides = ergSessions(acts, addDays(date, -120)).filter((e) => e.machine === "BikeErg" && e.watts && e.min >= 15 && e.a.date <= date && e.a.avgHr && e.a.avgHr <= settings.easyCap);
  return rides.length >= 2
    ? { w: r5(median(rides.map((e) => e.watts))), n: rides.length, hr: Math.round(median(rides.map((e) => e.a.avgHr))) }
    : { w: DEFAULT_EASY_W, n: rides.length, hr: null };
}

/** A steady ride: 5 min warm-up spin, then the rest with a cue every 10 minutes. */
function steady(min, base, s, name) {
  const steps = [{ label: "Warm-up spin", kind: "walk", sec: 300, target: `~${r5(base * 0.8)} W · spin easy`, cue: "Warm-up spin. Easy." }];
  for (let t = 0, left = Math.max(5, min - 5) * 60; left > 0; t += 600, left -= 600) {
    const sec = Math.min(600, left), at = t / 60 + 5;
    steps.push({ label: t ? `${name} · ${at} min in` : name, kind: "easy", sec, target: `~${r5(base)} W · HR ≤${s.easyCap}`,
      cue: t ? `${at} minutes in. About ${r5(base)} watts.` : `${name}. About ${r5(base)} watts, heart rate under ${s.easyCap}.` });
  }
  return steps;
}

/** One step of a run, ridden instead. */
function ride(st, base, s) {
  if (st.kind !== "work" && st.kind !== "easy") {
    const label = /home|cool/i.test(st.label) ? "Cool-down spin" : /warm/i.test(st.label) ? "Warm-up spin" : "Easy spin";
    return { label, kind: st.kind === "rec" ? "rec" : "walk", sec: st.sec || 300, target: `~${r5(base * 0.8)} W · spin easy`, cue: `${label}.` };
  }
  if (st.kind === "easy") {
    const label = (st.sec ? st.label : "Cool-down spin").replace(/Long run/, "Long ride").replace(/Easy run/, "Easy ride").replace(/jog/gi, "spin").replace(/strides/, "fast spins");
    return { label, kind: "easy", sec: st.sec || 300, target: `~${r5(base)} W · HR ≤${s.easyCap}`, cue: `${label}. About ${r5(base)} watts, heart rate under ${s.easyCap}.` };
  }
  const txt = `${st.label} ${st.target || ""}`;
  if (/^(Stride|Pickup)/.test(st.label)) {
    const label = st.label.replace(/^(Stride|Pickup)/, "Fast spin");
    return { label, kind: "work", sec: st.sec, target: "Fast spin · 100+ rpm, light", cue: `${spokenRep(label)}. Spin it up.` };
  }
  if (/^Sprint/.test(st.label)) return { label: st.label, kind: "work", sec: st.sec, target: "All-out · damper 7–8", cue: `${spokenRep(st.label)}. All out.` };
  const m = String(st.target || "").match(/HR (\d+)–(\d+)/);
  const runBand = m ? [+m[1], +m[2]] : null;
  const lvl = /Bloomsday|goal|Race effort/i.test(txt) ? "race" : !runBand ? "k5" : runBand[0] >= s.k5Lo ? "k5" : runBand[1] <= s.thrLo ? "check" : "thr";
  const band = runBand ? runBand.map((x) => x - BIKE_HR) : lvl === "k5" ? [s.k5Lo - BIKE_HR, s.k5Hi - BIKE_HR] : [s.thrLo - BIKE_HR, s.thrHi - BIKE_HR];
  const w = r5(base * LEVEL[lvl]);
  const hill = /^(Hill|Climb)/.test(st.label);
  const label = st.label.replace(/^(1 km|800 m|1 mi|2 miles at HR \d+–\d+)\b/, "Rep");
  return { label, kind: "work", sec: Math.round(st.sec), target: `${hill ? "Damper 7–8, 70–80 rpm · " : ""}~${w} W · HR ${band[0]}–${band[1]}`,
    cue: `${spokenRep(label)}.${hill ? " Damper up, seventy to eighty r p m." : ""} About ${w} watts.` };
}

/** The PM5 / ErgData setup: steady rides as one timed piece, an interval set by time. */
export function pm5Setup(steps) {
  const total = sum(steps.map((x) => x.sec || 0));
  const work = steps.map((x, i) => [x, i]).filter(([x]) => x.kind === "work" && !/^(Fast spin|Sprint)/.test(x.label));
  if (!work.length) return [`Single time: ${fmt(total)}. Ride it by the targets on this screen.`];
  const first = work[0][1], last = work.at(-1)[1];
  const rest = steps.slice(first, last).find((x) => x.kind === "rec");
  const warm = sum(steps.slice(0, first).map((x) => x.sec || 0)), cool = sum(steps.slice(last + 1).map((x) => x.sec || 0));
  const same = work.every(([x]) => x.sec === work[0][0].sec);
  const main = work.length === 1 ? `Single time: ${fmt(work[0][0].sec)} for the main block.`
    : same && rest ? `Intervals: Time — ${work.length} × ${fmt(work[0][0].sec)} work, ${fmt(rest.sec)} rest. Pedal easy through the rests.`
      : `Variable intervals: ${work.map(([x]) => fmt(x.sec)).join(", ")}${rest ? `, ${fmt(rest.sec)} rest between` : ""}.`;
  return [`Warm up ${fmt(warm)} first, as its own piece or just riding.`, main, cool ? `Then ${fmt(cool)} more by this screen.` : null].filter(Boolean);
}

const EASY_TYPES = new Set(["easy", "rw", "long", "check"]);
/** An erg session ready to coach: steps, PM5 setup and the watts it's based on. */
export function ergCoachSession(s, acts, settings, date = localDate()) {
  const base = easyWatts(acts, settings, date);
  let steps;
  if (s.swap && s.runSteps?.length && !EASY_TYPES.has(s.swap.type)) steps = s.runSteps.map((st) => ride(st, base.w, settings));
  else {
    const min = +(s.title.match(/(?:erg|ride|BikeErg) (\d+)/i) || [])[1] || s.mins || 30;
    steps = steady(min, base.w, settings, s.swap?.type === "long" ? "Long ride" : "Easy ride");
  }
  return { ...s, steps, pm5: pm5Setup(steps), watts: base };
}
