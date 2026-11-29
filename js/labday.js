// labday.js — the Lab's numbers for one day (2.5): whether the PR window is open, and what the
// experiments read each day's outcome from. Shared by Today, the lift logger and the Lab.
import { addDays, groupBy, localDate } from "./util.js";
import { state } from "./store.js";
import { sessionsFor } from "./plans/run-plan.js";
import { recoveryScore, strainOf } from "./insights.js";
import { sleepNights } from "./sleep.js";
import { prWindow, runMarks, liftMarks, ergMarks, dayKinds } from "./lab.js";

/** This morning's recovery score, last night's sleep score and today's form, judged for a PR. */
export function prConditions(data, ctx, d = localDate()) {
  const s = state.settings;
  const rs = recoveryScore(data.days, data.acts, d, s, ctx.form);
  const nights = sleepNights(data.days, (day) => strainOf(ctx.loads.get(day) || 0), s, addDays(d, -13), d);
  const last = nights.at(-1)?.date === d ? nights.at(-1) : null;
  return { ...prWindow({ recovery: rs?.score ?? null, sleep: last?.score ?? null, form: ctx.form }), recovery: rs, sleep: last };
}

/** What a planned day holds, for experiments (the plan only, so A/B turns don't shift with what you did). */
export const kindsOn = (date) => dayKinds(sessionsFor(date));

/** Each day's outcomes for the experiments: run, lift and erg marks, and next-morning recovery and sleep. */
export function labCtx(data, ctx, d = localDate()) {
  const s = state.settings;
  const formOn = new Map(ctx.series.map((x) => [x.date, x.tsb]));
  const memo = new Map();
  const nextRecovery = (date) => {
    const n = addDays(date, 1);
    if (n > d) return null;
    if (!memo.has(n)) memo.set(n, recoveryScore(data.days, data.acts, n, s, formOn.get(n) ?? null)?.score ?? null);
    return memo.get(n);
  };
  const nights = sleepNights(data.days, (day) => strainOf(ctx.loads.get(day) || 0), s, addDays(d, -150), d);
  const sleepBy = new Map(nights.map((n) => [n.date, n.score]));
  return {
    runsOn: groupBy(runMarks(data.acts, s), (x) => x.date),
    liftsOn: groupBy(liftMarks(data.sets), (x) => x.date),
    ergsOn: groupBy(ergMarks(data.acts), (x) => x.a.date),
    actsOn: data.actsByDate,
    nextRecovery,
    nextSleep: (date) => sleepBy.get(addDays(date, 1)) ?? null,
  };
}
