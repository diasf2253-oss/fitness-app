"""Diet — adaptive energy, macros, and micronutrient analysis in one call.

GET  /api/diet         — the whole Diet view
POST /api/diet/recalc  — re-run the weekly adaptation now (ignores the
                         once-per-week guard; handy after correcting weights)
GET/PUT /api/diet/log/{date} — meal tracking: ticked meals + off-plan food
                         (services/diet/meal_log.py); writes that day's nutrition.
GET /api/diet/diary/{date} — the food diary's day; POST /api/diet/diary,
                         PUT/DELETE /api/diet/diary/{id}, GET /api/diet/recent
                         (services/diet/diary.py).
POST /api/diet/plan/generate — a preset day for the meal planner, sized to this
                         user's targets (services/diet/meal_plan.py). Saving the
                         plan goes through PUT /api/settings (diet_plan).

The calorie target is an anchored, weekly-trend step model (see
``app.services.diet.calorie_adapt``): it starts at a user-set anchor (2,300 kcal) and moves
±one step once per completed ISO week toward the signed weekly goal. It is
never recomputed from scratch. The goal is stored as % of bodyweight a week
and protein as g/kg; both become kg and grams through the trend weight
(services/diet/goal_targets.py). Fat is manual; carbs flex.
"""
from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session as DBSession

from app.core.localtime import local_today
from app.core.auth import require_auth
from app.core.db import get_db
from app.models import Activity, NutritionDay, User, WeightLog
from app.core.errors import AppError, not_found
from app.schemas import (
    ActivityOut, DiaryOut, DietGenerateIn, DietGenerateOut, DietLogIn, DietLogOut, DietOut,
    EnergySummary, FoodEntryIn, FoodEntryOut, FoodEntryPatch, NutrientStatus,
)
from app.services.diet import diary, meal_log, meal_plan
from app.services.diet import calorie_adapt
from app.services.diet.activity_burn import activity_kcal
from app.services.diet.calorie_adapt import carbs_from_target
from app.services.diet.nutrition_rda import build_breakdown, canonical_micros
from app.services.diet.weight_trend import iso_week_start, weekly_averages
from app.services.user_settings import (
    effective_targets, fat_minimum_for, get_or_create_settings, trend_weight_for,
    uncounted_weight_sources,
)

router = APIRouter(prefix="/api/diet", tags=["diet"])

LOOKBACK_DAYS = 35      # how far back to pull weight + nutrition rows
MICRO_AVG_DAYS = 7      # most-recent logged days the micro average covers


def _resolved_ceiling(settings, weight_by_date, intake_by_date, today):
    """Manual override if set, else estimated maintenance (a guardrail only)."""
    if settings.calorie_ceiling is not None:
        return settings.calorie_ceiling
    est = calorie_adapt.estimate_maintenance(weight_by_date, intake_by_date, today)
    return int(round(est / 10.0) * 10) if est is not None else None


def _adapt_if_due(db, settings, weight_by_date, ceiling, today, goal_kg, *, force=False):
    """Run the once-per-week adaptation, persisting the moved target. With
    ``force`` we re-evaluate even if this week was already processed.
    ``goal_kg`` is the kg/week derived from the % goal and the trend weight."""
    last_week = None if force else settings.last_adapted_week
    result = calorie_adapt.adapt_target(
        current_target=settings.calorie_target,
        goal_kg_per_week=goal_kg,
        step_kcal=settings.adapt_step_kcal,
        tolerance_kg=settings.adapt_tolerance_kg,
        floor=settings.calorie_floor,
        ceiling=ceiling,
        weight_by_date=weight_by_date,
        today=today,
        last_adapted_week=last_week,
    )
    if result.due:
        settings.calorie_target = result.target
        settings.last_adapted_week = iso_week_start(today)
        db.commit()
        db.refresh(settings)
    return result


def build_diet(db: DBSession, user_id: int, *, force_recalc: bool = False) -> DietOut:
    today = local_today()
    settings = get_or_create_settings(db, user_id)

    since = today - timedelta(days=LOOKBACK_DAYS)
    weights = (
        db.query(WeightLog)
        .filter(WeightLog.user_id == user_id, WeightLog.date >= since)
        .order_by(WeightLog.date).all()
    )
    nutrition = (
        db.query(NutritionDay)
        .filter(NutritionDay.user_id == user_id, NutritionDay.date >= since)
        .order_by(NutritionDay.date).all()
    )
    # Estimated weigh-ins are our own guesses: they must not move the target.
    not_counted = uncounted_weight_sources()
    weight_by_date = {w.date: w.weight_kg for w in weights if w.source not in not_counted}
    # Today isn't over: half a day of food would look like eating very little.
    finished = [n for n in nutrition if n.date < today]
    intake_by_date = {n.date: n.calories for n in finished}

    trend = trend_weight_for(db, user_id)
    derived = effective_targets(settings, trend)
    ceiling = _resolved_ceiling(settings, weight_by_date, intake_by_date, today)
    _adapt_if_due(db, settings, weight_by_date, ceiling, today, derived["goal_kg_per_week"], force=force_recalc)

    # ---- average intake ----
    def avg_intake(days: int):
        start = today - timedelta(days=days)
        vals = [n.calories for n in finished if n.date >= start and n.calories]
        return round(sum(vals) / len(vals)) if vals else None

    # ---- micronutrient average over the most recent logged days ----
    recent_nut = [n for n in (finished or nutrition) if n.micros][-MICRO_AVG_DAYS:]
    sums: dict[str, float] = {}
    counts: dict[str, int] = {}
    for n in recent_nut:
        for k, v in canonical_micros(n.micros).items():
            sums[k] = sums.get(k, 0.0) + v
            counts[k] = counts.get(k, 0) + 1
    avg_micros = {k: sums[k] / counts[k] for k in sums}
    nutrients = [NutrientStatus(**row) for row in build_breakdown(avg_micros, settings.sex)]

    # ---- weekly trend (reuses Part 2's function — same source as the chart) ----
    weeks = weekly_averages(weight_by_date, today)
    completed = [w for w in weeks if not w.is_current_week]
    weekly_change = None
    entries_last_week = completed[-1].n_entries if completed else None
    have_compare = (
        len(completed) >= 2
        and completed[-1].week_start - completed[-2].week_start == timedelta(days=7)
    )
    if have_compare:
        weekly_change = round(completed[-1].avg_kg - completed[-2].avg_kg, 2)
    # The trend weight (real weigh-ins only) — the same number the goal and
    # protein are derived from, so the screen can show the working.
    weight_trend = trend

    # ---- macros (protein from g/kg, fat manual; carbs fill the remainder) ----
    protein = derived["protein_target_g"]
    fat = settings.fat_max_g
    carb = carbs_from_target(settings.calorie_target, protein, fat) if settings.calorie_target else None

    adaptive_ready = settings.last_adapted_week is not None
    min_entries = calorie_adapt.MIN_ENTRIES_FOR_ADAPT
    note = None
    if not have_compare:
        note = (
            f"Gathering data — the target adapts each Monday once there are two "
            f"consecutive weeks with at least {min_entries} weigh-ins. Holding at "
            f"your {settings.calorie_target} kcal anchor."
        )
    elif entries_last_week is not None and entries_last_week < min_entries:
        note = (
            f"Holding — last completed week had only {entries_last_week} "
            f"weigh-in(s); {min_entries} are needed to adapt."
        )

    next_adapt = iso_week_start(today) + timedelta(days=7)

    energy = EnergySummary(
        calorie_target=settings.calorie_target,
        goal_pct_per_week=settings.goal_pct_per_week,
        goal_kg_per_week=derived["goal_kg_per_week"],
        protein_g_per_kg=settings.protein_g_per_kg,
        protein_target_g=protein,
        fat_target_g=fat,
        carb_target_g=carb,
        adaptive_ready=adaptive_ready,
        weekly_change_kg=weekly_change,
        last_adapted=settings.last_adapted_week,
        next_adapt=next_adapt,
        entries_last_week=entries_last_week,
        floor=settings.calorie_floor,
        ceiling=ceiling,
        weight_trend_kg=weight_trend,
        avg_intake_7d=avg_intake(7),
        avg_intake_14d=avg_intake(14),
        note=note,
    )

    # ---- activities (last 14 days, with informational burn estimate) ----
    latest_w = weights[-1].weight_kg if weights else 75.0
    act_rows = (
        db.query(Activity)
        .filter(Activity.user_id == user_id, Activity.date >= today - timedelta(days=14))
        .order_by(Activity.date.desc(), Activity.id.desc())
        .all()
    )
    activities = [
        ActivityOut(
            id=a.id, date=a.date, type=a.type, duration_min=a.duration_min,
            notes=a.notes, calories_est=activity_kcal(a.type, a.duration_min, latest_w),
        )
        for a in act_rows
    ]

    return DietOut(
        energy=energy, nutrients=nutrients, nutrient_days=len(recent_nut), activities=activities,
        diet_plan=settings.diet_plan, fat_min_g=fat_minimum_for(db, settings),
    )


@router.get("", response_model=DietOut)
def get_diet(db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    return build_diet(db, current_user.id)


@router.post("/recalc", response_model=DietOut)
def recalc_diet(db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    return build_diet(db, current_user.id, force_recalc=True)


@router.post("/plan/generate", response_model=DietGenerateOut)
def generate_plan(
    body: DietGenerateIn,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    settings = get_or_create_settings(db, current_user.id)
    return meal_plan.generate(
        calorie_target=settings.calorie_target,
        protein_g=effective_targets(settings, trend_weight_for(db, current_user.id))["protein_target_g"],
        fat_g=settings.fat_max_g,
        meals=body.meals_per_day,
        style=body.style,
        protein_pref=body.protein_pref,
        fat_min_g=fat_minimum_for(db, settings),
        sex=settings.sex,
        prefs=settings.dietary_prefs or [],
        dislikes=settings.disliked_foods or [],
    )


def _log_day(day: date) -> date:
    if not meal_log.in_window(day):
        raise AppError(422, "invalid", f"Meals can be logged for the last {meal_log.MEAL_LOG_DAYS} days only",
                       fields=["date"])
    return day


@router.get("/log/{day}", response_model=DietLogOut)
def read_log(day: date, db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    return meal_log.get_log(get_or_create_settings(db, current_user.id), day)


@router.put("/log/{day}", response_model=DietLogOut)
def write_log(
    day: date,
    body: DietLogIn,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    settings = get_or_create_settings(db, current_user.id)
    _log_day(day)
    items = [it.model_dump() for it in body.items]
    known = meal_plan.food_index(settings.custom_foods or [])
    missing = next((it["food"] for it in items if it["food"] not in known), None)
    if missing:
        raise AppError(422, "unknown_food", f"Unknown food ({missing})", food=missing)
    return meal_log.save_log(db, settings, day, body.template_id, body.eaten, items)


# ---- food diary ----

@router.get("/diary/{day}", response_model=DiaryOut)
def read_diary(day: date, db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    return {
        "date": day,
        "entries": diary.entries_for(db, current_user.id, day),
        "nutrition": diary.nutrition_row(db, current_user.id, day),
    }


@router.get("/recent", response_model=list[FoodEntryOut])
def recent_foods(db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    return diary.recent_foods(db, current_user.id)


@router.post("/diary", response_model=FoodEntryOut, status_code=201)
def add_food(body: FoodEntryIn, db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    if body.date > local_today() + timedelta(days=1):
        raise AppError(422, "invalid", "Food can't be logged for a future day", fields=["date"])
    return diary.add_entry(db, get_or_create_settings(db, current_user.id), body)


def _entry(db: DBSession, user: User, entry_id: str):
    entry = diary.find_entry(db, user.id, entry_id)
    if entry is None:
        raise not_found("food_entry")
    return entry


@router.put("/diary/{entry_id}", response_model=FoodEntryOut)
def change_food(
    entry_id: str, body: FoodEntryPatch,
    db: DBSession = Depends(get_db), current_user: User = Depends(require_auth),
):
    return diary.change_entry(db, get_or_create_settings(db, current_user.id), _entry(db, current_user, entry_id), body)


@router.delete("/diary/{entry_id}", status_code=204)
def delete_food(entry_id: str, db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    diary.delete_entry(db, get_or_create_settings(db, current_user.id), _entry(db, current_user, entry_id))
