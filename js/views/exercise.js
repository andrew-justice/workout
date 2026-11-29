// exercise.js — one lift's whole history: best numbers, estimated 1RM and top set over time,
// volume per session, the next target, and every session.
import { el, fmtNum, fmtShort, relDay } from "../util.js";
import { state, activePlans } from "../store.js";
import { loadAll } from "../data.js";
import { exerciseHistory, nextTarget, e1rm, workingSets } from "../analytics.js";
import { canon, classify, GROUP_LABEL } from "../library.js";
import { equipFor } from "../equipment.js";
import { lineChart, columnChart, chartCard } from "../charts.js";
import { section, statTile, backLink, emptyState } from "./common.js";

const md = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

export async function render(root, { name }) {
  const data = await loadAll();
  const key = canon(name);
  const hist = exerciseHistory(workingSets(data.sets), key);
  const back = state.prevHash && !state.prevHash.startsWith("#stats/ex/") ? state.prevHash : "#stats";
  root.appendChild(backLink(back.startsWith("#log") ? "Log" : back.startsWith("#lift") ? "Lift" : "Stats", back));
  const display = hist.at(-1)?.sets.at(-1)?.exercise || name;
  const { primary, secondary } = classify(display);
  root.appendChild(el("div", { class: "page-head" },
    el("div", { class: "eyebrow" }, [GROUP_LABEL[primary] || primary, ...secondary.map((g) => GROUP_LABEL[g] || g)].filter(Boolean).join(" · ")),
    el("h1", { class: "page-title tight" }, display)));
  if (!hist.length) { root.appendChild(emptyState("No sets of this exercise logged yet.")); return; }

  const best = hist.reduce((b, h) => (h.e1rm > (b?.e1rm || 0) ? h : b), null);
  const bestSet = best ? best.sets.reduce((x, s) => (e1rm(s.weight, s.reps) > e1rm(x.weight, x.reps) ? s : x), best.sets[0]) : null;
  const heaviest = Math.max(...hist.flatMap((h) => h.sets.map((s) => +s.weight || 0)));
  const last = hist.at(-1);
  root.appendChild(el("div", { class: "tiles two" },
    statTile("Best e1RM", best?.e1rm ? `${Math.round(best.e1rm)}` : "—", best?.e1rm ? `lb · ${md(best.date)}` : "12 reps or fewer"),
    statTile("Best set", bestSet ? `${fmtNum(+bestSet.weight)} × ${bestSet.reps}` : "—", bestSet ? `lb × reps · ${md(best.date)}` : ""),
    statTile("Heaviest", heaviest ? fmtNum(heaviest) : "BW", "lb"),
    statTile("Sessions", String(hist.length), `last ${relDay(last.date)}`)));

  // What to do next time, if it's in the plan you're running.
  const plans = activePlans();
  const item = Object.values(plans[state.settings.liftPlan] || {}).flat().find((it) => canon(it.exercise) === key)
    || Object.values(plans).flatMap((p) => Object.values(p).flat()).find((it) => canon(it.exercise) === key);
  if (item) {
    const t = nextTarget(item, hist, +state.settings.weightIncrement || 5, { equip: equipFor(item.exercise) });
    root.appendChild(el("p", { class: `callout ${t.up ? "up" : "info"}` }, el("span", {}, el("strong", {}, "Next time: "), t.text)));
  }

  const withE = hist.filter((h) => h.e1rm > 0);
  if (withE.length >= 2) {
    root.appendChild(chartCard("Estimated 1RM and top set", "Per session. The estimate (Epley) uses sets of 12 reps or fewer.",
      lineChart({ series: [
        { name: "Est. 1RM", points: withE.map((h) => ({ x: h.date, y: Math.round(h.e1rm) })) },
        { name: "Top set weight", cls: "line-muted", points: withE.map((h) => ({ x: h.date, y: +h.top.weight || 0 })) },
      ], fmt: (v) => fmtNum(v) }),
      { cols: ["Date", "Est. 1RM", "Top set"], rows: withE.slice().reverse().map((h) => [md(h.date), Math.round(h.e1rm), `${fmtNum(+h.top.weight)}×${h.top.reps}`]) }));
  }
  if (hist.length >= 2) {
    const recent = hist.slice(-16);
    root.appendChild(chartCard("Volume per session", "Weight × reps over every set, in lb.",
      columnChart({ data: recent.map((h) => ({ label: md(h.date), value: h.volume, tip: `${fmtShort(h.date)} · ${h.sets.length} sets` })), fmt: (v) => fmtNum(v) }),
      { cols: ["Date", "Sets", "Volume (lb)"], rows: recent.slice().reverse().map((h) => [md(h.date), h.sets.length, fmtNum(h.volume)]) }));
  }

  root.appendChild(section("Every session", el("div", { class: "card table-wrap" }, el("table", { class: "data-table" },
    el("thead", {}, el("tr", {}, ["Date", "Sets", "e1RM"].map((h) => el("th", {}, h)))),
    el("tbody", {}, hist.slice().reverse().map((h) => el("tr", {},
      el("td", {}, el("a", { href: `#log/day/${h.date}` }, md(h.date))),
      el("td", { class: "mono wrap" }, h.sets.map((s) => `${fmtNum(+s.weight)}×${s.reps}${s.rpe ? `@${s.rpe}` : ""}`).join("  ")),
      el("td", { class: "mono" }, h.e1rm ? String(Math.round(h.e1rm)) : "—"))))))));
}
