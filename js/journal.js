// journal.js — a quick daily check-in (alcohol, late caffeine, a late meal, a stressful day...) and, after a
// few weeks of it, what each one does to the next morning: recovery, HRV, resting HR and sleep.
// Stored in kv "journal" as {date: [tag keys]}; an empty list means "logged, nothing to note".
import { kv } from "./db.js";
import { addDays, mean } from "./util.js";

export const TAGS = [
  ["alcohol", "Alcohol"], ["caffeine", "Caffeine after 2 PM"], ["lateMeal", "Late meal"], ["screens", "Screens in bed"],
  ["stress", "Stressful day"], ["lateWorkout", "Late workout"], ["travel", "Travel"], ["nap", "Nap"], ["sore", "Sore"], ["sick", "Feeling sick"],
];
export const TAG_LABEL = Object.fromEntries(TAGS);

export const getJournal = async () => (await kv.get("journal")) || {};
/** Save one day's tags (an empty list = logged with nothing to note; null = clear the day). */
export async function setJournalDay(date, tags) {
  const j = await getJournal();
  if (tags == null) delete j[date]; else j[date] = [...new Set(tags)];
  await kv.set("journal", j);
  return j;
}

/**
 * What each tag does to the next morning: logged days with the tag against logged days without it, over the
 * last `days` days. next(date) → {recovery, hrv, rhr, sleep} for the morning after. A number shows once there
 * are 3 tagged mornings and 5 others. Recovery and sleep in points, HRV in %, resting HR in bpm.
 */
export function tagEffects(journal, next, { date, days = 90, minTagged = 3, minOther = 5 } = {}) {
  const from = addDays(date, -days);
  const logged = Object.entries(journal).filter(([d]) => d >= from && d < date);
  const out = [];
  for (const [key, label] of TAGS) {
    const tagged = logged.filter(([, t]) => t.includes(key)).map(([d]) => next(d)).filter(Boolean);
    if (!tagged.length) continue;
    const other = logged.filter(([, t]) => !t.includes(key)).map(([d]) => next(d)).filter(Boolean);
    const diff = (k, pct = false) => {
      const a = tagged.map((x) => x[k]).filter((v) => v != null), b = other.map((x) => x[k]).filter((v) => v != null);
      if (a.length < minTagged || b.length < minOther) return null;
      return pct ? ((mean(a) - mean(b)) / mean(b)) * 100 : mean(a) - mean(b);
    };
    const e = { recovery: diff("recovery"), hrv: diff("hrv", true), rhr: diff("rhr"), sleep: diff("sleep") };
    out.push({ key, label, n: tagged.length, nOther: other.length, ready: Object.values(e).some((v) => v != null), ...e });
  }
  return out.sort((a, b) => (a.ready !== b.ready ? (a.ready ? -1 : 1) : (a.recovery ?? 0) - (b.recovery ?? 0)));
}
