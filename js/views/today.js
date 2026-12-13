// today.js — the daily screen: readiness, today's sessions, the week, last run, coach notes, data pipes.
import { el, clear, today, fmtLong, addDays, weekStart, DOW, relDay, mi, fmtDur, pace, paceFromSpeed, sheet, emit, signed, fmtDay, parseDate, daysBetween, weekday, round, toast, timeAgo, fmtNum, mean, shareOrDownload } from "../util.js";
import { state, saveSettings, activePlans, savePlans } from "../store.js";
import { kv, exportAll } from "../db.js";
import { loadAll, setCheck, streamsFor } from "../data.js";
import { sessionsFor, planStatus, plannedRunMinutes, PLAN, weekFor, liftOnly, programName, suggestedStart, resetPlanCache } from "../plans/run-plan.js";
import { BUILT_IN_PLANS, LOWER_CORE_PLAN_NAME } from "../plans/lift-plans.js";
import { readiness, completion, analyzeRun, coachNotes, weekly, isRun, liftInsights, liftTotals } from "../analytics.js";
import { section, icon, statusChip, gradeChip, statTile, KIND_ICON, KIND_CAT, emptyState, cardHead, ring } from "./common.js";
import { recoveryScore, trainingContext, runLoadRatio, strainOf, strainTarget, personalRates, plannedLoad, matchLifts } from "../insights.js";
import { sleepNights, bedtimePlan, clockText } from "../sleep.js";
import { usualStarts } from "../weather.js";
import { TAGS, getJournal, setJournalDay } from "../journal.js";
import { missedKeyRuns, moveTargets, moveSession, swapSession, suggestAdjustments } from "../plans/adapt.js";
import { cachedForecast, refreshForecast, weatherFlags, spanText } from "../weather.js";
import { sparkline } from "../charts.js";
import { liftTarget } from "./lift.js";
import { startSession, trimSets } from "./session.js";
import { briefCard, plannedFor } from "./run.js";
import { weekSummary, defaultWeek } from "./review.js";
import { syncStrava, pasteHealth, pipeStatus } from "../actions.js";
import { prToday, prCard, experimentCard } from "./lab.js";
import { getExperiments, isActive } from "../lab.js";

const enc = encodeURIComponent;
const hm = (min) => (min == null ? "—" : `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`);

export async function render(root) {
  const data = await loadAll();
  const s = state.settings, d = today();
  const ps = planStatus(d);

  root.appendChild(el("div", { class: "page-head" },
    el("div", { class: "eyebrow" }, fmtLong(d)),
    el("h1", { class: "page-title" }, ps.state === "on" ? `Week ${ps.week.n}` : "Today"),
    el("p", { class: "page-sub" }, headSub(ps))));
  // A brand-new phone: which program it follows (2.6).
  if (!(await kv.get("setup"))) root.appendChild(setupCard());

  // Active things first
  if (state.activeSession) {
    root.appendChild(el("a", { class: "card resume-card", href: "#lift/session" },
      el("div", {}, el("div", { class: "eyebrow" }, "Lift in progress"), el("div", { class: "card-title" }, state.activeSession.dayName)),
      el("span", { class: "btn accent" }, "Resume")));
  }
  const coach = await kv.get("coachState");
  if (coach && !coach.finished) {
    root.appendChild(el("a", { class: "card resume-card", href: `#run/coach/${enc(coach.sessionId)}` },
      el("div", {}, el("div", { class: "eyebrow" }, "Coaching"), el("div", { class: "card-title" }, coach.title)),
      el("span", { class: "btn accent" }, "Resume")));
  }

  const ctx = trainingContext(data, s, d, 30);
  const rd = readiness(data.days, data.acts, d, s);
  root.appendChild(readinessCard(data, d, ctx, rd));
  const dials = sleepStrainCard(data, d, ctx);
  if (dials) root.appendChild(dials);
  // PR window: recovery, sleep and form line up, and today's lift or quality run has a PR in reach.
  const fc = await cachedForecast();
  const pr = prCard(prToday(data, ctx, d, { fc }));
  if (pr) root.appendChild(pr);
  const moved = adaptCard(data, d);
  if (moved) root.appendChild(moved);

  // Weather: a planned run in the next three days that ice, snow, storms or heavy rain would spoil.
  const keep = (await kv.get("weatherKeep")) || {};
  const wx = weatherFlags(data, fc, { date: d, keep });
  for (const f of wx.slice(0, 2)) root.appendChild(weatherCard(f, d, fc));
  checkWeather(data, d, keep, wx);

  // Today's sessions
  const sess = sessionsFor(d);
  const dayActs = data.actsByDate.get(d) || [], daySets = data.setsByDate.get(d) || [];
  const list = el("div", { class: "stack" });
  for (const se of sess) {
    if (se.kind === "run" || se.kind === "race") { list.appendChild(briefCard(se, d, data, { compact: true })); continue; }
    list.appendChild(sessionCard(se, completion(se, dayActs, daySets, data.checks), rd));
  }
  if (!sess.length) list.appendChild(liftOnly()
    ? emptyState(ps.state === "before" ? `${programName()} starts ${ps.daysToStart === 1 ? "tomorrow" : fmtDay(addDays(d, ps.daysToStart))}. Want a head start? Any day of the plan is ready in Lift.` : "No lift today. A walk or an easy run still counts toward your week.",
      el("a", { class: "btn outline", href: "#lift" }, ps.state === "before" ? "Open Lift" : "Lift anyway"))
    : emptyState(ps.state === "on" ? "Nothing prescribed today." : "No plan for today."));
  root.appendChild(section("Today", list));
  const steps = stepsCard(data, d);
  if (steps) root.appendChild(steps);
  for (const e of (await getExperiments()).filter((x) => isActive(x, d))) { const c = experimentCard(e, d); if (c) root.appendChild(c); }
  root.appendChild(journalCard(await getJournal(), d));

  // Sundays and Mondays: the week in review.
  if (weekday(d) === 6 || weekday(d) === 0) {
    const mon = defaultWeek(d), sum = weekSummary(data, mon, d), w = weekFor(mon);
    const sugg = suggestAdjustments(data, mon, d, s);
    if (sum.due) root.appendChild(el("a", { class: "card review-link", href: "#review" },
      icon("stats", "kind-ico"),
      el("div", { class: "grow" }, el("div", { class: "eyebrow" }, weekday(d) === 6 ? "This week" : "Last week"),
        el("div", { class: "card-title" }, `${w ? `Week ${w.n} ` : ""}review`),
        el("div", { class: "muted small" }, `${sum.done} of ${sum.due} sessions${sum.prs ? ` · ${sum.prs} PR${sum.prs > 1 ? "s" : ""}` : ""}${sum.miles ? ` · ${round(sum.miles, 1)} mi` : ""}`),
        sugg.length ? el("div", { class: "small review-sugg" }, `Suggested for next week: ${sugg[0].title.toLowerCase()}`) : null),
      icon("chev")));
  }

  root.appendChild(weekStrip(data, d));
  if (ps.state === "on") root.appendChild(liftOnly() ? liftWeekTiles(data, d) : weekTiles(data, d));

  // Last run
  const last = data.acts.find(isRun);
  if (last) {
    const st = (await streamsFor([last.id])).get(last.id);
    const v = analyzeRun(last, st, plannedFor(last), s);
    root.appendChild(section("Last run", el("a", { class: "card last-run", href: `#run/a/${last.id}` },
      gradeChip(v.grade),
      el("div", { class: "grow" }, el("div", { class: "card-title" }, v.title),
        el("div", { class: "muted small" }, `${last.name} · ${relDay(last.date)} · ${mi(last.distance).toFixed(2)} mi · ${fmtDur(last.moving)} · ${pace(paceFromSpeed(last.avgSpeed))}/mi${last.avgHr ? ` · ${Math.round(last.avgHr)} bpm` : ""}`),
        v.lines[0] ? el("div", { class: "small" }, v.lines[0]) : null),
      icon("chev"))));
  }

  // Coach notes
  const rows = weekly(data.acts, data.sets, 3, d);
  let notes = coachNotes({ acts: data.acts, sets: data.sets, days: data.days, date: d, settings: s, weeklyRows: rows,
    plannedNow: plannedRunMinutes(d), plannedPrev: plannedRunMinutes(addDays(d, -7)) });
  // Load spikes: the last 7 days of running against the 4-week average (replaces the minutes-only note).
  const lr = runLoadRatio(data.acts, d, ctx.rest, ctx.max);
  if (lr && lr.ratio >= 1.3) {
    notes = notes.filter((n) => n.tag !== "Load");
    notes.unshift({ kind: "warn", tag: "Load", text: lr.ratio >= 1.5
      ? `Running load over the last 7 days is ${round(lr.ratio, 1)}× your 4-week average, the range where injuries cluster. Keep the next few runs easy and short.`
      : `Running load is ${round(lr.ratio, 1)}× your 4-week average. Fine for a week; don't build on it.`, href: "#stats" });
  }
  // The most pressing lift check-in (a lift dropping or stuck) joins the notes; the rest live in Stats.
  for (const n of liftInsights(data.sets, d).filter((x) => x.key && x.kind === "warn").slice(0, 1)) notes.push({ kind: "warn", tag: n.tag, text: n.text, href: `#stats/ex/${enc(n.key)}` });
  // Measurements: on the plan's "weight + waist" days, or when it's been five weeks.
  const lastM = data.measurements.at(-1);
  if (sess.some((x) => /waist/i.test(x.detail || ""))) notes.push({ kind: "info", tag: "Body", text: liftOnly() ? "Measurement day: waist, lower belly, hips and thigh. Same spots, first thing in the morning." : "Measurement day: weight and waist, plus shoulders, chest and arm while the tape's out.", href: "#body" });
  else if (lastM && daysBetween(lastM.date, d) >= 35) notes.push({ kind: "info", tag: "Body", text: `${daysBetween(lastM.date, d)} days since your last measurements. Two minutes with the tape shows ${liftOnly() ? "what the scale can't" : "whether the size is coming"}.`, href: "#body" });
  if (notes.length) {
    root.appendChild(section("Coach", el("div", { class: "notes" }, notes.map((n) =>
      el(n.href ? "a" : "div", { class: `note note-${n.kind}`, ...(n.href ? { href: n.href } : {}) }, icon(n.kind === "warn" ? "alert" : n.kind === "up" ? "check" : "info"),
        el("div", {}, el("span", { class: "note-tag" }, n.tag), el("span", {}, n.text)))))));
  }

  const backup = await backupCard(data);
  if (backup) root.appendChild(backup);
  root.appendChild(await pipesRow(data));
}

// ── steps goal (2.7) ─────────────────────────────────────────────────
/** Today's steps against the daily goal, and this week's days at goal. A lifting-only phone with steps but no goal is asked for one. */
function stepsCard(data, d) {
  const goal = +state.settings.stepGoal || 0;
  const recent = data.days.some((x) => x.steps > 0 && x.date > addDays(d, -14));
  if (!goal && !(liftOnly() && recent)) return null;
  const card = el("section", { class: "card dials steps-card" }, cardHead("walk", "Steps", null, "steps"));
  const pick = (g) => el("button", { class: `chip ${g === goal ? "on" : ""}`, onclick: async () => { await saveSettings({ stepGoal: g }); emit("data"); } }, fmtNum(g));
  if (!goal) {
    card.append(el("p", { class: "small" }, "Walks count. Pick a daily step goal and Today keeps score from your Apple Health steps."),
      el("div", { class: "chips-row" }, [6000, 7500, 8000, 10000].map(pick)));
    return card;
  }
  const row = data.days.find((x) => x.date === d && x.steps > 0);
  const n = row?.steps || 0;
  const mon = weekStart(d), sofar = daysBetween(mon, d) + 1;
  const hit = data.days.filter((x) => x.date >= mon && x.date <= d && x.steps >= goal).length;
  const last7 = data.days.filter((x) => x.date > addDays(d, -7) && x.date <= d && x.steps > 0).map((x) => x.steps);
  const dial = (cls, p, num, label, sub) => el("div", { class: "dial" },
    ring(p, el("span", { class: `dial-num ${num.length > 4 ? "tight" : ""}` }, num), { size: 58, w: 6, cls: `dial-ring ${cls}`, label: `${label} ${num}` }),
    el("div", {}, el("div", { class: "dial-label" }, label), el("div", { class: "dial-sub" }, sub)));
  card.append(el("div", { class: "dial-row" },
      dial(n >= goal ? "steps lvl-good" : "steps", (n / goal) * 100, n >= 1000 ? `${fmtNum(n / 1000, 1)}k` : String(n), "Today", row ? `${fmtNum(n)} of ${fmtNum(goal)}${n >= goal ? " ✓" : ""}` : "None pasted yet"),
      dial("steps", (hit / 7) * 100, `${hit}/${sofar}`, "This week", last7.length ? `days at goal · avg ${fmtNum(Math.round(mean(last7)))}` : "days at goal")),
    el("p", { class: "muted small" }, row ? `As of the last Health paste${data.healthMeta?.at ? `, ${timeAgo(data.healthMeta.at)}` : ""}. Goal: Settings → Program.` : "Paste Health to bring in today's steps."));
  return card;
}

// ── backup reminder (2.7) ────────────────────────────────────────────
const BACKUP_DAYS = 30;
/** Once a phone has something worth keeping: a nudge when the last backup is over a month old. "Later" waits a week. */
async function backupCard(data) {
  const full = await kv.get("backupFull"), snooze = (await kv.get("backupSnooze")) || 0;
  const last = Math.max(full?.at || 0, data.backupMeta?.at || 0);
  const worth = data.sets.length >= 20 || data.days.length >= 14 || data.acts.length >= 10;
  if (!worth || Date.now() < snooze || (last && Date.now() - last < BACKUP_DAYS * 864e5)) return null;
  return section("Backup", el("div", { class: "card backup-card" },
    el("h3", { class: "card-title" }, last ? `Last backup ${timeAgo(last)}` : "This phone has never been backed up"),
    el("p", { class: "small" }, "Everything lives on this phone. Removing the app from the Home Screen or switching phones starts it empty, so keep a copy: one file with all of it, saved to Files or iCloud Drive."),
    el("div", { class: "btn-row" },
      el("button", { class: "btn accent", onclick: async () => {
        await shareOrDownload(JSON.stringify(await exportAll()), `workout_full_backup_${today()}.json`);
        await kv.set("backupFull", { at: Date.now(), sets: data.sets.length });
        toast("Backup saved"); emit("data");
      } }, "Save backup"),
      el("button", { class: "btn ghost", onclick: async () => { await kv.set("backupSnooze", Date.now() + 7 * 864e5); emit("data"); } }, "Later"))));
}

function headSub(ps) {
  const adj = { ease: " · eased week", repeat: " · repeat week", longer: " · long run +5" }[ps.week?.adjusted?.type] || "";
  if (ps.program === "lift") {
    if (ps.state === "before") return `${programName()} starts ${ps.daysToStart === 1 ? "tomorrow" : `in ${ps.daysToStart} days`}`;
    return `${programName()}${ps.week?.down ? " · down week" : ""}${adj}`;
  }
  return ps.state === "on" ? `${ps.phase?.name || ""} · ${ps.daysToRace} days to Bloomsday${ps.week.down ? " · down week" : ""}${adj}`
    : ps.state === "before" ? `${PLAN.name} starts in ${ps.daysToStart} days` : "Plan complete — pick the next goal";
}

// ── first run: what this phone follows ───────────────────────────────
function setupCard() {
  const opt = (cat, ic, title, sub, onclick) => el("button", { class: `row-btn setup-opt c-${cat}`, onclick },
    icon(ic, "kind-ico"), el("span", { class: "grow" }, el("strong", {}, title), el("span", { class: "muted small block" }, sub)), icon("chev"));
  return el("section", { class: "card setup-card" },
    cardHead("lift", "Set up this phone"),
    el("h3", { class: "card-title" }, "Which program should Today follow?"),
    el("p", { class: "muted small" }, "You can switch any time in Settings → Program. Everything you log counts either way."),
    el("div", { class: "stack" },
      opt("lift", "lift", "Lower body & core", "Four lifts a week, about 30 minutes each: glutes, legs and core with the home-gym dumbbells, barbell and bench. No run plan.", liftSetupSheet),
      opt("run", "run", "Bloomsday run plan + upper body", "Husky to Bloomsday 12K: four to five runs a week and two upper-body lifts.", async () => {
        await kv.set("setup", { program: "run", at: Date.now() });
        await saveSettings({ program: "run" }); resetPlanCache(); emit("data");
      })));
}

/** Pick the lift days, then start the lower body & core plan (this week if enough of it is left, else Monday). */
export function liftSetupSheet({ plan = LOWER_CORE_PLAN_NAME, onDone = null } = {}) {
  let days = liftOnly() && Array.isArray(state.settings.liftDays) ? [...state.settings.liftDays] : [0, 1, 3, 4];
  const startTxt = el("p", { class: "small" });
  const chips = el("div", { class: "chips-row day-chips", role: "group", "aria-label": "Lift days" });
  const draw = () => {
    clear(chips);
    DOW.forEach((name, i) => chips.appendChild(el("button", { class: `chip ${days.includes(i) ? "on" : ""}`, "aria-pressed": String(days.includes(i)),
      onclick: () => { days = days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort((a, b) => a - b); draw(); } }, name)));
    const st = suggestedStart(days);
    const n = Object.keys(activePlans()[plan] || BUILT_IN_PLANS[plan] || {}).length;
    startTxt.textContent = days.length < 2 ? "Pick at least two days." : `${days.length} days a week. Starts ${st === today() ? "today" : fmtDay(st)}.${n && days.length !== n ? ` The plan has ${n} days, so they rotate week to week.` : ""}`;
  };
  draw();
  sheet(plan === LOWER_CORE_PLAN_NAME ? "Lower body & core" : plan, el("div", { class: "stack" },
    el("p", {}, "Which days will you lift?"),
    chips,
    plan === LOWER_CORE_PLAN_NAME ? el("p", { class: "muted small" }, "Four days is the plan. Back-to-back days are fine: each day leads with different muscles.") : null,
    startTxt), {
    actions: [
      { label: "Cancel", kind: "ghost" },
      { label: "Start the plan", kind: "accent", onClick: async () => {
        if (days.length < 2) { toast("Pick at least two days"); return true; }
        if (!activePlans()[plan] && BUILT_IN_PLANS[plan]) { state.planEdits = { ...(state.planEdits || {}), [plan]: structuredClone(BUILT_IN_PLANS[plan]) }; await savePlans(); }
        await saveSettings({ program: "lift", liftPlan: plan, liftDays: [...days], programStart: suggestedStart(days) });
        await kv.set("setup", { program: "lift", at: Date.now() });
        resetPlanCache();
        toast(`${plan}: ${suggestedStart(days) === today() ? "starts today" : `starts ${fmtDay(suggestedStart(days))}`}`, 2500);
        emit("data"); onDone?.();
      } },
    ],
  });
}

function liftWeekTiles(data, d) {
  const mon = weekStart(d);
  const [row] = weekly(data.acts, data.sets, 1, d);
  const plannedLifts = [0, 1, 2, 3, 4, 5, 6].reduce((n, i) => n + sessionsFor(addDays(mon, i)).filter((x) => x.kind === "lift").length, 0);
  const tot = liftTotals(data.sets, mon, d);
  // No Strava: walks show up as steps and active calories from Apple Health instead.
  const wk = data.days.filter((x) => x.date >= mon && x.date <= d);
  const avg = (k) => { const v = wk.map((x) => x[k]).filter((x) => x > 0); return v.length ? Math.round(mean(v)) : null; };
  return el("div", { class: "tiles four" },
    statTile("Lifts", String(row.liftDays), `of ${plannedLifts}`),
    statTile("Sets", String(tot.sets), "this week"),
    data.acts.length ? statTile("Walks", fmtNum(row.walkMi, 1), "mi") : statTile("Steps", avg("steps") != null ? fmtNum(avg("steps")) : "—", "a day"),
    data.acts.length ? statTile("Runs", String(row.runs), `${row.miles} mi`) : statTile("Active", avg("energy") != null ? fmtNum(avg("energy")) : "—", "kcal a day"));
}

/** Last night's sleep score and tonight's bedtime; today's strain so far against a target set by this morning's recovery. */
function sleepStrainCard(data, d, ctx) {
  const s = state.settings;
  const strainOn = (day) => strainOf(ctx.loads.get(day) || 0);
  const nights = sleepNights(data.days, strainOn, s, addDays(d, -13), d);
  const last = nights.at(-1)?.date === d ? nights.at(-1) : null;
  const rs = recoveryScore(data.days, data.acts, d, s, ctx.form);
  if (!nights.length && !rs) return null;
  const target = strainTarget(rs?.level), now = strainOn(d);
  const rates = personalRates(data.acts, ctx.rest, ctx.max, d, s, matchLifts(data.acts, data.sets).byAct);
  const planned = strainOf(plannedLoad(sessionsFor(d), rates));
  const tomorrow = addDays(d, 1), run = sessionsFor(tomorrow).find((x) => x.kind === "run" || x.kind === "race");
  const starts = usualStarts(data.acts, d);
  const plan = bedtimePlan(data.days, nights, Math.max(now, planned), s, { date: d, runStart: run ? (weekday(tomorrow) >= 5 ? starts.weekend : starts.weekday) : null });
  const dial = (cls, p, num, label, sub) => el("div", { class: "dial" },
    ring(p, el("span", { class: "dial-num" }, num), { size: 58, w: 6, cls: `dial-ring ${cls}`, label: `${label} ${num}` }),
    el("div", {}, el("div", { class: "dial-label" }, label), el("div", { class: "dial-sub" }, sub)));
  return el("section", { class: "card dials" },
    cardHead("sleep", "Sleep and strain"),
    el("div", { class: "dial-row" },
      last ? dial(`lvl-${last.level}`, last.score, String(last.score), "Sleep", `${hm(last.slept)} of ${hm(last.need)} needed`)
        : dial("", 0, "—", "Sleep", "No sleep for last night yet"),
      dial("strain", (now / 21) * 100, fmtNum(now, 1), "Strain", target ? `Target ${target.lo}–${target.hi}` : "So far today")),
    target ? el("p", { class: "small" }, `${target.label} day: aim for strain ${target.lo}–${target.hi}. Today's plan comes to about ${fmtNum(planned, 0)}.`) : null,
    el("p", { class: "small bedtime" }, icon("moon"), el("span", {}, `Tonight: in bed by `, el("strong", {}, clockText(plan.bed)), ` for ${hm(plan.need)} of sleep, up at ${clockText(plan.wake)}${plan.forRun ? " for tomorrow's run" : ""}.${plan.debt ? ` That includes ${plan.debt} min of recent sleep debt.` : ""}`)),
    last ? el("p", { class: "muted small" }, last.parts.map((x) => `${x.label} ${x.score}`).join(" · ")) : null);
}

/** The daily check-in: tap what applies to the day (yesterday before noon). */
function journalCard(journal, d) {
  let day = new Date().getHours() < 12 ? addDays(d, -1) : d;
  const card = el("section", { class: "card journal" });
  const save = async (tags) => { Object.assign(journal, await setJournalDay(day, tags)); draw(); };
  const draw = () => {
    clear(card);
    const tags = journal[day];
    card.append(
      cardHead("journal", "Journal", el("button", { class: "link-btn", onclick: () => { day = day === d ? addDays(d, -1) : d; draw(); } }, day === d ? "Log yesterday" : "Log today")),
      el("h3", { class: "card-title" }, day === d ? "Today" : "Yesterday"),
      el("div", { class: "tag-chips" }, TAGS.map(([k, label]) => el("button", { class: `chip ${tags?.includes(k) ? "on" : ""}`, "aria-pressed": String(!!tags?.includes(k)),
        onclick: () => { const cur = new Set(tags || []); if (cur.has(k)) cur.delete(k); else cur.add(k); save([...cur]); } }, label))),
      el("div", { class: "row gap wrap" },
        el("span", { class: "muted small grow" }, tags ? (tags.length ? `Logged ${tags.length} for ${day === d ? "today" : "yesterday"}.` : "Logged: nothing to note.") : "Tap what applies."),
        tags ? null : el("button", { class: "btn small outline", onclick: () => save([]) }, "Nothing to note")),
      el("p", { class: "muted small" }, "After a few weeks, Stats → Recovery shows what each one does to the next morning."));
  };
  draw();
  return card;
}

function readinessCard(data, d, ctx, r) {
  const s = state.settings;
  const label = { good: "Ready", warn: "Go easy", bad: "Recover", unknown: "No data" }[r.level];
  const card = el("section", { class: `card readiness lvl-${r.level}` },
    cardHead("heart", "Readiness", statusChip(r.level, label)));
  // Recovery score: HRV, resting HR, sleep and training load in one 0–100 number, with two weeks of trend.
  const formOn = new Map(ctx.series.map((x) => [x.date, x.tsb]));
  const rs = recoveryScore(data.days, data.acts, d, s, ctx.form);
  if (rs) {
    const hist = [];
    for (let i = 13; i >= 0; i--) { const day = addDays(d, -i); const x = recoveryScore(data.days, data.acts, day, s, formOn.get(day) ?? null); if (x) hist.push(x.score); }
    card.appendChild(el("div", { class: "score-row" },
      ring(rs.score, el("span", { class: "score-num" }, String(rs.score)), { size: 64, w: 7, cls: `score-ring lvl-${rs.level}`, label: `Recovery score ${rs.score} out of 100` }),
      el("div", { class: "grow" },
        el("div", { class: "score-label" }, "Recovery score"),
        el("div", { class: "score-parts" }, rs.parts.map((p) => el("span", { class: "score-part" }, `${p.label} ${p.score}`)))),
      hist.length >= 3 ? el("div", { class: "score-trend", title: "Last 14 days" }, sparkline(hist, { w: 72, h: 28 })) : null));
  }
  card.appendChild(el("p", { class: "readiness-advice" }, r.advice));
  if (r.reasons.length) card.appendChild(el("ul", { class: "reasons" }, r.reasons.map((t) => el("li", {}, t))));
  const tiles = el("div", { class: "tiles three" });
  if (r.rhr) tiles.appendChild(statTile("Resting HR", String(Math.round(r.rhr.today)), `${signed(r.rhr.delta)} vs ${Math.round(r.rhr.base)}`, { subCls: r.rhr.delta >= 4 ? "t-warn" : "" }));
  if (r.hrv) tiles.appendChild(statTile("HRV", `${Math.round(r.hrv.now)}`, `ms · ${signed(r.hrv.pct)}%`, { subCls: r.hrv.pct <= -10 ? "t-warn" : "" }));
  if (r.sleep) tiles.appendChild(statTile("Sleep", hm(r.sleep.last ?? r.sleep.avg3), r.sleep.avg3 ? `3-night ${hm(r.sleep.avg3)}` : "last night"));
  if (tiles.childNodes.length) card.appendChild(tiles);
  const meta = data.healthMeta;
  const stale = !meta || (meta.to < d && Date.now() - meta.at > 12 * 3600 * 1000);
  if (stale) card.appendChild(el("div", { class: "row gap wrap" },
    el("span", { class: "muted small grow" }, meta ? `Health data through ${fmtDay(meta.to)}.` : "Run the “Health → Workout” shortcut, then paste."),
    el("button", { class: "btn small outline", onclick: () => pasteHealth() }, icon("clipboard"), "Paste Health")));
  return card;
}

/** A key run missed earlier this week: move it to a free day, or let it go (never stack it). */
function adaptCard(data, d) {
  const missed = missedKeyRuns(data, d);
  if (!missed.length) return null;
  const se = missed[0];
  const t = moveTargets(data, d, se);
  const to = t.best[0] || t.ok[0];
  const dayName = (iso) => (iso === d ? "today" : DOW[weekday(iso)]);
  return el("section", { class: "card adapt" },
    cardHead("run", `Missed ${DOW[weekday(se.date)]}`),
    el("h3", { class: "card-title" }, se.title),
    el("p", { class: "muted small" }, to
      ? `It can move to ${dayName(to)}${t.best[0] ? "" : " (next to another hard day, so keep it controlled)"}. Or let it go: the plan says skip, don't stack.`
      : "No free day left this week without stacking it on another hard day. Let it go: the plan says skip, don't stack."),
    el("div", { class: "btn-row" },
      to ? el("button", { class: "btn accent", onclick: async () => { await moveSession(se.id, to); emit("data"); } }, `Move to ${dayName(to)}`) : null,
      el("button", { class: "btn ghost", onclick: async () => { await setCheck(se.id, false); emit("data"); } }, "Let it go")));
}

/** A run that bad weather threatens: do it on the BikeErg, move it to a drier day, or keep it. */
function weatherCard(f, d, fc) {
  const se = f.session, b = f.bad;
  const dayName = (iso) => (iso === d ? "today" : iso === addDays(d, 1) ? "tomorrow" : DOW[weekday(iso)]);
  const when = dayName(f.day).replace(/^./, (c) => c.toUpperCase());
  const feels = b.feels < b.lo - 3 ? `, feels like ${b.feels}°F` : "";
  return el("section", { class: `card weather wx-${b.kind}` },
    cardHead("weather", `Weather · ${when} ${spanText(f.win.a, f.win.b)}`),
    el("h3", { class: "card-title" }, se.title),
    el("p", { class: "small" }, `${b.label}: ${b.why}. ${b.lo}°F${feels}.`),
    el("div", { class: "btn-row" },
      el("button", { class: "btn accent", onclick: async () => { await swapSession(se.id, b.label); toast("On the BikeErg instead"); emit("data"); } }, icon("erg"), "BikeErg instead"),
      f.alt ? el("button", { class: "btn outline", onclick: async () => { await moveSession(se.id, f.alt.day); toast(`Moved to ${fmtDay(f.alt.day)}`); emit("data"); } }, `Move to ${dayName(f.alt.day)}`) : null,
      el("button", { class: "btn ghost", onclick: async () => {
        const k = (await kv.get("weatherKeep")) || {}; k[se.id] = Date.now(); await kv.set("weatherKeep", k); emit("data");
      } }, "Keep it")),
    f.alt ? el("p", { class: "muted small" }, `${dayName(f.alt.day).replace(/^./, (c) => c.toUpperCase())} at your usual time: ${f.alt.brief}.`) : null,
    el("p", { class: "muted small wx-credit" }, `${fc.place ? `${fc.place} · ` : ""}forecast by `,
      el("a", { href: "https://open-meteo.com/", target: "_blank", rel: "noopener" }, "Open-Meteo"), `, ${timeAgo(fc.at)}`));
}

// Check the forecast in the background (it's on file from the last hour, or fetched now) and redraw if the flags change.
let weatherCheckedAt = 0;
function checkWeather(data, d, keep, shown) {
  if (Date.now() - weatherCheckedAt < 5 * 60 * 1000) return;
  weatherCheckedAt = Date.now();
  const sig = (xs) => xs.map((f) => `${f.session.id}:${f.bad.kind}:${f.alt?.day || ""}`).join("|");
  refreshForecast().then((fc) => { if (fc && sig(weatherFlags(data, fc, { date: d, keep })) !== sig(shown)) emit("data"); }).catch(() => {});
}

function sessionCard(se, st, rd) {
  // A lift on a low-readiness day: say up front what the logger will trim.
  const n = se.sets || 3;
  const trim = se.kind === "lift" && !st && state.settings.readyLifts !== "off" && (rd?.level === "bad" || rd?.level === "warn")
    ? (rd.level === "bad" ? `Recovery day: the logger will cap it at ${trimSets(n, "recover")} sets per exercise, about 10% lighter.`
      : trimSets(n, "easy") < n ? "Go-easy day: the logger will drop one set per exercise and hold the weights." : "Go-easy day: the logger will hold the weights.") : null;
  const card = el("section", { class: `card session kind-${se.kind} c-${KIND_CAT[se.kind] || "other"}` },
    el("div", { class: "session-head" },
      icon(KIND_ICON[se.kind] || "wave", "kind-ico"),
      el("div", { class: "grow" }, el("div", { class: "card-title" }, se.title), se.optional ? el("span", { class: "chip" }, "Optional") : null,
        se.movedFrom ? el("span", { class: "muted small block" }, `Moved from ${fmtDay(se.movedFrom)}`) : null,
        se.swap ? el("span", { class: "muted small block" }, `In place of the run: ${se.swap.reason.toLowerCase() || "weather"}`) : null),
      st ? statusChip(st, st === "done" ? "Done" : "Skipped") : null),
    el("p", { class: "muted small" }, se.detail),
    trim ? el("p", { class: "small trim-note" }, icon("heart"), trim) : null);
  const row = el("div", { class: "btn-row" });
  if (se.kind === "erg" && !st) row.appendChild(el("a", { class: `btn ${se.optional ? "outline" : "accent"}`, href: `#run/coach/${enc(se.id)}` }, icon("play"), "Coach me"));
  if (se.kind === "lift" && !st) {
    const t = liftTarget(se.lift);
    if (state.activeSession) row.appendChild(el("a", { class: "btn accent", href: "#lift/session" }, "Resume lift"));
    else if (t) row.appendChild(el("button", { class: "btn accent", onclick: () => startSession(t.plan, t.day, { setsOverride: se.sets, planSessionId: se.id }) }, icon("play"), `Start ${t.day.split(" · ")[0]}`));
  } else if (!st) row.appendChild(el("button", { class: "btn outline", onclick: async () => { await setCheck(se.id, true); emit("data"); } }, icon("check"), "Done"));
  if (!st) row.appendChild(el("button", { class: "btn ghost", onclick: async () => { await setCheck(se.id, false); emit("data"); } }, "Skip"));
  else row.appendChild(el("button", { class: "btn ghost small", onclick: async () => { await setCheck(se.id, null); emit("data"); } }, "Undo"));
  if (se.swap && !st) row.appendChild(el("button", { class: "btn ghost", onclick: async () => { await swapSession(se.id, null); emit("data"); } }, "Run it after all"));
  card.appendChild(row);
  return card;
}

function weekStrip(data, d) {
  const mon = weekStart(d);
  const strip = el("div", { class: "week-strip", role: "list" });
  for (let i = 0; i < 7; i++) {
    const day = addDays(mon, i);
    const acts = data.actsByDate.get(day) || [], sets = data.setsByDate.get(day) || [];
    const items = sessionsFor(day).map((se) => ({ se, st: completion(se, acts, sets, data.checks) })).filter((x) => !x.se.optional || x.st === "done");
    const desc = items.map((x) => `${x.se.title}: ${x.st || (day < d ? "missed" : "planned")}`).join("; ") || "Rest";
    strip.appendChild(el("button", { class: `wk-day ${day === d ? "today" : ""} ${day < d ? "past" : ""}`, role: "listitem", "aria-label": `${DOW[i]} ${parseDate(day).getDate()}: ${desc}`,
      onclick: () => daySheet(day, data) },
      el("span", { class: "wk-dow" }, DOW[i][0]),
      el("span", { class: "wk-num" }, String(parseDate(day).getDate())),
      el("span", { class: "wk-dots", "aria-hidden": "true" }, items.length ? items.map((x) =>
        el("span", { class: `wk-dot k-${x.se.kind} ${x.st === "done" ? "done" : x.st === "skipped" ? "skipped" : day < d ? "missed" : ""}` })) : el("span", { class: "wk-rest" }, "–"))));
  }
  return section("This week", strip, el("p", { class: "legend small" },
    el("span", { class: "legend-item" }, el("span", { class: "wk-dot done" }), "done"),
    el("span", { class: "legend-item" }, el("span", { class: "wk-dot" }), "planned"),
    el("span", { class: "legend-item" }, el("span", { class: "wk-dot missed" }), "missed"),
    el("span", { class: "legend-item" }, el("span", { class: "wk-dot skipped" }), "skipped")));
}

function weekTiles(data, d) {
  const [row] = weekly(data.acts, data.sets, 1, d);
  const planned = plannedRunMinutes(d);
  const plannedLifts = [0, 1, 2, 3, 4, 5, 6].reduce((n, i) => n + sessionsFor(addDays(weekStart(d), i)).filter((x) => x.kind === "lift").length, 0);
  return el("div", { class: "tiles four" },
    statTile("Run min", `${row.runMin}`, planned ? `of ${planned}` : ""),
    statTile("Runs", String(row.runs), `${row.miles} mi`),
    statTile("Long", row.longestMin ? `${row.longestMin}` : "—", "min"),
    statTile("Lifts", String(row.liftDays), `of ${plannedLifts}`));
}

function daySheet(day, data) {
  const acts = data.actsByDate.get(day) || [], sets = data.setsByDate.get(day) || [];
  const body = el("div", { class: "stack" });
  const sess = sessionsFor(day);
  if (!sess.length) body.appendChild(el("p", { class: "muted" }, "Rest day."));
  for (const se of sess) {
    const st = completion(se, acts, sets, data.checks);
    body.appendChild(el("div", { class: "list-row" }, icon(KIND_ICON[se.kind] || "wave"),
      el("span", { class: "grow" }, el("strong", {}, se.title), se.optional ? el("span", { class: "muted small" }, " · optional") : null,
        el("span", { class: "muted small block" }, se.detail)),
      st ? statusChip(st, st === "done" ? "Done" : "Skipped") : null));
  }
  body.appendChild(el("a", { class: "btn outline full", href: `#log/day/${day}`, onclick: () => sh.close() }, "Open the day's log"));
  const sh = sheet(fmtLong(day), body);
}

async function pipesRow(data) {
  const p = await pipeStatus(data);
  const pipe = (label, ic, st, action, onClick) => el("button", { class: `pipe ${st.ok ? "ok" : "todo"}`, onclick: onClick },
    icon(ic), el("span", { class: "pipe-text" }, el("strong", {}, label), el("span", { class: "small" }, st.text)),
    el("span", { class: "pipe-action" }, action));
  // A lifting-only phone without Strava gets everything it needs from Apple Health: no Connect nag.
  const strava = !liftOnly() || p.strava.ok;
  return section("Data", el("div", { class: "pipes card" },
    strava ? pipe("Strava", "sync", p.strava, p.strava.ok ? "Sync" : "Connect", () => (p.strava.ok ? syncStrava() : (location.hash = "#settings"))) : null,
    pipe("Apple Health", "heart", p.health, "Paste", () => pasteHealth())));
}
