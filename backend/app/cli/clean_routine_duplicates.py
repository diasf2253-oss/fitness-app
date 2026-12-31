"""
One-off cleanup: routine exercises that came back after a routine was edited.

Until December 2026, saving a routine in the app deleted its exercises and made
new ones, but the deletions never reached the server. So the server kept the
old copies next to the new ones, and other devices showed every exercise two or
more times.

What goes: within one routine, copies of the same exercise that were saved more
than a few seconds before the newest copy. (A routine that lists an exercise
twice on purpose saved both copies together, so both stay.) Deleting leaves
tombstones, so every device drops the copies at its next sync.

Usage:
    cd backend
    source .venv/bin/activate

    python -m app.cli.clean_routine_duplicates          # dry run: list what would go
    python -m app.cli.clean_routine_duplicates --yes    # actually delete
    ... --user 3                                        # one account only

Staging first, and a fresh `./scripts/backup.sh` before production.
"""
import argparse
import os
import sys
from collections import defaultdict
from datetime import datetime, timedelta

# Allow running as a standalone script
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from app.core.db import SessionLocal
from app.models import RoutineExercise
from app.services.sync import keep_timestamp

SAVED_TOGETHER = timedelta(seconds=5)


def find_duplicates(db, user_id=None) -> list[tuple[list, list]]:
    """[(copies to keep, older copies to delete)], one pair per exercise."""
    query = db.query(RoutineExercise)
    if user_id is not None:
        query = query.filter(RoutineExercise.user_id == user_id)
    groups = defaultdict(list)
    for row in query.order_by(RoutineExercise.id):
        groups[(row.routine_id, row.exercise_id)].append(row)
    found = []
    for rows in groups.values():
        newest = max(r.updated_at for r in rows)
        old = [r for r in rows if newest - r.updated_at > SAVED_TOGETHER]
        if old:
            found.append(([r for r in rows if r not in old], old))
    return found


def clean(db, user_id=None) -> int:
    """Delete the older copies; returns how many."""
    deleted = 0
    for keep, old in find_duplicates(db, user_id):
        for row in old:
            db.delete(row)   # through the ORM, one by one: that writes the tombstones
            deleted += 1
        for row in keep:     # sent to every device again, in case one dropped it
            row.synced_at = datetime.utcnow()
            keep_timestamp(row)
    db.commit()
    return deleted


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--yes", action="store_true", help="actually delete (without this it is a dry run)")
    ap.add_argument("--user", type=int, default=None, help="limit to a single user_id (default: every account)")
    args = ap.parse_args()

    db = SessionLocal()
    try:
        found = find_duplicates(db, args.user)
        for keep, old in found:
            print(f"  user {keep[0].user_id} · {keep[0].routine.name} · {keep[0].exercise.name}: "
                  f"keep {len(keep)}, delete {len(old)}")
        total = sum(len(old) for _, old in found)
        if not total:
            print("No duplicates.")
        elif not args.yes:
            print(f"\nDry run: {total} older copies would go. Re-run with --yes to delete them.")
        else:
            print(f"\nDeleted {clean(db, args.user)} older copies.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
