"""
Fill ONE existing account with labelled, fictional "app in use" data, so the
app can be seen the way it looks after a couple of months of real use.

    cd backend
    python -m app.cli.seed_sample                    # dry run: shows the plan
    python -m app.cli.seed_sample --yes              # write it
    python -m app.cli.seed_sample --yes --email someone@example.com --days 60

Default account: ADMIN_EMAIL. Default span: the last 60 days.

Everything it writes is labelled, so `python -m app.cli.purge_sample --yes`
removes exactly this and nothing else:
  * weight, steps, sleep, nutrition and sport activities carry
    source='sample'. Health precedence ranks 'sample' below every real
    source, so a day that already has a real reading is never overwritten,
    and 'sample' never counts as "fresh" data or as bodyweight for Ranks.
  * workouts carry notes starting with "[sample]" (Session has no source
    column). Days that already have a real workout are skipped.
It creates no routines, trackers or settings, and never edits existing rows
except older 'sample' health rows (re-running is idempotent for those).

Production: take `./scripts/backup.sh` first, then run with the production
DATABASE_URL (Session pooler string from scripts/.env.backup).
"""
import argparse
import os
import random
import sys
from datetime import date, datetime, timedelta
from urllib.parse import urlparse

# Allow running as a standalone script
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from app.cli.seed import ROUTINES
from app.cli.seed_demo import START_KG
from app.core.config import settings
from app.core.db import SessionLocal
from app.models import Activity, Exercise, Session, SessionExercise, Set, User, WeightLog
from app.schemas import NutritionDayCreate
from app.services.health.store import (
    DERIVED_SOURCES, upsert_nutrition, upsert_sleep, upsert_steps, upsert_weight,
)

SAMPLE_SOURCE = "sample"
SAMPLE_NOTE_PREFIX = "[sample]"
SAMPLE_NOTE = f"{SAMPLE_NOTE_PREFIX} Fictional workout (app.cli.seed_sample) — remove with app.cli.purge_sample"

# Mon Upper A · Tue Lower A · Thu Upper B · Fri Lower B
WEEKDAY_ROUTINE = {0: "Upper A", 1: "Lower A", 3: "Upper B", 4: "Lower B"}


def _db_host() -> str:
    url = os.environ.get("DATABASE_URL") or settings.database_url
    if url.startswith("sqlite"):
        return url
    return urlparse(url).hostname or "?"


def _latest_real_weight(db, uid):
    row = (db.query(WeightLog)
           .filter(WeightLog.user_id == uid, WeightLog.source.notin_(DERIVED_SOURCES))
           .order_by(WeightLog.date.desc()).first())
    return row.weight_kg if row else None


def seed_sample(db, user: User, days: int, today: date, rng: random.Random) -> dict:
    """Write the sample data for `user` as ONE transaction the caller commits
    (or rolls back, for a dry run). Returns counts.

    upsert_nutrition() commits on its own, which would save a "dry run"
    halfway through — so while seeding, commit() only flushes."""
    real_commit = db.commit
    db.commit = db.flush
    try:
        return _seed(db, user, days, today, rng)
    finally:
        db.commit = real_commit


def _seed(db, user: User, days: int, today: date, rng: random.Random) -> dict:
    uid = user.id
    start = today - timedelta(days=days - 1)
    counts = {"workouts": 0, "sets": 0, "weight": 0, "steps": 0, "sleep": 0,
              "nutrition": 0, "activities": 0, "skipped_real_workout_days": 0}

    # ---- Workouts -------------------------------------------------------
    library = {e.name: e.id for e in db.query(Exercise).filter(Exercise.user_id.is_(None))}
    plans = {name: [s for s in slots if s[0] in library] for name, slots in ROUTINES}
    real_days = {
        s.started_at.date() for s in db.query(Session).filter(
            Session.user_id == uid,
            Session.started_at >= datetime.combine(start, datetime.min.time()),
        )
        if not (s.notes or "").startswith(SAMPLE_NOTE_PREFIX)
    }
    for offset in range(days):
        d = start + timedelta(days=offset)
        rname = WEEKDAY_ROUTINE.get(d.weekday())
        if not rname or not plans.get(rname) or rng.random() < 0.12:   # a missed day, like real life
            continue
        if d in real_days:
            counts["skipped_real_workout_days"] += 1
            continue
        weeks_in = offset / 7
        begin = datetime(d.year, d.month, d.day, 17, 30) + timedelta(minutes=rng.randint(0, 60))
        sess = Session(user_id=uid, name=rname, started_at=begin, notes=SAMPLE_NOTE,
                       ended_at=begin + timedelta(minutes=rng.randint(52, 78)))
        db.add(sess)
        db.flush()
        t = begin
        for pos, (ename, n_sets, lo, hi, _rest) in enumerate(plans[rname]):
            se = SessionExercise(user_id=uid, session_id=sess.id, exercise_id=library[ename], position=pos)
            db.add(se)
            db.flush()
            base = START_KG.get(ename, 30)
            kg = round(base * (1 + 0.013 * weeks_in) / 2.5) * 2.5 if base else 0
            for s in range(n_sets):
                t += timedelta(minutes=rng.randint(2, 4))
                reps = max(lo - 1, min(hi, rng.randint(lo, hi) - (1 if s == n_sets - 1 else 0)))
                db.add(Set(user_id=uid, session_exercise_id=se.id, set_number=s + 1,
                           weight_kg=kg, reps=reps, rir=rng.choice([1, 2, 2, 3]),
                           is_warmup=False, is_completed=True, completed_at=t))
                counts["sets"] += 1
        counts["workouts"] += 1

    # ---- Daily health (labelled 'sample'; real days win) ----------------
    # Anchor the fake weight trend to the latest real weigh-in so the chart
    # doesn't jump between two different people.
    anchor = _latest_real_weight(db, uid) or 82.0
    # The daily drift below averages −0.04 kg, so start that much higher: a
    # gentle cut that ends near today's real weight.
    weight = anchor + 0.04 * days
    for offset in range(days):
        d = start + timedelta(days=offset)
        weight += rng.uniform(-0.30, 0.22)
        counts["weight"] += upsert_weight(db, d, round(weight, 1), SAMPLE_SOURCE, uid) or 0
        counts["steps"] += upsert_steps(
            db, d, (10500 if d.weekday() < 5 else 7000) + rng.randint(-3000, 3500), SAMPLE_SOURCE, uid) or 0
        asleep = rng.randint(375, 505)
        deep, rem = int(asleep * rng.uniform(0.13, 0.2)), int(asleep * rng.uniform(0.18, 0.25))
        counts["sleep"] += upsert_sleep(
            db, d, asleep_minutes=asleep, in_bed_minutes=asleep + rng.randint(15, 50),
            deep_minutes=deep, rem_minutes=rem, core_minutes=asleep - deep - rem,
            source=SAMPLE_SOURCE, user_id=uid) or 0
        protein, carbs, fat = rng.randint(145, 190), rng.randint(190, 280), rng.randint(58, 90)
        row = upsert_nutrition(db, NutritionDayCreate(
            date=d, calories=protein * 4 + carbs * 4 + fat * 9,
            protein_g=protein, carbs_g=carbs, fat_g=fat,
            micros={
                "fiber_g": rng.randint(22, 40), "sugar_g": rng.randint(40, 90),
                "sat_fat_g": rng.randint(15, 30), "sodium_mg": rng.randint(1800, 3200),
                "potassium_mg": rng.randint(2500, 4200), "calcium_mg": rng.randint(700, 1300),
                "iron_mg": round(rng.uniform(9, 19), 1), "vitamin_c_mg": rng.randint(50, 160),
                "vitamin_d_ug": round(rng.uniform(4, 16), 1),
            },
            source=SAMPLE_SOURCE,
        ), uid)
        counts["nutrition"] += int(row is not None and row.source == SAMPLE_SOURCE)

    # ---- A few football sessions (sport activity) ------------------------
    existing = {(a.date, a.type) for a in db.query(Activity).filter(Activity.user_id == uid)}
    for weeks_ago in range(1, days // 7, 2):
        d = today - timedelta(weeks=weeks_ago) + timedelta(days=-today.weekday() + 5)  # Saturdays
        if start <= d <= today and (d, "football") not in existing:
            db.add(Activity(user_id=uid, date=d, type="football", duration_min=70,
                            notes=SAMPLE_NOTE_PREFIX, source=SAMPLE_SOURCE))
            counts["activities"] += 1
    db.flush()
    return counts


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--email", default=None, help="account to fill (default: ADMIN_EMAIL)")
    ap.add_argument("--days", type=int, default=60)
    ap.add_argument("--yes", action="store_true", help="actually write (default: dry run)")
    args = ap.parse_args()

    email = (args.email or settings.admin_email).strip().lower()
    if not email:
        sys.exit("No account: pass --email or set ADMIN_EMAIL.")

    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email).first()
        if not user:
            sys.exit(f"No account with email {email} in this database.")
        print(f"Database: {_db_host()}")
        print(f"Account:  #{user.id} {user.name or ''} <{user.email}> ({user.status})")
        print(f"Span:     last {args.days} days")

        counts = seed_sample(db, user, args.days, date.today(), random.Random(11))
        for k, v in counts.items():
            print(f"  {k:28} {v}")
        if not args.yes:
            db.rollback()
            print("\nDry run — nothing written. Re-run with --yes to keep it.")
            return
        db.commit()
        print("\nWritten. Remove later with: python -m app.cli.purge_sample --yes --user", user.id)
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()
