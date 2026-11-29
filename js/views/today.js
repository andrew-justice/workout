// today.js — the daily screen: readiness, today's sessions, the week, last run, coach notes, data pipes.
import { el, today, fmtLong, addDays, weekStart, DOW, relDay, mi, fmtDur, pace, paceFromSpeed, sheet, emit, signed, fmtDay, parseDate } from "../util.js";
import { state } from "../store.js";
import { kv } from "../db.js";
import { loadAll, setCheck, streamsFor } from "../data.js";
import { sessionsFor, planStatus, plannedRunMinutes, PLAN } from "../plans/run-plan.js";
import { readiness, completion, analyzeRun, coachNotes, weekly, isRun, liftInsights } from "../analytics.js";
import { section, icon, statusChip, gradeChip, statTile, KIND_ICON, emptyState } from "./common.js";
import { liftTarget } from "./lift.js";
import { startSession } from "./session.js";
import { briefCard, plannedFor } from "./run.js";
import { syncStrava, pasteHealth, pipeStatus } from "../actions.js";

const enc = encodeURIComponent;
const hm = (min) => (min == null ? "—" : `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`);

export async function render(root) {
  const data = await loadAll();
  const s = state.settings, d = today();
  const ps = planStatus(d);

  root.appendChild(el("div", { class: "page-head" },
    el("div", { class: "eyebrow" }, fmtLong(d)),
    el("h1", { class: "page-title" }, ps.state === "on" ? `Week ${ps.week.n}` : "Today"),
    el("p", { class: "page-sub" }, ps.state === "on" ? `${ps.phase?.name || ""} · ${ps.daysToRace} days to Bloomsday${ps.week.down ? " · down week" : ""}`
      : ps.state === "before" ? `${PLAN.name} starts in ${ps.daysToStart} days` : "Plan complete — pick the next goal")));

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

  root.appendChild(readinessCard(data, d));

  // Today's sessions
  const sess = sessionsFor(d);
  const dayActs = data.actsByDate.get(d) || [], daySets = data.setsByDate.get(d) || [];
  const list = el("div", { class: "stack" });
  for (const se of sess) {
    if (se.kind === "run" || se.kind === "race") { list.appendChild(briefCard(se, d, data, { compact: true })); continue; }
    list.appendChild(sessionCard(se, completion(se, dayActs, daySets, data.checks)));
  }
  if (!sess.length) list.appendChild(emptyState(ps.state === "on" ? "Nothing prescribed today." : "No plan for today."));
  root.appendChild(section("Today", list));

  root.appendChild(weekStrip(data, d));
  if (ps.state === "on") root.appendChild(weekTiles(data, d));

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
  const notes = coachNotes({ acts: data.acts, sets: data.sets, days: data.days, date: d, settings: s, weeklyRows: rows,
    plannedNow: plannedRunMinutes(d), plannedPrev: plannedRunMinutes(addDays(d, -7)) });
  // The most pressing lift check-in (a lift dropping or stuck) joins the notes; the rest live in Stats.
  for (const n of liftInsights(data.sets, d).filter((x) => x.key && x.kind === "warn").slice(0, 1)) notes.push({ kind: "warn", tag: n.tag, text: n.text });
  if (notes.length) {
    root.appendChild(section("Coach", el("div", { class: "notes" }, notes.map((n) =>
      el("div", { class: `note note-${n.kind}` }, icon(n.kind === "warn" ? "alert" : n.kind === "up" ? "check" : "info"),
        el("div", {}, el("span", { class: "note-tag" }, n.tag), el("span", {}, n.text)))))));
  }

  root.appendChild(await pipesRow(data));
}

function readinessCard(data, d) {
  const s = state.settings;
  const r = readiness(data.days, data.acts, d, s);
  const label = { good: "Ready", warn: "Go easy", bad: "Recover", unknown: "No data" }[r.level];
  const card = el("section", { class: `card readiness lvl-${r.level}` },
    el("div", { class: "readiness-head" }, el("h3", { class: "card-title" }, "Readiness"), statusChip(r.level, label)),
    el("p", { class: "readiness-advice" }, r.advice));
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

function sessionCard(se, st) {
  const card = el("section", { class: `card session kind-${se.kind}` },
    el("div", { class: "session-head" },
      icon(KIND_ICON[se.kind] || "wave", "kind-ico"),
      el("div", { class: "grow" }, el("div", { class: "card-title" }, se.title), se.optional ? el("span", { class: "chip" }, "Optional") : null),
      st ? statusChip(st, st === "done" ? "Done" : "Skipped") : null),
    el("p", { class: "muted small" }, se.detail));
  const row = el("div", { class: "btn-row" });
  if (se.kind === "lift" && !st) {
    const t = liftTarget(se.lift);
    if (state.activeSession) row.appendChild(el("a", { class: "btn accent", href: "#lift/session" }, "Resume lift"));
    else if (t) row.appendChild(el("button", { class: "btn accent", onclick: () => startSession(t.plan, t.day, { setsOverride: se.sets, planSessionId: se.id }) }, icon("play"), `Start ${t.day.split(" · ")[0]}`));
  } else if (!st) row.appendChild(el("button", { class: "btn outline", onclick: async () => { await setCheck(se.id, true); emit("data"); } }, icon("check"), "Done"));
  if (!st) row.appendChild(el("button", { class: "btn ghost", onclick: async () => { await setCheck(se.id, false); emit("data"); } }, "Skip"));
  else row.appendChild(el("button", { class: "btn ghost small", onclick: async () => { await setCheck(se.id, null); emit("data"); } }, "Undo"));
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
  return section("Data", el("div", { class: "pipes card" },
    pipe("Strava", "sync", p.strava, p.strava.ok ? "Sync" : "Connect", () => (p.strava.ok ? syncStrava() : (location.hash = "#settings"))),
    pipe("Apple Health", "heart", p.health, "Paste", () => pasteHealth())));
}
