// review.js — the week on one page: plan against what got done, running, lifting and PRs, load and
// recovery, body, and the key sessions coming up. #review opens on the week just finished (this week
// on a Sunday); #review/<monday> shows any week.
import { el, today, addDays, weekStart, weekday, DOW, fmtShort, fmtDay, fmtNum, round, mean, sum, mi, pace, paceFromSpeed, signed, compact, toast, emit } from "../util.js";
import { state } from "../store.js";
import { loadAll, streamsFor } from "../data.js";
import { sessionsFor, weekFor, phaseFor, plannedRunMinutes, liftOnly } from "../plans/run-plan.js";
import { completion, isRun, analyzeRun, workingSets, muscleSets, liftTotals } from "../analytics.js";
import { trainingContext, recoveryScore, formLabel, ergSessions, bodyWeights } from "../insights.js";
import { focusGroups, GROUP_LABEL } from "../library.js";
import { MEASURES } from "./body.js";
import { pageHead, section, statTile, statusChip, gradeChip, icon, KIND_ICON } from "./common.js";
import { suggestAdjustments, adjustWeek, skipAdjustment } from "../plans/adapt.js";
import { plannedFor } from "./run.js";

const ADJ_TITLE = { swap: "Down week brought forward", ease: "Eased week", repeat: "Repeat week", longer: "Long run 5 minutes longer" };
const STATUS = { done: ["done", "Done"], skipped: ["skipped", "Skipped"], missed: ["bad", "Missed"], planned: ["unknown", "Planned"] };
const hm = (min) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;
const pctTxt = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(Math.round(v))}%`;

/** The week a review opens on: this week on a Sunday, otherwise the one before. */
export function defaultWeek(d = today()) { return weekday(d) === 6 ? weekStart(d) : addDays(weekStart(d), -7); }

/** Every planned session that week with its status: done, skipped, missed (a past day), or planned. */
function planItems(data, mon, d) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(mon, i);
    for (const se of sessionsFor(day)) {
      const st = completion(se, data.actsByDate.get(day) || [], data.setsByDate.get(day) || [], data.checks);
      out.push({ day, se, st: st || (day < d ? "missed" : "planned") });
    }
  }
  return out;
}

/** Headline numbers for Today's review card: sessions done of those due so far, PRs, miles. */
export function weekSummary(data, mon, d = today()) {
  const sun = addDays(mon, 6);
  const due = planItems(data, mon, d).filter((x) => !x.se.optional && x.day <= d);
  return {
    due: due.length, done: due.filter((x) => x.st === "done").length,
    prs: workingSets(data.sets).filter((x) => x.pr && x.date >= mon && x.date <= sun).length,
    miles: sum(data.acts.filter((a) => isRun(a) && a.date >= mon && a.date <= sun).map((a) => mi(a.distance))),
  };
}

export async function render(root, { week } = {}) {
  const data = await loadAll();
  const s = state.settings, d = today();
  const mon = weekStart(week || defaultWeek(d)), sun = addDays(mon, 6), end = sun < d ? sun : d;
  const prevMon = addDays(mon, -7), prevSun = addDays(mon, -1);
  const current = mon === weekStart(d);
  const w = weekFor(mon), ph = phaseFor(mon);
  const title = `${w ? `Week ${w.n}` : "Week"} review`;
  root.appendChild(pageHead(title, `${fmtShort(mon)} – ${fmtShort(sun)}${ph ? ` · ${ph.name}` : ""}${current ? " · so far" : ""}`));
  root.appendChild(el("div", { class: "review-nav" },
    el("a", { class: "chip small", href: `#review/${prevMon}` }, "‹ Week before"),
    mon < weekStart(d) ? el("a", { class: "chip small", href: `#review/${addDays(mon, 7)}` }, "Week after ›") : null));
  if (w?.focus) root.appendChild(el("p", { class: "muted small review-focus" }, `${w.down ? "Down week. " : ""}${w.focus}`));
  const share = [`${title}, ${fmtShort(mon)}–${fmtShort(sun)}`];

  // ── Plan ───────────────────────────────────────────────────────
  const items = planItems(data, mon, d);
  const core = items.filter((x) => !x.se.optional);
  const due = core.filter((x) => x.day <= end);
  const done = due.filter((x) => x.st === "done").length;
  const extras = items.filter((x) => x.se.optional && x.st === "done").length;
  const count = (f) => { const xs = due.filter(f); return `${xs.filter((x) => x.st === "done").length}/${xs.length}`; };
  const isKeyRun = (x) => x.se.key && (x.se.kind === "run" || x.se.kind === "race" || x.se.swap);
  share.push(`Plan: ${done} of ${due.length} sessions${extras ? ` (+${extras} optional)` : ""}`);
  root.appendChild(section("Plan",
    el("div", { class: "tiles three" },
      statTile("Sessions", `${done}/${due.length}`, extras ? `+${extras} optional` : current ? "due so far" : "done"),
      liftOnly() ? statTile("PRs", String(workingSets(data.sets).filter((x) => x.pr && x.date >= mon && x.date <= sun).length), "this week") : statTile("Key runs", count(isKeyRun), "quality and long"),
      statTile("Lifts", count((x) => x.se.kind === "lift"), "sessions")),
    core.length ? el("div", { class: "card list review-plan" }, core.map((x) => {
      const [lvl, label] = STATUS[x.st];
      return el("div", { class: "list-row" }, icon(KIND_ICON[x.se.kind] || "wave", "kind-ico"),
        el("span", { class: "grow" }, el("strong", {}, x.se.title),
          el("span", { class: "muted small block" }, [DOW[weekday(x.day)], x.se.movedFrom ? `moved from ${DOW[weekday(x.se.movedFrom)]}` : null,
            x.se.swap ? `instead of the run (${(x.se.swap.reason || "weather").toLowerCase()})` : null].filter(Boolean).join(" · "))),
        statusChip(lvl, label));
    })) : el("p", { class: "muted small" }, "No plan that week.")));

  // ── Running ────────────────────────────────────────────────────
  const runs = data.acts.filter((a) => isRun(a) && a.date >= mon && a.date <= sun).sort((a, b) => a.start.localeCompare(b.start));
  const miles = sum(runs.map((a) => mi(a.distance))), mins = sum(runs.map((a) => a.moving)) / 60;
  const planned = plannedRunMinutes(mon);
  const ergs = ergSessions(data.acts, mon).filter((e) => e.a.date <= sun);
  const runSec = section("Running");
  if (runs.length) {
    const streams = await streamsFor(runs.map((a) => a.id));
    const graded = runs.map((a) => ({ a, v: analyzeRun(a, streams.get(a.id) || null, plannedFor(a), s) }));
    const longest = Math.max(...runs.map((a) => a.moving)) / 60;
    share.push(`Running: ${runs.length} run${runs.length > 1 ? "s" : ""}, ${fmtNum(miles, 1)} mi, ${Math.round(mins)} min${planned ? ` of ${planned} planned` : ""}`);
    runSec.appendChild(el("div", { class: "tiles three" },
      statTile("Runs", String(runs.length), `${fmtNum(miles, 1)} mi`),
      statTile("Minutes", String(Math.round(mins)), planned ? `of ${planned} planned` : ""),
      statTile("Longest", String(Math.round(longest)), "min")));
    runSec.appendChild(el("div", { class: "card list" }, graded.map(({ a, v }) => el("a", { class: "list-row", href: `#run/a/${a.id}` }, gradeChip(v.grade),
      el("span", { class: "grow" }, el("strong", {}, v.title || a.name),
        el("span", { class: "muted small block" }, [DOW[weekday(a.date)], `${fmtNum(mi(a.distance), 2)} mi`, a.avgSpeed ? `${pace(paceFromSpeed(a.avgSpeed))}/mi` : null, a.avgHr ? `${Math.round(a.avgHr)} bpm` : null].filter(Boolean).join(" · "))),
      icon("chev")))));
  } else runSec.appendChild(el("p", { class: "muted small" }, planned ? `No runs synced (${planned} min were planned).` : "No runs that week."));
  if (ergs.length) {
    const watts = ergs.map((e) => e.watts).filter(Boolean);
    runSec.appendChild(el("p", { class: "small" }, icon("erg"), ` Ergs: ${ergs.length} session${ergs.length > 1 ? "s" : ""}, ${Math.round(sum(ergs.map((e) => e.min)))} min${watts.length ? `, ${Math.round(mean(watts))} W average` : ""}.`));
  }
  root.appendChild(runSec);

  // ── Lifting ────────────────────────────────────────────────────
  const tot = liftTotals(data.sets, mon, sun), prev = liftTotals(data.sets, prevMon, prevSun);
  const prs = workingSets(data.sets).filter((x) => x.pr && x.date >= mon && x.date <= sun).sort((a, b) => a.date.localeCompare(b.date));
  const lift = section("Lifting");
  if (tot.sessions) {
    share.push(`Lifting: ${tot.sessions} session${tot.sessions > 1 ? "s" : ""}, ${tot.sets} sets${prs.length ? `, ${prs.length} PR${prs.length > 1 ? "s" : ""}` : ""}`);
    lift.appendChild(el("div", { class: "tiles three" },
      statTile("Sessions", String(tot.sessions), prev.sessions ? `was ${prev.sessions}` : ""),
      statTile("Sets", String(tot.sets), prev.sets ? `was ${prev.sets}` : ""),
      statTile("Volume", compact(tot.volume), prev.volume ? `${pctTxt((tot.volume / prev.volume - 1) * 100)} on ${compact(prev.volume)}` : "lb")));
    if (prs.length) lift.appendChild(el("div", { class: "card list review-prs" }, prs.map((x) => el("div", { class: "list-row" },
      el("span", { class: "pr-badge" }, x.prKind === "reps" ? "REP PR" : "PR"),
      el("span", { class: "grow" }, el("strong", {}, x.exercise), el("span", { class: "muted small block" }, `${fmtNum(+x.weight)} × ${x.reps} · ${DOW[weekday(x.date)]}`))))));
    const m = muscleSets(data.sets, mon, sun);
    const low = focusGroups().filter((g) => m[g] < s.muscleTargetLo);
    if (low.length && !current) lift.appendChild(el("p", { class: "small" }, `Under ${s.muscleTargetLo} hard sets: ${low.map((g) => `${GROUP_LABEL[g]} ${fmtNum(m[g], m[g] % 1 ? 1 : 0)}`).join(", ")}.${w?.down ? " Expected in a down week." : ""}`));
  } else lift.appendChild(el("p", { class: "muted small" }, "No lifts logged that week."));
  root.appendChild(lift);

  // ── Load and recovery ──────────────────────────────────────────
  const ctx = trainingContext(data, s, end, 70);
  const loadOf = (a, b) => { let v = 0; for (let x = a; x <= b; x = addDays(x, 1)) v += ctx.loads.get(x) || 0; return v; };
  const wl = loadOf(mon, end), pl = loadOf(prevMon, prevSun);
  const at = ctx.series.at(-1), atMon = ctx.series.find((x) => x.date === mon);
  const days = (a, b) => data.days.filter((x) => x.date >= a && x.date <= b);
  const avgOf = (arr, k) => mean(arr.map((x) => x[k]).filter((v) => v != null));
  const tw = days(mon, end), lw = days(prevMon, prevSun);
  const hrv = avgOf(tw, "hrv"), hrvP = avgOf(lw, "hrv"), rhr = avgOf(tw, "rhr"), rhrP = avgOf(lw, "rhr"), sleep = avgOf(tw, "sleepMin"), sleepP = avgOf(lw, "sleepMin");
  const formOn = new Map(ctx.series.map((x) => [x.date, x.tsb]));
  const scores = [];
  for (let x = mon; x <= end; x = addDays(x, 1)) { const r = recoveryScore(data.days, data.acts, x, s, formOn.get(x) ?? null); if (r) scores.push(r.score); }
  const rec = section("Load and recovery");
  if (at) {
    rec.appendChild(el("div", { class: "tiles three" },
      statTile("Load", String(Math.round(wl)), pl ? `was ${Math.round(pl)}` : "this week"),
      statTile("Fitness", String(Math.round(at.ctl)), atMon ? `${signed(Math.round(at.ctl - atMon.ctl))} this week` : "42-day load"),
      statTile("Form", signed(Math.round(at.tsb)), formLabel(at.tsb))));
    share.push(`Load ${Math.round(wl)}, fitness ${Math.round(at.ctl)}, form ${signed(Math.round(at.tsb))} (${formLabel(at.tsb)})`);
  }
  if (scores.length || hrv || sleep) rec.appendChild(el("div", { class: "tiles three" },
    statTile("Recovery", scores.length ? String(Math.round(mean(scores))) : "—", "average score"),
    statTile("HRV", hrv ? `${Math.round(hrv)}` : "—", hrv && hrvP ? `ms · was ${Math.round(hrvP)}` : "ms"),
    statTile("Sleep", sleep ? hm(sleep) : "—", sleep && sleepP ? `was ${hm(sleepP)}` : "per night")));
  if (rhr) rec.appendChild(el("p", { class: "muted small" }, `Resting HR averaged ${fmtNum(rhr, 1)}${rhrP ? ` (${signed(round(rhr - rhrP, 1), 1)} on the week before)` : ""}.`));
  if (rec.childNodes.length > 1) root.appendChild(rec);

  // ── Body ───────────────────────────────────────────────────────
  const ws = bodyWeights(data);
  const wNow = ws.filter((p) => p.x >= mon && p.x <= sun), wPrev = ws.filter((p) => p.x >= prevMon && p.x <= prevSun);
  const meas = data.measurements.filter((m) => m.date >= mon && m.date <= sun).at(-1);
  if (wNow.length || meas) {
    const body = section("Body");
    if (wNow.length) {
      const avg = mean(wNow.map((p) => p.y)), avgP = wPrev.length ? mean(wPrev.map((p) => p.y)) : null;
      const diff = avgP != null ? round(avg - avgP, 1) : null;
      body.appendChild(el("p", { class: "small" }, `Weight averaged ${fmtNum(avg, 1)} lb over ${wNow.length} weigh-in${wNow.length > 1 ? "s" : ""}${diff == null ? "" : Math.abs(diff) < 0.1 ? ", the same as the week before" : ` (${signed(diff, 1)} lb on the week before)`}.`));
    }
    if (meas) {
      const before = data.measurements.filter((m) => m.date < meas.date);
      body.appendChild(el("p", { class: "small" }, `Measured ${fmtDay(meas.date)}: `, MEASURES.filter((m) => meas[m.key] > 0).map((m) => {
        const last = before.filter((b) => b[m.key] > 0).at(-1);
        const ch = last ? round(meas[m.key] - last[m.key], 2) : null;
        return `${m.label.toLowerCase()} ${round(meas[m.key], 2)} in${ch ? ` (${ch > 0 ? "+" : "−"}${Math.abs(ch)})` : ""}`;
      }).join(", "), "."));
    }
    root.appendChild(body);
  }

  // ── Coming up ──────────────────────────────────────────────────
  const nmon = addDays(mon, 7), nw = weekFor(nmon);
  const nextKey = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(nmon, i);
    for (const se of sessionsFor(day)) if (!se.optional && (se.key || se.kind === "lift" || se.kind === "race")) nextKey.push({ day, se });
  }
  // The plan bends: one suggested change for the week ahead, from what this week showed.
  const adj = nw?.adjusted;
  const changes = adj ? [el("section", { class: "card suggest done" },
    el("div", { class: "eyebrow" }, "Changed for this week"),
    el("h3", { class: "card-title" }, ADJ_TITLE[adj.type] || "Changed"),
    adj.reason ? el("p", { class: "small" }, adj.reason) : null,
    el("div", { class: "btn-row" }, el("button", { class: "btn ghost", onclick: async () => { await adjustWeek(nmon, null); toast("Back to the plan as written"); emit("data"); } }, "Undo")))]
    : suggestAdjustments(data, mon, d, s).map((x) => el("section", { class: "card suggest" },
      el("div", { class: "eyebrow" }, "Suggested change"),
      el("h3", { class: "card-title" }, x.title),
      el("p", { class: "small" }, x.why),
      el("div", { class: "btn-row" },
        el("button", { class: "btn accent", onclick: async () => { await adjustWeek(x.target, { type: x.type, from: x.from, reason: x.why }); toast("Plan changed"); emit("data"); } }, "Accept"),
        el("button", { class: "btn ghost", onclick: async () => { await skipAdjustment(x.target, x.type); emit("data"); } }, "Not now"))));
  if (nextKey.length || changes.length) root.appendChild(section(nmon === weekStart(d) ? "This week" : nmon > d ? "Next week" : "The week after",
    ...changes,
    nw?.focus ? el("p", { class: "muted small review-focus" }, `${nw.down && !nw.adjusted ? "Down week. " : ""}${nw.focus}`) : null,
    el("div", { class: "card list" }, nextKey.map((x) => el("div", { class: "list-row" }, icon(KIND_ICON[x.se.kind] || "wave", "kind-ico"),
      el("span", { class: "grow" }, el("strong", {}, x.se.title), el("span", { class: "muted small block" }, fmtDay(x.day))))))));

  root.appendChild(el("button", { class: "btn outline full", onclick: async () => {
    const text = share.join("\n");
    try { if (navigator.share) { await navigator.share({ title, text }); return; } } catch (e) { if (e?.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(text); toast("Summary copied"); } catch { toast("Couldn't share the summary"); }
  } }, "Share summary"));
}
