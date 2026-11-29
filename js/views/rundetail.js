// rundetail.js — one activity: stats, verdict vs prescription, HR over time, zones, splits, laps.
import { el, clear, fmtLong, mi, ft, fmtDur, pace, paceFromSpeed, fmtNum, toast } from "../util.js";
import { state } from "../store.js";
import { loadAll } from "../data.js";
import { isConnected, fetchDetail, getStreams } from "../strava.js";
import { analyzeRun, isRun } from "../analytics.js";
import { xyChart, downsample, segBar, chartCard, routeMap } from "../charts.js";
import { section, statTile, gradeChip, backLink, emptyState, icon } from "./common.js";
import { plannedFor } from "./run.js";
import { refreshDerived } from "../derive.js";
import { activities as actDB } from "../db.js";
import { ergSessions } from "../insights.js";

export async function render(root, { id }) {
  const data = await loadAll();
  let act = data.acts.find((a) => a.id === id);
  const back = state.prevHash && !state.prevHash.startsWith("#run/a/") ? state.prevHash : "#run";
  root.appendChild(backLink(back.startsWith("#log") ? "Log" : back.startsWith("#today") ? "Today" : back.startsWith("#stats") ? "Stats" : "Run", back));
  if (!act) { root.appendChild(emptyState("That activity isn't on this phone. Sync Strava and try again.")); return; }
  const s = state.settings;
  const run = isRun(act);
  const time = act.start ? new Date(act.start).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
  root.appendChild(el("div", { class: "page-head" },
    el("div", { class: "eyebrow" }, `${fmtLong(act.date)}${time ? ` · ${time}` : ""} · ${act.sport}`),
    el("h1", { class: "page-title tight" }, act.name)));
  // The route's shape, Strava-style: drawn from the activity's summary line, with no map service involved.
  const route = act.poly ? routeMap(act.poly, { w: 360, h: 190, pad: 18, label: `${act.name}: route`, cls: "route-big" }) : null;
  if (route) root.appendChild(el("div", { class: "route-hero" }, route));

  const tiles = el("div", { class: "tiles three stat-grid" });
  const paint = () => {
    clear(tiles);
    const erg = ergSessions([act])[0];
    const p = paceFromSpeed(act.avgSpeed);
    const items = [
      act.distance ? ["Distance", `${mi(act.distance).toFixed(2)}`, "mi"] : null,
      ["Time", fmtDur(act.moving), act.elapsed > act.moving + 60 ? `${fmtDur(act.elapsed)} elapsed` : "moving"],
      run && p ? ["Pace", pace(p), "/mi"] : null,
      act.avgHr ? ["Avg HR", String(Math.round(act.avgHr)), act.maxHr ? `max ${Math.round(act.maxHr)}` : "bpm"] : null,
      act.elev ? ["Climb", fmtNum(ft(act.elev)), "ft"] : null,
      run && (act.drv?.cad || act.cadence) ? ["Cadence", String(act.drv?.cad || Math.round(act.cadence * 2)), "spm"] : null,
      run && act.drv?.ef ? ["Efficiency", act.drv.ef.toFixed(2), "m per beat"] : null,
      run && act.drv?.hrr ? ["HR recovery", `−${act.drv.hrr.hrr}`, "bpm in 60 s"] : null,
      erg?.watts ? ["Power", String(Math.round(erg.watts)), erg.estimated ? "W avg, from pace" : "W avg"] : null,
      erg?.split ? ["Split", fmtDur(erg.split), erg.splitLabel] : null,
      act.drv?.load ? ["Load", String(Math.round(act.drv.load)), "TRIMP"] : null,
      act.calories ? ["Energy", fmtNum(act.calories), "kcal"] : null,
      act.suffer ? ["Effort", String(act.suffer), "relative"] : null,
    ].filter(Boolean);
    for (const [l, v, sub] of items) tiles.appendChild(statTile(l, v, sub));
  };
  paint();
  root.appendChild(tiles);

  const verdict = el("section", { class: "card verdict" }, el("p", { class: "muted" }, "Analyzing…"));
  if (run) root.appendChild(verdict);
  const detailHost = el("div", {});
  root.appendChild(detailHost);
  root.appendChild(el("a", { class: "strava-link", href: `https://www.strava.com/activities/${act.id}`, target: "_blank", rel: "noopener" }, "View on Strava"));

  // Pull laps/splits and streams on demand (cached after the first look).
  let st = null;
  const connected = await isConnected();
  try {
    if (connected && !act.detailAt) { act = await fetchDetail(act.id); paint(); }
    st = await getStreams(act.id, { fetchIfMissing: connected });
    // A stream that just arrived sharpens the load, efficiency and recovery numbers.
    if (st && !act.drv?.stream) { await refreshDerived({ ids: [act.id], force: true }); act = (await actDB.get(act.id)) || act; paint(); }
  } catch (e) { toast(e.message || "Couldn't load the run's detail", 4000); }
  if (!run) { verdict.remove(); renderCharts(detailHost, act, st, null); return; }

  const planned = plannedFor(act);
  const v = analyzeRun(act, st, planned, s);
  clear(verdict).appendChild(el("div", { class: "verdict-head" }, gradeChip(v.grade),
    el("div", {}, el("div", { class: "card-title" }, v.title), planned ? el("div", { class: "muted small" }, `Prescribed: ${planned.title}`) : el("div", { class: "muted small" }, "Not a planned run"))));
  if (act.drv?.hrr) v.lines.push(`Heart rate dropped ${act.drv.hrr.hrr} bpm in the minute after each hard rep (median of ${act.drv.hrr.n}). Bigger drops mean fitter.`);
  if (v.lines.length) verdict.appendChild(el("ul", { class: "verdict-lines" }, v.lines.map((l) => el("li", {}, l))));
  if (!st) verdict.appendChild(el("p", { class: "muted small" }, connected ? "No heart-rate stream for this one, so the grade uses average HR." : "Connect Strava for the full breakdown."));
  renderCharts(detailHost, act, st, v);
}

function renderCharts(host, act, st, v) {
  const s = state.settings;
  if (st?.hr && st?.t) {
    const pts = downsample(st.t.map((t) => t / 60), st.hr, 300);
    const type = v?.type;
    const isThr = type === "threshold";
    const isEasy = ["easy", "long", "rw", "check"].includes(type);
    host.appendChild(chartCard("Heart rate", isEasy ? `The line is your ${s.easyCap} cap.` : isThr ? `Band: threshold ${s.thrLo}–${s.thrHi}.` : "",
      xyChart({ points: pts, height: 160, xFmt: (m) => `${Math.round(m)} min`, yFmt: (h) => `${Math.round(h)}`,
        ref: isEasy ? { y: s.easyCap, label: `${s.easyCap}` } : null, band: isThr ? { lo: s.thrLo, hi: s.thrHi } : null, label: "Heart rate over the run" }),
      { cols: ["Minute", "HR"], rows: downsample(st.t.map((t) => t / 60), st.hr, 40).map((p) => [Math.round(p.x), Math.round(p.y)]) }));
  }
  if (v?.zones) {
    const cls = ["z1", "z2", "z3", "z4"];
    host.appendChild(section("Time in zones", el("div", { class: "card" },
      segBar(v.zones.map((z, i) => ({ label: z.label, value: Math.round(z.sec), cls: cls[i] })), (sec) => fmtDur(sec)))));
  }
  const splits = v?.splits?.length ? v.splits : null;
  if (splits) {
    host.appendChild(section("Mile splits", el("div", { class: "card table-wrap" }, el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ["Mile", "Pace", "Grade-adj.", "HR", "Climb"].map((h) => el("th", {}, h)))),
      el("tbody", {}, splits.map((sp) => el("tr", {},
        el("td", {}, sp.partial ? `${sp.n}*` : String(sp.n)), el("td", { class: "mono" }, pace(sp.pace)), el("td", { class: "mono" }, pace(sp.gap)),
        el("td", { class: "mono" }, sp.hr ? String(Math.round(sp.hr)) : "—"), el("td", { class: "mono" }, `+${Math.round(sp.gainFt)}/−${Math.round(sp.lossFt)}`)))))),
      splits.some((x) => x.partial) ? el("p", { class: "muted small" }, "* partial mile. Grade-adjusted pace is your flat-ground equivalent (Minetti).") : el("p", { class: "muted small" }, "Grade-adjusted pace is your flat-ground equivalent (Minetti).")));
  } else if (act.splits?.length) {
    host.appendChild(section("Mile splits", el("div", { class: "card table-wrap" }, el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ["Mile", "Pace", "Grade-adj.", "HR"].map((h) => el("th", {}, h)))),
      el("tbody", {}, act.splits.map((sp) => el("tr", {}, el("td", {}, String(sp.n)), el("td", { class: "mono" }, pace(paceFromSpeed(sp.avgSpeed))),
        el("td", { class: "mono" }, sp.gapSpeed ? pace(paceFromSpeed(sp.gapSpeed)) : "—"), el("td", { class: "mono" }, sp.avgHr ? String(Math.round(sp.avgHr)) : "—"))))))));
  }
  const laps = (act.laps || []).filter((l) => l.moving > 0);
  if (laps.length > 1) {
    host.appendChild(section("Laps", el("div", { class: "card table-wrap" }, el("table", { class: "data-table" },
      el("thead", {}, el("tr", {}, ["Lap", "Miles", "Time", "Pace", "HR avg/max"].map((h) => el("th", {}, h)))),
      el("tbody", {}, laps.map((l, i) => el("tr", {}, el("td", {}, String(i + 1)), el("td", { class: "mono" }, `${mi(l.dist).toFixed(2)}`),
        el("td", { class: "mono" }, fmtDur(l.moving)), el("td", { class: "mono" }, pace(paceFromSpeed(l.avgSpeed))),
        el("td", { class: "mono" }, l.avgHr ? `${Math.round(l.avgHr)}/${Math.round(l.maxHr || 0)}` : "—"))))))));
  }
  const be = (act.bestEfforts || []).filter((b) => ["400m", "1/2 mile", "1k", "1 mile", "2 mile", "5k", "10k"].includes(b.name.toLowerCase()));
  if (be.length) host.appendChild(section("Best efforts in this run", el("div", { class: "chips-wrap" },
    be.map((b) => el("span", { class: "chip" }, el("strong", {}, b.name), ` ${fmtDur(b.time)}`)))));
  if (!st && !act.splits?.length && !laps.length) host.appendChild(el("p", { class: "muted small" }, icon("info"), " Splits and heart-rate detail appear after Strava sync."));
}

