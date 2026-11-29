// quicklog.js — log a few sets of one exercise without starting a session.
import { el, toast, today, emit } from "../util.js";
import { state } from "../store.js";
import { sets as setsDB } from "../db.js";
import { libraryList } from "../library.js";
import { pageHead, autocomplete, stepper, backLink } from "./common.js";

let draft = null;

export async function render(root) {
  draft ||= { exercise: "", rows: [{ reps: "", weight: "", rpe: "" }] };
  root.appendChild(backLink("Lift", "#lift"));
  root.appendChild(pageHead("Quick log", "One exercise, a few sets — saved to today."));
  const name = el("input", { class: "text-input", placeholder: "Exercise", value: draft.exercise, onchange: () => { draft.exercise = name.value; } });
  root.appendChild(el("label", { class: "field-label" }, "Exercise"));
  root.appendChild(name);
  autocomplete(name, () => libraryList().filter((e) => e.group !== "warmup"), (n) => { draft.exercise = n; });
  const list = el("div", { class: "card" });
  const paint = () => {
    list.innerHTML = "";
    list.appendChild(el("div", { class: "set-head ql" }, el("span", {}, "#"), el("span", {}, "Reps"), el("span", {}, "Weight"), el("span", {}, "RPE")));
    draft.rows.forEach((r, i) => list.appendChild(el("div", { class: "set-row ql" },
      el("span", { class: "set-num" }, String(i + 1)),
      stepper({ value: r.reps, step: +state.settings.repIncrement || 1, label: "reps", inputmode: "numeric", onChange: (v) => { r.reps = v; } }),
      stepper({ value: r.weight, step: +state.settings.weightIncrement || 5, label: "weight", onChange: (v) => { r.weight = v; } }),
      el("select", { class: "rpe", onchange: (e) => { r.rpe = e.target.value; } }, el("option", { value: "" }, "—"),
        ...[10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6].map((x) => el("option", { value: String(x), selected: String(r.rpe) === String(x) }, String(x)))))));
    list.appendChild(el("button", { class: "link-btn", onclick: () => { draft.rows.push({ reps: "", weight: draft.rows.at(-1)?.weight || "", rpe: "" }); paint(); } }, "+ Add set"));
  };
  paint();
  root.appendChild(list);
  root.appendChild(el("button", { class: "btn accent full big", onclick: async () => {
    const ex = (name.value || draft.exercise).trim();
    if (!ex) { toast("Pick an exercise"); return; }
    let n = 0;
    for (const [i, r] of draft.rows.entries()) {
      if (!(+r.reps > 0)) continue;
      await setsDB.add({ date: today(), workoutName: "Quick Log", exercise: ex, setNum: i + 1, reps: +r.reps, weight: parseFloat(r.weight) || 0,
        rpe: parseFloat(r.rpe) || null, notes: "", synced: 0, loggedAt: Date.now() });
      n++;
    }
    if (!n) { toast("Enter reps for at least one set"); return; }
    draft = null; emit("data"); toast(`Saved ${n} set${n > 1 ? "s" : ""}`); location.hash = "#lift";
  } }, "Save"));
}
