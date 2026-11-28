#!/usr/bin/env python3
"""
pwa_sync.py — bridge between Workout_Tracker.xlsx and the phone PWA.

Two operations:

  snapshot  → reads the xlsx and writes snapshot.json containing:
                · exercise library (names + muscle groups)
                · workout plans (with target sets/reps/weights)
                · last 90 days of workout log (so the PWA can show
                  "last time you did this exercise: 185×5 @ RPE 7")
              You drop snapshot.json into the PWA via "Import snapshot".

  ingest    → reads what the PWA exported into <dir>/pwa_inbox/ and files it
              into the workbook, then moves each file to pwa_inbox/processed/:
                · pwa_archive_*.json (app v2) → Workout Log, Body Stats,
                  Health Daily (one row per day), Cardio Log (one row per
                  Strava activity) and Workout Plans
                · pwa_plans_*.json            → Workout Plans
                · *.csv (app v1)              → Workout Log / Body Stats

USAGE
  python pwa_sync.py snapshot
  python pwa_sync.py snapshot --file 'Workout Tracker.xlsx' --days 90
  python pwa_sync.py ingest
  python pwa_sync.py ingest --dir pwa_inbox

CSV FORMAT EXPECTED FROM PWA v1
  Date, Workout Name, Exercise, Set #, Reps, Weight (lbs), RPE, Notes
  (Volume and e1RM are auto-calculated by the workbook.)

Archive bundles need only openpyxl; pandas is loaded for the snapshot and CSVs.
Re-ingesting an archive is safe: sets already in the log are skipped, and Health
days / activities are updated in place.
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
from datetime import datetime, timedelta
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font, PatternFill


def _pd():
    """pandas, imported only for the paths that need it (snapshot, v1 CSVs)."""
    import pandas as pd
    return pd

LOG_SHEET = "Workout Log"
PLANS_SHEET = "Workout Plans"
LIB_SHEET = "Exercise Library"
BODY_SHEET = "Body Stats"
EXPECTED_COLS = ["Date", "Workout Name", "Exercise", "Set #",
                 "Reps", "Weight (lbs)", "RPE", "Notes"]
BODY_COLS = ["Date", "Body Weight (lbs)", "Body Fat %", "Notes"]


def _is_bodyweight_csv(path: Path, header: list[str]) -> bool:
    """A CSV is a body-weight export if its filename hints at it OR its header
    contains the Body Weight column. Either signal is enough."""
    if "bodyweight" in path.name.lower() or "body_weight" in path.name.lower():
        return True
    h = [str(c).strip().lower() for c in header]
    return any("body weight" in c for c in h)


def _is_plan_json(path: Path) -> bool:
    return path.suffix.lower() == ".json" and "plan" in path.name.lower()


def _apply_plan_changes(wb, plans: dict) -> int:
    """Apply create/update/delete to the Workout Plans sheet.
    plans: { "Plan Name": { day: [exercises] } | None (delete signal) }
    Returns count of plans modified."""
    ws = wb[PLANS_SHEET]
    changed = 0
    for plan_name, days in plans.items():
        # Delete all existing rows for this plan
        rows_to_del = [
            r for r in range(2, ws.max_row + 1)
            if ws.cell(row=r, column=1).value == plan_name
        ]
        for r in sorted(rows_to_del, reverse=True):
            ws.delete_rows(r)
        if days is None:
            print(f"    ✓ Deleted plan: {plan_name}")
            changed += 1
            continue
        # Write new rows
        row_count = 0
        for day_name, exercises in days.items():
            exes = sorted(exercises, key=lambda e: int(e.get("order") or 999))
            for i, ex in enumerate(exes, 1):
                ws.append([
                    plan_name,
                    day_name,
                    ex.get("order", i),
                    ex.get("exercise", ""),
                    _safe_str(ex.get("targetSets")),
                    _safe_str(ex.get("targetReps")),
                    _safe_str(ex.get("targetWeight")),
                    _safe_int(ex.get("restSec")) or "",
                    _safe_str(ex.get("notes")),
                ])
                row_count += 1
        print(f"    ✓ Updated plan: {plan_name} ({len(days)} days, {row_count} exercises)")
        changed += 1
    return changed


# ─── snapshot ────────────────────────────────────────────────────────
def make_snapshot(xlsx_path: Path, days: int) -> dict:
    pd = _pd()
    if not xlsx_path.exists():
        print(f"✖ Not found: {xlsx_path}", file=sys.stderr); sys.exit(1)

    library_df = pd.read_excel(xlsx_path, sheet_name=LIB_SHEET).dropna(subset=["Exercise Name"])
    plans_df = pd.read_excel(xlsx_path, sheet_name=PLANS_SHEET).dropna(subset=["Plan Name", "Day", "Exercise"])
    try:
        log_df = pd.read_excel(xlsx_path, sheet_name=LOG_SHEET)
    except Exception:
        log_df = pd.DataFrame()

    # Recent log (within window)
    if not log_df.empty:
        log_df["Date"] = pd.to_datetime(log_df["Date"], errors="coerce")
        log_df = log_df.dropna(subset=["Date"])
        if days > 0:
            cutoff = datetime.now() - timedelta(days=days)
            recent_df = log_df[log_df["Date"] >= cutoff].copy()
        else:
            recent_df = log_df.copy()  # days=0 means "all-time"
    else:
        recent_df = pd.DataFrame()

    # Build exercise library payload
    library = []
    for _, r in library_df.iterrows():
        library.append({
            "name": str(r["Exercise Name"]),
            "primary": str(r.get("Primary Muscle Group", "")),
            "equipment": str(r.get("Equipment", "")),
            "category": str(r.get("Category", "")),
        })

    # Build plans payload, grouped by plan & day
    plans = {}
    for _, r in plans_df.iterrows():
        plan = str(r["Plan Name"])
        day = str(r["Day"])
        plans.setdefault(plan, {})
        plans[plan].setdefault(day, [])
        plans[plan][day].append({
            "order": _safe_int(r.get("Order")),
            "exercise": str(r["Exercise"]),
            "targetSets": _safe_str(r.get("Target Sets")),
            "targetReps": _safe_str(r.get("Target Reps")),
            "targetWeight": _safe_str(r.get("Target Weight")) or _safe_str(r.get("Target Weight (lbs)")),
            "restSec": _safe_int(r.get("Rest (sec)")),
            "notes": _safe_str(r.get("Notes")),
        })
    for plan in plans:
        for day in plans[plan]:
            plans[plan][day].sort(key=lambda x: x["order"] if x["order"] is not None else 999)

    # Build recent log payload (slim)
    recent = []
    if not recent_df.empty:
        for _, r in recent_df.iterrows():
            recent.append({
                "date": r["Date"].strftime("%Y-%m-%d") if pd.notna(r["Date"]) else None,
                "exercise": str(r.get("Exercise", "")),
                "workoutName": _safe_str(r.get("Workout Name")) or "",
                "reps": _safe_num(r.get("Reps")),
                "weight": _safe_num(r.get("Weight (lbs)")),
                "rpe": _safe_num(r.get("RPE")),
                "setNum": _safe_int(r.get("Set #")) or 1,
                "notes": _safe_str(r.get("Notes")) or "",
            })

    # All-time PRs (computed from the FULL log, regardless of window)
    # This way the PWA knows true historic bests even with a short snapshot window.
    all_time_prs = []
    if not log_df.empty:
        def _e1rm(row):
            r = _safe_num(row.get("Reps")) or 0
            w = _safe_num(row.get("Weight (lbs)")) or 0
            if r and w and 0 < r <= 12:
                return w * (1 + r / 30)
            return 0
        log_df["_e1rm"] = log_df.apply(_e1rm, axis=1)
        for ex, group in log_df.groupby("Exercise"):
            if group["_e1rm"].max() > 0:
                best = group.loc[group["_e1rm"].idxmax()]
                all_time_prs.append({
                    "exercise": str(ex),
                    "e1rm": round(float(best["_e1rm"]), 1),
                    "weight": _safe_num(best.get("Weight (lbs)")),
                    "reps": _safe_num(best.get("Reps")),
                    "date": best["Date"].strftime("%Y-%m-%d") if pd.notna(best.get("Date")) else None,
                })
        all_time_prs.sort(key=lambda p: p["e1rm"], reverse=True)

    return {
        "generated": datetime.now().isoformat(),
        "windowDays": days,
        "library": library,
        "plans": plans,
        "recentLog": recent,
        "allTimePRs": all_time_prs,
    }


def _isnan(v) -> bool:
    try:
        return isinstance(v, float) and math.isnan(v)
    except TypeError:
        return False


def _safe_str(v) -> str | None:
    if v is None or _isnan(v) or (type(v).__name__ == "NaTType"):
        return None
    return str(v)


def _safe_num(v) -> float | None:
    if v is None or _isnan(v):
        return None
    try:
        n = float(v)
        return None if math.isnan(n) else n
    except (TypeError, ValueError):
        return None


def _safe_int(v) -> int | None:
    n = _safe_num(v)
    return int(n) if n is not None else None


def cmd_snapshot(xlsx_path: Path, days: int) -> None:
    snap = make_snapshot(xlsx_path, days)
    out = xlsx_path.parent / "snapshot.json"
    out.write_text(json.dumps(snap, indent=2))
    print(f"\n  ✓ Snapshot → {out}")
    print(f"    {len(snap['library'])} library entries, "
          f"{sum(len(d) for d in snap['plans'].values())} plan-days, "
          f"{len(snap['recentLog'])} recent sets")
    print(f"  Drop this file into the PWA via the 'Import snapshot' button.\n")


# ─── ingest ──────────────────────────────────────────────────────────
HEALTH_SHEET = "Health Daily"
CARDIO_SHEET = "Cardio Log"
HEALTH_COLS = [("Date", "date", 12), ("Resting HR", "rhr", 11), ("HRV (ms)", "hrv", 10), ("VO2 Max", "vo2", 9),
               ("Weight (lbs)", "weight", 12), ("Body Fat %", "bodyfat", 11), ("Lean Mass (lbs)", "lean", 14),
               ("Steps", "steps", 9), ("Active Energy (kcal)", "energy", 18), ("Sleep (h)", "sleepH", 9),
               ("Deep (min)", "deepMin", 10), ("REM (min)", "remMin", 10), ("Core (min)", "coreMin", 10),
               ("Awake (min)", "awakeMin", 11)]
CARDIO_COLS = [("Activity ID", "id", 13), ("Date", "date", 12), ("Start", "start", 17), ("Name", "name", 30),
               ("Sport", "sport", 12), ("Distance (mi)", "distanceMi", 12), ("Moving (min)", "movingMin", 12),
               ("Elapsed (min)", "elapsedMin", 12), ("Pace (/mi)", "pace", 10), ("Avg HR", "avgHr", 8),
               ("Max HR", "maxHr", 8), ("Elev Gain (ft)", "elevFt", 13), ("Relative Effort", "suffer", 14),
               ("Calories", "calories", 9), ("Device", "device", 22)]


def _is_archive_json(path: Path) -> bool:
    return path.suffix.lower() == ".json" and "archive" in path.name.lower()


def _next_row(ws):
    """First row (from 2) whose first three cells are empty (formula columns may be pre-filled)."""
    for r in range(2, ws.max_row + 2):
        if all(ws.cell(row=r, column=c).value is None for c in (1, 2, 3)):
            return r
    return ws.max_row + 1


def _as_date(iso: str | None):
    if not iso:
        return None
    try:
        return datetime.strptime(str(iso)[:10], "%Y-%m-%d")
    except ValueError:
        return None


def _date_key(v) -> str | None:
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d")
    if hasattr(v, "strftime"):
        return v.strftime("%Y-%m-%d")
    return str(v)[:10] if v else None


def _sheet(wb, name: str, cols):
    """Get or create a sheet with the workbook's header style (white on near-black, frozen header)."""
    if name in wb.sheetnames:
        return wb[name]
    ws = wb.create_sheet(name)
    for i, (label, _, width) in enumerate(cols, 1):
        c = ws.cell(row=1, column=i, value=label)
        c.font = Font(name="Arial", size=11, bold=True, color="FFFFFFFF")
        c.fill = PatternFill("solid", fgColor="FF1A1A1A")
        c.alignment = Alignment(vertical="center")
        ws.column_dimensions[c.column_letter].width = width
    ws.freeze_panes = "A2"
    print(f"    + Created sheet: {name}")
    return ws


def _upsert(ws, cols, rows, key_field: str, key_col: int = 1, date_fields=("date",)) -> tuple[int, int]:
    """Insert or update rows keyed by key_field (column key_col). Returns (added, updated)."""
    index = {}
    for r in range(2, ws.max_row + 1):
        v = ws.cell(row=r, column=key_col).value
        if v is not None:
            index[_date_key(v) if key_field == "date" else str(v)] = r
    added = updated = 0
    nxt = _next_row(ws)
    for row in rows:
        key = row.get(key_field)
        if key is None:
            continue
        key = str(key)[:10] if key_field == "date" else str(key)
        r = index.get(key)
        if r is None:
            r = nxt; nxt += 1; index[key] = r; added += 1
        else:
            updated += 1
        for i, (_, field, _) in enumerate(cols, 1):
            val = row.get(field)
            if field in date_fields:
                val = _as_date(val)
            if val is None and ws.cell(row=r, column=i).value is not None:
                continue  # keep what the workbook already has for a metric this export lacks
            cell = ws.cell(row=r, column=i, value=val)
            if field in date_fields and val is not None:
                cell.number_format = "yyyy-mm-dd"
    return added, updated


def _log_formulas(ws, r: int) -> None:
    ws.cell(row=r, column=9, value=f'=IF(AND(ISNUMBER(E{r}),ISNUMBER(F{r})),E{r}*F{r},"")')
    ws.cell(row=r, column=10, value=f'=IF(AND(ISNUMBER(E{r}),ISNUMBER(F{r}),E{r}>0,E{r}<=12),ROUND(F{r}*(1+E{r}/30),1),"")')


def _fmt_pace(sec) -> str | None:
    n = _safe_num(sec)
    if not n or n <= 0 or n >= 3600:
        return None
    m, s = divmod(int(round(n)), 60)
    return f"{m}:{s:02d}"


def _ingest_archive(wb, payload: dict) -> dict:
    """File one pwa_archive_*.json bundle. Returns counts."""
    if payload.get("wt") != "archive-v1":
        raise ValueError("not a Workout archive (wt != archive-v1)")
    out = {"sets": 0, "sets_skipped": 0, "body": 0, "health_added": 0, "health_updated": 0, "acts_added": 0, "acts_updated": 0, "plans": 0}

    # Workout Log — skip sets the log already has
    ws = wb[LOG_SHEET]
    seen = set()
    for row in ws.iter_rows(min_row=2, max_col=6, values_only=True):
        if row[0] is None or row[2] is None:
            continue
        seen.add((_date_key(row[0]), str(row[2]).strip().lower(), _safe_int(row[3]) or 1, _safe_num(row[4]), _safe_num(row[5]) or 0.0))
    r = _next_row(ws)
    for st in payload.get("sets", []):
        d = _as_date(st.get("date"))
        if not d or not st.get("exercise"):
            continue
        key = (d.strftime("%Y-%m-%d"), str(st["exercise"]).strip().lower(), _safe_int(st.get("setNum")) or 1, _safe_num(st.get("reps")), _safe_num(st.get("weight")) or 0.0)
        if key in seen:
            out["sets_skipped"] += 1
            continue
        seen.add(key)
        ws.cell(row=r, column=1, value=d).number_format = "yyyy-mm-dd"
        ws.cell(row=r, column=2, value=_safe_str(st.get("workoutName")))
        ws.cell(row=r, column=3, value=_safe_str(st.get("exercise")))
        ws.cell(row=r, column=4, value=_safe_int(st.get("setNum")) or 1)
        ws.cell(row=r, column=5, value=_safe_num(st.get("reps")))
        ws.cell(row=r, column=6, value=_safe_num(st.get("weight")))
        ws.cell(row=r, column=7, value=_safe_num(st.get("rpe")))
        ws.cell(row=r, column=8, value=_safe_str(st.get("notes")) or None)
        _log_formulas(ws, r)
        r += 1
        out["sets"] += 1

    # Body Stats — manual weigh-ins from the app
    if payload.get("bodyWeights") and BODY_SHEET in wb.sheetnames:
        wsb = wb[BODY_SHEET]
        have = {(_date_key(a), _safe_num(b)) for a, b, *_ in wsb.iter_rows(min_row=2, max_col=2, values_only=True) if a is not None}
        rb = _next_row(wsb)
        for e in payload["bodyWeights"]:
            d = _as_date(e.get("date")); w = _safe_num(e.get("weight"))
            if not d or w is None or (d.strftime("%Y-%m-%d"), w) in have:
                continue
            wsb.cell(row=rb, column=1, value=d).number_format = "yyyy-mm-dd"
            wsb.cell(row=rb, column=2, value=w)
            wsb.cell(row=rb, column=3, value=_safe_num(e.get("bodyFat")))
            wsb.cell(row=rb, column=4, value="from app")
            rb += 1; out["body"] += 1

    # Health Daily — one row per day, updated in place
    if payload.get("health"):
        rows = []
        for h in payload["health"]:
            row = dict(h)
            if h.get("sleepMin"):
                row["sleepH"] = round(h["sleepMin"] / 60, 2)
            rows.append(row)
        a, u = _upsert(_sheet(wb, HEALTH_SHEET, HEALTH_COLS), HEALTH_COLS, rows, "date")
        out["health_added"], out["health_updated"] = a, u

    # Cardio Log — one row per Strava activity, updated in place
    if payload.get("activities"):
        rows = [{**a, "pace": _fmt_pace(a.get("paceSecPerMi")) if a.get("sport") in ("Run", "TrailRun", "VirtualRun", "Walk", "Hike") else None}
                for a in payload["activities"]]
        a, u = _upsert(_sheet(wb, CARDIO_SHEET, CARDIO_COLS), CARDIO_COLS, rows, "id")
        out["acts_added"], out["acts_updated"] = a, u

    if isinstance(payload.get("plans"), dict) and payload["plans"]:
        out["plans"] = _apply_plan_changes(wb, payload["plans"])
    return out


def _move_processed(path: Path, processed: Path) -> None:
    dest = processed / path.name
    i = 1
    while dest.exists():
        dest = processed / f"{path.stem}_{i}{path.suffix}"
        i += 1
    shutil.move(str(path), str(dest))


def cmd_ingest(xlsx_path: Path, inbox_dir: Path) -> None:
    if not xlsx_path.exists():
        print(f"✖ Not found: {xlsx_path}", file=sys.stderr); sys.exit(1)
    inbox_dir.mkdir(parents=True, exist_ok=True)
    processed = inbox_dir / "processed"
    processed.mkdir(exist_ok=True)

    files = sorted(inbox_dir.glob("*.csv")) + sorted(inbox_dir.glob("*.json"))
    if not files:
        print(f"\n  No files in {inbox_dir}/. Nothing to ingest.\n")
        return

    print(f"\n  Ingesting {len(files)} file(s) from {inbox_dir}/")
    workout_rows_added = 0
    body_rows_added = 0
    wb = load_workbook(xlsx_path)
    ws_log = wb[LOG_SHEET]
    ws_body = wb[BODY_SHEET] if BODY_SHEET in wb.sheetnames else None
    next_log_row = _next_row(ws_log)
    next_body_row = _next_row(ws_body) if ws_body else None

    # Backup once
    backup = xlsx_path.with_name(xlsx_path.stem + f".backup_{datetime.now():%Y%m%d_%H%M%S}.xlsx")
    shutil.copy(xlsx_path, backup)
    print(f"  Backup → {backup.name}")

    for path in files:
        # ── app v2 archive bundle ──
        if _is_archive_json(path):
            try:
                payload = json.loads(path.read_text(encoding="utf-8"))
                c = _ingest_archive(wb, payload)
            except Exception as e:
                print(f"    ! skipped {path.name}: {e}")
                continue
            workout_rows_added += c["sets"]
            body_rows_added += c["body"]
            print(f"    ✓ {path.name} → Workout Log +{c['sets']}"
                  + (f" ({c['sets_skipped']} already there)" if c["sets_skipped"] else "")
                  + (f" · Body Stats +{c['body']}" if c["body"] else "")
                  + f" · {HEALTH_SHEET} +{c['health_added']}/~{c['health_updated']}"
                  + f" · {CARDIO_SHEET} +{c['acts_added']}/~{c['acts_updated']}"
                  + (f" · {c['plans']} plan(s)" if c["plans"] else ""))
            _move_processed(path, processed)
            next_log_row = _next_row(ws_log)
            next_body_row = _next_row(ws_body) if ws_body else None
            continue

        # ── plan JSON ──
        if _is_plan_json(path):
            try:
                payload = json.loads(path.read_text(encoding="utf-8"))
                _apply_plan_changes(wb, payload.get("plans", {}))
            except Exception as e:
                print(f"    ! skipped {path.name}: {e}")
            _move_processed(path, processed)
            continue
        if path.suffix.lower() == ".json":
            print(f"    ! skipped {path.name}: not an archive or plan file")
            continue

        # ── v1 CSV ──
        try:
            pd = _pd()
            df = pd.read_csv(path)
        except Exception as e:
            print(f"    ! skipped {path.name}: {e}")
            continue
        df.columns = [c.strip() for c in df.columns]

        if _is_bodyweight_csv(path, list(df.columns)):
            if not ws_body:
                print(f"    ! skipped {path.name}: no Body Stats sheet in workbook")
                continue
            df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
            df = df.dropna(subset=["Date"])
            for _, r in df.iterrows():
                ws_body.cell(row=next_body_row, column=1, value=r["Date"].to_pydatetime())
                ws_body.cell(row=next_body_row, column=2, value=_safe_num(r.get("Body Weight (lbs)")))
                ws_body.cell(row=next_body_row, column=3, value=_safe_num(r.get("Body Fat %")))
                ws_body.cell(row=next_body_row, column=4, value=_safe_str(r.get("Notes")))
                next_body_row += 1
                body_rows_added += 1
            print(f"    ✓ {path.name} → Body Stats ({len(df)} rows)")
        else:
            df = df.rename(columns={
                "Weight": "Weight (lbs)", "Set": "Set #",
                "WorkoutName": "Workout Name", "Set Number": "Set #",
            })
            for col in EXPECTED_COLS:
                if col not in df.columns:
                    df[col] = None
            df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
            df = df.dropna(subset=["Date", "Exercise"])
            for _, r in df.iterrows():
                ws_log.cell(row=next_log_row, column=1, value=r["Date"].to_pydatetime())
                ws_log.cell(row=next_log_row, column=2, value=_safe_str(r["Workout Name"]))
                ws_log.cell(row=next_log_row, column=3, value=_safe_str(r["Exercise"]))
                ws_log.cell(row=next_log_row, column=4, value=_safe_int(r["Set #"]))
                ws_log.cell(row=next_log_row, column=5, value=_safe_num(r["Reps"]))
                ws_log.cell(row=next_log_row, column=6, value=_safe_num(r["Weight (lbs)"]))
                ws_log.cell(row=next_log_row, column=7, value=_safe_num(r["RPE"]))
                ws_log.cell(row=next_log_row, column=8, value=_safe_str(r["Notes"]))
                # Always (re-)write the Volume + e1RM formulas so the row stays self-healing.
                _log_formulas(ws_log, next_log_row)
                next_log_row += 1
                workout_rows_added += 1
            print(f"    ✓ {path.name} → Workout Log ({len(df)} rows)")
        _move_processed(path, processed)

    wb.save(xlsx_path)
    if workout_rows_added:
        print(f"\n  ✓ Appended {workout_rows_added} rows to {LOG_SHEET}.")
    if body_rows_added:
        print(f"  ✓ Appended {body_rows_added} rows to {BODY_SHEET}.")
    print()


# ─── main ────────────────────────────────────────────────────────────
def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("snapshot", help="Export snapshot.json for the PWA")
    s.add_argument("--file", default="Workout_Tracker.xlsx")
    s.add_argument("--days", type=int, default=365,
                   help="Days of recent log to include (default 365, use 0 for all-time)")

    i = sub.add_parser("ingest", help="Append PWA CSV exports to the workbook")
    i.add_argument("--file", default="Workout_Tracker.xlsx")
    i.add_argument("--dir", default="pwa_inbox",
                   help="Folder containing PWA CSV exports (default ./pwa_inbox)")

    args = ap.parse_args()

    if args.cmd == "snapshot":
        cmd_snapshot(Path(args.file).expanduser().resolve(), args.days)
    elif args.cmd == "ingest":
        cmd_ingest(Path(args.file).expanduser().resolve(),
                   Path(args.dir).expanduser().resolve())


if __name__ == "__main__":
    main()
