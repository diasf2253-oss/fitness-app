"""
Import RepDB's exercises into the shared library (safe to re-run).

Downloads one pinned version of RepDB's free set (https://repdb.co — free in
apps with a visible credit, not to be republished as a dataset, hence a
download and not a file in this public repo). The drawings and how-to steps
are fetched separately by the frontend build, from the same pinned version:
keep REPDB_COMMIT equal to the one in frontend/scripts/fetch-exercise-media.mjs.

  - The original core exercises keep their name, identity and history; they
    only gain a drawing and a category.
  - Everything else is added once and recognised later by `media_slug`.
  - Custom exercises are never touched. Names are globally unique, so if a
    name is taken, the library's copy gets its equipment in brackets.

Usage (from backend/):
    .venv/bin/python -m app.cli.import_exercises --dry-run
    .venv/bin/python -m app.cli.import_exercises
    DATABASE_URL='<session pooler string>' .venv/bin/python -m app.cli.import_exercises

Staging first, after `alembic upgrade head` and a backup. On production, run
it after the matching frontend is live.
"""
import argparse
import json
from datetime import datetime, timedelta
from pathlib import Path

import httpx

from app.core.db import SessionLocal
from app.models import Exercise
from app.services.training.exercise_library import CORE_MEDIA, LibraryExercise, map_exercise

REPDB_COMMIT = "240f80216db18050f19d9cd8402ca126476d2b96"
REPDB_URL = f"https://raw.githubusercontent.com/RepDB/exercise-dataset/{REPDB_COMMIT}/exercises.json"


def download() -> dict:
    res = httpx.get(REPDB_URL, timeout=60, follow_redirects=True)
    res.raise_for_status()
    return res.json()


def parse(data: dict) -> list[LibraryExercise]:
    """Map and validate the whole file before anything is written."""
    rows = [map_exercise(raw) for raw in data["exercises"]]
    if len(rows) != data["count"]:
        raise ValueError(f"file says {data['count']} exercises but holds {len(rows)}")
    slugs = [r.media_slug for r in rows]
    if len(set(slugs)) != len(slugs):
        raise ValueError("duplicate exercise ids")
    missing = set(CORE_MEDIA.values()) - set(slugs)
    if missing:
        raise ValueError(f"core exercises have no match: {sorted(missing)}")
    return rows


def _free_name(name: str, equipment: str, taken: set[str]) -> str:
    candidates = [name, f"{name} ({equipment.capitalize()})"]
    candidates += [f"{name} ({equipment.capitalize()} {i})" for i in range(2, 10)]
    return next(c for c in candidates if c.lower() not in taken)


def _set(row: Exercise, **values) -> bool:
    changed = {k: v for k, v in values.items() if getattr(row, k) != v}
    for k, v in changed.items():
        setattr(row, k, v)
    return bool(changed)


def import_library(db, rows: list[LibraryExercise]) -> dict:
    """Upsert the shared library. The caller commits (or rolls back)."""
    core_name = {slug: name for name, slug in CORE_MEDIA.items()}
    everything = db.query(Exercise).all()
    shared = [e for e in everything if e.user_id is None]
    by_slug = {e.media_slug: e for e in shared if e.media_slug}
    by_name = {e.name: e for e in shared}
    # Reserve the core names, so no import can take one that isn't seeded yet.
    taken = {e.name.lower() for e in everything} | {n.lower() for n in CORE_MEDIA}

    touched: list[Exercise] = []
    report = {"added": 0, "updated": 0, "unchanged": 0, "renamed": []}
    for r in rows:
        core = core_name.get(r.media_slug)
        row = by_slug.get(r.media_slug)
        if row is None and core:
            row = by_name.get(core)
        elif row is None and r.name not in CORE_MEDIA:
            # A shared row without a slug: imported before the columns were
            # dropped and re-added (migration downgrade). Don't add it twice.
            same = by_name.get(r.name)
            row = same if same is not None and not same.media_slug else None
        if row is not None:
            values = {"media_slug": r.media_slug, "category": r.category}
            if core is None:
                values |= {
                    "primary_muscle": r.primary_muscle,
                    "primary_muscle_group": r.primary_muscle_group,
                    "secondary_muscles": r.secondary_muscles,
                    "equipment": r.equipment,
                }
            if _set(row, **values):
                touched.append(row)
                report["updated"] += 1
            else:
                report["unchanged"] += 1
            continue

        if core and not any(e.name.lower() == core.lower() for e in everything):
            name = core
        else:
            name = _free_name(r.name, r.equipment, taken)
            if name != r.name:
                report["renamed"].append(name)
        taken.add(name.lower())
        row = Exercise(
            name=name, is_custom=False, media_slug=r.media_slug, category=r.category,
            primary_muscle=r.primary_muscle, primary_muscle_group=r.primary_muscle_group,
            secondary_muscles=r.secondary_muscles, equipment=r.equipment,
        )
        db.add(row)
        touched.append(row)
        report["added"] += 1
    # Phones ask for "rows stored since my last sync", but these rows only become
    # visible at commit. A phone syncing in between would save a later cursor
    # and never see them, so date them a minute ahead: the next sync gets them.
    stamp = datetime.utcnow() + timedelta(minutes=1)
    for row in touched:
        row.updated_at = row.synced_at = stamp
    db.flush()
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Import RepDB's exercises into the shared library.")
    parser.add_argument("--dry-run", action="store_true", help="report what would change, write nothing")
    parser.add_argument("--file", type=Path, help="read a local exercises.json instead of downloading")
    args = parser.parse_args()

    rows = parse(json.loads(args.file.read_text()) if args.file else download())
    db = SessionLocal()
    try:
        report = import_library(db, rows)
        if args.dry_run:
            db.rollback()
        else:
            db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
    print(f"{'DRY RUN — nothing written. ' if args.dry_run else ''}{len(rows)} RepDB exercises: "
          f"{report['added']} added, {report['updated']} updated, {report['unchanged']} unchanged")
    if report["renamed"]:
        print("Name already taken, imported as: " + ", ".join(report["renamed"]))


if __name__ == "__main__":
    main()
