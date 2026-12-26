"""The food diary: one FoodEntry per food eaten, and the day's nutrition that
follows from it.

A day's nutrition = the plan's ticked meals (settings.meal_log, see
meal_log.py) + the diary's entries. It is written as a *manual* nutrition row
through services/health/store.upsert_nutrition, so logged foods win over Apple
Health (owner's ruling, December 2026).

Each entry carries its own copy of the food's values per 100 g, so a later
update of a food database never rewrites history. A value the source doesn't
have is left out, never 0. A deleted entry stays as a marker (`deleted`),
because sync sends rows, not absences.
Twin: frontend/src/local/api/diary.js.
"""
from __future__ import annotations

import math
from datetime import date, timedelta

from sqlalchemy.orm import Session as DBSession

from app.models import AppSettings, FoodEntry, NutritionDay
from app.schemas import FoodEntryIn, FoodEntryPatch, NutritionDayCreate
from app.services.diet.meal_plan import food_index, round_half_up, totals
from app.services.health.store import upsert_nutrition

MACROS = ("kcal", "protein_g", "carbs_g", "fat_g", "fiber_g")
RECENT_DAYS = 90
RECENT_FOODS = 40


def entries_for(db: DBSession, user_id: int, day: date) -> list[FoodEntry]:
    return (
        db.query(FoodEntry)
        .filter(FoodEntry.user_id == user_id, FoodEntry.date == day, FoodEntry.deleted.is_(False))
        .order_by(FoodEntry.created_at, FoodEntry.uuid).all()
    )


def _amounts(entry: FoodEntry) -> dict[str, float]:
    """What was eaten: the per-100 g values times the weight."""
    f = (entry.grams or 0) / 100.0
    return {
        k: v * f for k, v in (entry.nutrients or {}).items()
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    }


def _ticked(settings: AppSettings, day: date) -> list[dict]:
    """The plan's ticked foods, when they count (meal tracking on)."""
    if settings.plan_tracking is False:
        return []
    return ((settings.meal_log or {}).get(day.isoformat()) or {}).get("items") or []


def day_total(day: date, ticked: list[dict], entries: list[FoodEntry], foods: dict) -> NutritionDayCreate:
    t = totals([it for it in ticked if it["food"] in foods], foods)
    micros = dict(t["micros"])
    macros = {k: t[k] for k in MACROS}
    for e in entries:
        for k, v in _amounts(e).items():
            if k in macros:
                macros[k] += v
            else:
                micros[k] = micros.get(k, 0.0) + v
    macros = {k: round_half_up(v * 10) / 10 for k, v in macros.items()}
    micros = {k: round_half_up(v * 1000) / 1000 for k, v in micros.items()}
    micros["fiber_g"] = macros["fiber_g"]
    return NutritionDayCreate(
        date=day, calories=macros["kcal"], protein_g=macros["protein_g"], carbs_g=macros["carbs_g"],
        fat_g=macros["fat_g"], micros=micros, source="manual",
    )


def nutrition_row(db: DBSession, user_id: int, day: date) -> NutritionDay | None:
    return db.query(NutritionDay).filter(NutritionDay.user_id == user_id, NutritionDay.date == day).first()


def refresh_day(db: DBSession, settings: AppSettings, day: date, clear: bool = True) -> None:
    """Write the day's nutrition again from what is logged. With nothing logged
    any more, `clear` drops the row the diary wrote."""
    ticked, entries = _ticked(settings, day), entries_for(db, settings.user_id, day)
    if ticked or entries:
        upsert_nutrition(db, day_total(day, ticked, entries, food_index(settings.custom_foods or [])), settings.user_id)
    elif clear:
        row = nutrition_row(db, settings.user_id, day)
        if row and row.source == "manual":
            db.delete(row)


def _keep_typed_total(db: DBSession, settings: AppSettings, day: date) -> None:
    """A total typed in by hand would vanish under the first logged food, so it
    becomes an entry of its own first."""
    if _ticked(settings, day) or entries_for(db, settings.user_id, day):
        return
    row = nutrition_row(db, settings.user_id, day)
    if row is None or row.source != "manual":
        return
    values = {k: v for k, v in (row.micros or {}).items() if k in FoodEntryIn.KEYS and v is not None}
    values |= {"kcal": row.calories, "protein_g": row.protein_g, "carbs_g": row.carbs_g, "fat_g": row.fat_g}
    db.add(FoodEntry(user_id=settings.user_id, date=day, meal="snack", name="Day total", grams=100,
                     source="typed", nutrients=values))


def add_entry(db: DBSession, settings: AppSettings, body: FoodEntryIn) -> FoodEntry:
    _keep_typed_total(db, settings, body.date)
    entry = FoodEntry(user_id=settings.user_id, **body.model_dump())
    db.add(entry)
    db.flush()
    refresh_day(db, settings, body.date)
    db.commit()
    db.refresh(entry)
    return entry


def find_entry(db: DBSession, user_id: int, uuid: str) -> FoodEntry | None:
    return db.query(FoodEntry).filter(
        FoodEntry.user_id == user_id, FoodEntry.uuid == uuid, FoodEntry.deleted.is_(False),
    ).first()


def change_entry(db: DBSession, settings: AppSettings, entry: FoodEntry, body: FoodEntryPatch) -> FoodEntry:
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(entry, k, v)
    db.flush()
    refresh_day(db, settings, entry.date)
    db.commit()
    db.refresh(entry)
    return entry


def delete_entry(db: DBSession, settings: AppSettings, entry: FoodEntry) -> None:
    entry.deleted = True
    db.flush()
    refresh_day(db, settings, entry.date)
    db.commit()


def recent_foods(db: DBSession, user_id: int) -> list[FoodEntry]:
    """The foods logged lately, newest first, each once."""
    rows = (
        db.query(FoodEntry)
        .filter(FoodEntry.user_id == user_id, FoodEntry.deleted.is_(False),
                FoodEntry.source.notin_(("quick", "typed")),
                FoodEntry.date >= date.today() - timedelta(days=RECENT_DAYS))
        .order_by(FoodEntry.created_at.desc()).all()
    )
    seen: dict[tuple, FoodEntry] = {}
    for r in rows:
        seen.setdefault((r.source, r.source_id or r.name), r)
    return list(seen.values())[:RECENT_FOODS]


def after_sync(db: DBSession, settings: AppSettings, rows: list[FoodEntry]) -> None:
    """Two devices can each add foods to the same day offline, and each sends a
    day total that misses the other's. Add the day up again here. A day left
    empty loses its total too, unless that was typed in after the last delete."""
    for day in {r.date for r in rows}:
        last = max(r.updated_at for r in rows if r.date == day)
        total = nutrition_row(db, settings.user_id, day)
        refresh_day(db, settings, day, clear=total is not None and total.updated_at <= last)
