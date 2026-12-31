"""
Dev utilities — NOT part of the real data flow.

POST   /api/dev/seed-sample-health  — load ~30 days of realistic sample
                                      weight/steps/sleep/nutrition data
DELETE /api/dev/seed-sample-health  — remove exactly the seeded rows

Sample rows are written with source='sample' so they are impossible to
confuse with real entries ('apple_health' | 'manual') and can be cleared
surgically without touching anything the user logged themselves.
The generator is seeded, so re-running produces identical values and the
date-keyed upserts keep it idempotent.

Access is deliberately narrow. Sample rows render like real measurements on
the Dashboard, Diet, Insights and Report (only ranks/streak/calendar exclude
them), so a beta user who taps "load sample data" ends up staring at 30 days
of numbers they never recorded. Both endpoints therefore require an admin,
and seeding additionally requires settings.enable_dev_seed. Clearing stays
available to admins everywhere so leftover rows can always be removed.
"""
import random
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session as DBSession

from app.core.localtime import local_today
from app.core.auth import require_admin
from app.core.config import settings
from app.core.db import get_db
from app.models import NutritionDay, SleepLog, StepsLog, User, WeightLog
from app.schemas import NutritionDayCreate
from app.services.health.store import upsert_sleep, upsert_steps, upsert_weight

router = APIRouter(prefix="/api/dev", tags=["dev"])

SAMPLE_SOURCE = "sample"
SAMPLE_DAYS = 30


@router.post("/seed-sample-health")
def seed_sample_health(
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Upsert ~30 days of plausible health data ending today. Idempotent."""
    if not settings.enable_dev_seed:
        # 404, not 403: on a real deployment this endpoint should look absent.
        raise HTTPException(status_code=404, detail="Not Found")

    from app.services.health.store import upsert_nutrition

    user_id = current_user.id
    rng = random.Random(42)  # fixed seed → same data every run
    today = local_today()
    days = 0

    weight = 84.5  # slow cut: drifts down ~1.5 kg over the month
    for offset in range(SAMPLE_DAYS - 1, -1, -1):
        d = today - timedelta(days=offset)
        days += 1

        weight += rng.uniform(-0.35, 0.25)
        upsert_weight(db, d, round(weight, 1), SAMPLE_SOURCE, user_id)

        # Weekdays trend higher than lazy Sundays
        base_steps = 11000 if d.weekday() < 5 else 7000
        upsert_steps(db, d, base_steps + rng.randint(-3000, 3500), SAMPLE_SOURCE, user_id)

        asleep = rng.randint(360, 510)  # 6h–8.5h
        deep = int(asleep * rng.uniform(0.13, 0.2))
        rem = int(asleep * rng.uniform(0.18, 0.25))
        upsert_sleep(
            db, d,
            asleep_minutes=asleep,
            in_bed_minutes=asleep + rng.randint(15, 50),
            deep_minutes=deep,
            rem_minutes=rem,
            core_minutes=asleep - deep - rem,
            source=SAMPLE_SOURCE,
            user_id=user_id,
        )

        protein = rng.randint(150, 200)
        carbs = rng.randint(190, 290)
        fat = rng.randint(65, 105)
        upsert_nutrition(db, NutritionDayCreate(
            date=d,
            calories=round(protein * 4 + carbs * 4 + fat * 9, 0),
            protein_g=protein,
            carbs_g=carbs,
            fat_g=fat,
            # A plausible micronutrient spread (canonical unit-suffixed keys)
            micros={
                "fiber_g": rng.randint(22, 40),
                "sugar_g": rng.randint(40, 90),
                "sat_fat_g": rng.randint(15, 30),
                "sodium_mg": rng.randint(1800, 3200),
                "potassium_mg": rng.randint(2500, 4200),
                "calcium_mg": rng.randint(700, 1300),
                "iron_mg": round(rng.uniform(9, 19), 1),
                "vitamin_c_mg": rng.randint(50, 160),
                "vitamin_d_ug": round(rng.uniform(4, 16), 1),
            },
            source=SAMPLE_SOURCE,
        ), user_id)

    db.commit()
    return {"status": "ok", "days_seeded": days, "from": str(today - timedelta(days=SAMPLE_DAYS - 1)), "to": str(today)}


@router.delete("/seed-sample-health")
def clear_sample_health(
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    """Delete only this user's rows created by the seeder (source='sample')."""
    deleted = 0
    for model in (WeightLog, StepsLog, SleepLog, NutritionDay):
        deleted += (
            db.query(model)
            .filter(model.user_id == current_user.id, model.source == SAMPLE_SOURCE)
            .delete(synchronize_session=False)
        )
    db.commit()
    return {"status": "ok", "rows_deleted": deleted}
