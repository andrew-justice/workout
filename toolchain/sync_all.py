#!/usr/bin/env python3
"""
sync_all.py — one-tap sync orchestrator for Workout Tracker.

Runs ingest → analyzer → snapshot. Designed to be called from an iOS Shortcut
via a-Shell's "Execute Command" action. Ingest takes the app's archive bundles
(pwa_archive_*.json), plan files and v1 CSVs from pwa_inbox/.

In-process version: imports the sibling modules and calls their functions
directly instead of spawning subprocesses. This avoids an a-Shell quirk where
pandas occasionally fails to import in spawned child Python processes.
Side benefits: faster (no per-step interpreter startup) and easier to debug.

USAGE
  python sync_all.py            # full sync
  python sync_all.py --quick    # skip analyzer (use after every workout)
  python sync_all.py --quiet    # minimal output (for Shortcuts notifications)
"""
from __future__ import annotations

import io
import os
import sys
import contextlib
import traceback
from datetime import datetime
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
os.chdir(SCRIPT_DIR)
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

QUIET = "--quiet" in sys.argv
QUICK = "--quick" in sys.argv


def say(msg: str = "") -> None:
    if not QUIET:
        print(msg)


def _resolve_xlsx() -> Path:
    """Tolerate either Workout_Tracker.xlsx or 'Workout Tracker.xlsx'."""
    for name in ("Workout_Tracker.xlsx", "Workout Tracker.xlsx"):
        p = SCRIPT_DIR / name
        if p.exists():
            return p
    return SCRIPT_DIR / "Workout_Tracker.xlsx"


def run_in_process(label: str, fn, *args) -> tuple[bool, str, str]:
    """Run a callable, capturing stdout. Returns (ok, captured_output, error_msg)."""
    say(f"\n── {label} " + "─" * max(2, 50 - len(label)))
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            fn(*args)
        out = buf.getvalue()
        if not QUIET and out.strip():
            print(out)
        return True, out, ""
    except SystemExit as e:
        out = buf.getvalue()
        if not QUIET and out.strip():
            print(out)
        ok = (e.code in (0, None))
        return ok, out, "" if ok else f"exit code {e.code}"
    except Exception as e:
        out = buf.getvalue()
        if not QUIET and out.strip():
            print(out)
        return False, out, f"{type(e).__name__}: {e}\n{traceback.format_exc()}"


def count_inbox() -> int:
    """CSVs from app v1, plus archive/plan JSON from app v2."""
    inbox = SCRIPT_DIR / "pwa_inbox"
    if not inbox.is_dir():
        return 0
    return len(list(inbox.glob("*.csv"))) + len(list(inbox.glob("*.json")))


def parse_int_after(text: str, marker: str) -> int:
    for line in text.splitlines():
        if marker in line:
            for tok in line.replace(",", " ").split():
                try:
                    return int(tok)
                except ValueError:
                    continue
    return 0


def main() -> None:
    start = datetime.now()
    say(f"\n  WORKOUT TRACKER · ONE-TAP SYNC")
    say(f"  Started {start:%Y-%m-%d %H:%M}")
    say(f"  Folder: {SCRIPT_DIR}")

    summary: list[str] = []
    rows_added = 0
    xlsx = _resolve_xlsx()

    # ── 1. Ingest ──────────────────────────────────────────────────
    csv_count = count_inbox()
    if csv_count == 0:
        say("\n  · Nothing new in pwa_inbox/ — skipping ingest")
        summary.append("ingest: 0 files")
    else:
        try:
            import pwa_sync
        except Exception as e:
            print(f"\n  ✖ Cannot import pwa_sync: {e}")
            if QUIET: print("✖ Sync failed: pwa_sync import")
            sys.exit(2)
        inbox = SCRIPT_DIR / "pwa_inbox"
        ok, out, err = run_in_process(
            f"INGEST ({csv_count} files)",
            pwa_sync.cmd_ingest, xlsx, inbox,
        )
        if not ok:
            print(f"\n  ✖ FAILED at ingest: {err}")
            if QUIET: print("✖ Sync failed at ingest")
            sys.exit(2)
        rows_added = parse_int_after(out, "Appended")
        summary.append(f"ingest: +{rows_added} rows from {csv_count} files")

    # ── 2. Analyzer (skippable) ───────────────────────────────────
    if QUICK:
        say("\n  · --quick mode: skipping analyzer")
        summary.append("analyzer: skipped")
    else:
        saved_argv = sys.argv[:]
        sys.argv = ["workout_analyzer.py", "--file", str(xlsx)]
        try:
            if "workout_analyzer" in sys.modules:
                del sys.modules["workout_analyzer"]
            import workout_analyzer
            ok, out, err = run_in_process("ANALYZE", workout_analyzer.main)
        except Exception as e:
            print(f"\n  ✖ Cannot import workout_analyzer: {e}")
            if QUIET: print("⚠ Sync partial · ingest ok · analyzer failed")
            sys.exit(3)
        finally:
            sys.argv = saved_argv
        if not ok:
            print(f"\n  ✖ FAILED at analyzer: {err}")
            if QUIET: print("⚠ Sync partial · ingest ok · analyzer failed")
            sys.exit(3)
        pdf_name = ""
        for line in out.splitlines():
            if "PDF report" in line and "→" in line:
                pdf_name = Path(line.split("→")[-1].strip()).name
                break
        summary.append("analyzer: ok" + (f" · {pdf_name}" if pdf_name else ""))

    # ── 3. Snapshot ───────────────────────────────────────────────
    try:
        import pwa_sync
    except Exception as e:
        print(f"\n  ✖ Cannot import pwa_sync for snapshot: {e}")
        if QUIET: print("⚠ Snapshot failed")
        sys.exit(4)
    ok, out, err = run_in_process(
        "SNAPSHOT",
        pwa_sync.cmd_snapshot, xlsx, 90,
    )
    if not ok:
        print(f"\n  ✖ FAILED at snapshot: {err}")
        if QUIET: print("⚠ Snapshot failed")
        sys.exit(4)
    summary.append("snapshot: refreshed")

    elapsed = (datetime.now() - start).total_seconds()
    say("\n" + "─" * 60)
    say(f"  ✓ SYNC COMPLETE in {elapsed:.1f}s")
    for s in summary:
        say(f"     · {s}")
    if rows_added > 0:
        say("\n  Re-import snapshot.json in the PWA when convenient.")
    say("")

    if QUIET:
        print(f"✓ Workout sync done · " + " · ".join(summary))


if __name__ == "__main__":
    main()
