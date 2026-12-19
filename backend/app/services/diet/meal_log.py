"""Meal tracking (diet planner phase 3): which planned meals were eaten on a day,
plus off-plan food, and the day's nutrition that follows from it.

Kept on the settings row (settings.meal_log = {iso date: {template_id, eaten,
items}}) for the last MEAL_LOG_DAYS days, so it syncs like the rest of the
plan. `items` is a snapshot of what was eaten (the ticked meals' lines, as
sized that day, plus off-plan lines flagged `extra`), so later plan edits never
rewrite history.

Owner's Q20: ticked meals count as a *manual* nutrition entry, which Apple
Health never overwrites — unless the user turns plan tracking off, then ticks
are kept but nutrition is left alone. The write goes through
services/health/store.upsert_nutrition, the only writer of health rows.
Twin: frontend/src/local/api/diet.js (saveMealLog).
"""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.orm import Session as DBSession

from app.models import AppSettings, NutritionDay
from app.schemas import NutritionDayCreate
from app.services.diet.meal_plan import food_index, round_half_up, totals
from app.services.health.store import upsert_nutrition

MEAL_LOG_DAYS = 62


def in_window(day: date) -> bool:
    """Days a log can be written for: the last MEAL_LOG_DAYS days up to tomorrow."""
    today = date.today()
    return today - timedelta(days=MEAL_LOG_DAYS) <= day <= today + timedelta(days=1)


def tracking_on(settings: AppSettings) -> bool:
    return settings.plan_tracking is not False


def get_log(settings: AppSettings, day: date) -> dict:
    entry = (settings.meal_log or {}).get(day.isoformat()) or {}
    return {
        "date": day, "template_id": entry.get("template_id"),
        "eaten": entry.get("eaten", []), "items": entry.get("items", []),
        "tracking": tracking_on(settings),
    }


def nutrition_from_items(day: date, items: list[dict], foods: dict) -> NutritionDayCreate:
    t = totals(items, foods)
    micros = {k: round_half_up(v * 1000) / 1000 for k, v in t["micros"].items()}
    micros["fiber_g"] = t["fiber_g"]
    return NutritionDayCreate(
        date=day, calories=t["kcal"], protein_g=t["protein_g"], carbs_g=t["carbs_g"],
        fat_g=t["fat_g"], micros=micros, source="manual",
    )


def save_log(db: DBSession, settings: AppSettings, day: date, template_id, eaten, items) -> dict:
    """Store the day's log and, with tracking on, write (or clear) its nutrition."""
    key = day.isoformat()
    log = dict(settings.meal_log or {})
    had_items = bool((log.get(key) or {}).get("items"))
    log[key] = {"template_id": template_id, "eaten": sorted(set(eaten)), "items": items}
    cutoff = (date.today() - timedelta(days=MEAL_LOG_DAYS)).isoformat()
    settings.meal_log = {d: v for d, v in log.items() if d >= cutoff}

    if tracking_on(settings):
        foods = food_index(settings.custom_foods or [])
        if items:
            upsert_nutrition(db, nutrition_from_items(day, items, foods), settings.user_id)
        elif had_items:
            # Everything unticked: drop the entry the plan wrote (a manual row
            # for this date — the plan's own writes are manual too).
            row = db.query(NutritionDay).filter(
                NutritionDay.user_id == settings.user_id, NutritionDay.date == day,
                NutritionDay.source == "manual",
            ).first()
            if row:
                db.delete(row)
    db.commit()
    db.refresh(settings)
    return get_log(settings, day)
