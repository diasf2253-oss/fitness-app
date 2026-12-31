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

Two kinds of entry are made here, not by the user. Their uuid is fixed per user
and day, so two devices making the same one end up with one:
  * `typed`: a total typed in by hand, or old ticked meals (keep_old_ticks);
  * `replaced`: always `deleted`, so never counted or shown. It holds the total
    (normally Apple Health's) that logged food took the place of, and is put
    back when the day is emptied again.
Twin: frontend/src/local/api/diary.js.
"""
from __future__ import annotations

import math
from datetime import date, timedelta

from sqlalchemy.orm import Session as DBSession

from app.core.localtime import local_today
from app.models import AppSettings, FoodEntry, NutritionDay
from app.schemas import FoodEntryIn, FoodEntryPatch, NutritionDayCreate
from app.services.diet.meal_plan import food_index, round_half_up, totals
from app.services.diet.nutrition_rda import canonical_micros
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


def _all_ticked(settings: AppSettings, day: date) -> list[dict]:
    return ((settings.meal_log or {}).get(day.isoformat()) or {}).get("items") or []


def _ticked(settings: AppSettings, day: date) -> list[dict]:
    """The plan's ticked foods, when they count (meal tracking on)."""
    return [] if settings.plan_tracking is False else _all_ticked(settings, day)


def day_total(day: date, ticked: list[dict], entries: list[FoodEntry], foods: dict) -> NutritionDayCreate:
    known = [it for it in ticked if it["food"] in foods]
    t = totals(known, foods)
    micros = dict(t["micros"])
    # A macro no food of the day says anything about stays None: a day logged
    # with calories only has unknown protein, not 0 g.
    macros = {k: t[k] if known or k == "kcal" else None for k in MACROS}
    for e in entries:
        for k, v in _amounts(e).items():
            if k in macros:
                macros[k] = (macros[k] or 0.0) + v
            else:
                micros[k] = micros.get(k, 0.0) + v
    macros = {k: None if v is None else round_half_up(v * 10) / 10 for k, v in macros.items()}
    micros = {k: round_half_up(v * 1000) / 1000 for k, v in micros.items()}
    if macros["fiber_g"] is not None:
        micros["fiber_g"] = macros["fiber_g"]
    return NutritionDayCreate(
        date=day, calories=macros["kcal"], protein_g=macros["protein_g"], carbs_g=macros["carbs_g"],
        fat_g=macros["fat_g"], micros=micros, source="manual",
    )


def nutrition_row(db: DBSession, user_id: int, day: date) -> NutritionDay | None:
    return db.query(NutritionDay).filter(NutritionDay.user_id == user_id, NutritionDay.date == day).first()


def _own_entry(db: DBSession, user_id: int, day: date, kind: str, **fields) -> None:
    """Write one of the entries made here (see the module docstring)."""
    uuid = f"{kind}-{user_id}-{day.isoformat()}"
    entry = db.query(FoodEntry).filter(FoodEntry.user_id == user_id, FoodEntry.uuid == uuid).first()
    if entry is None:
        entry = FoodEntry(user_id=user_id, uuid=uuid)
        db.add(entry)
    for k, v in {"date": day, "meal": "snack", "grams": 100, "source_id": None, "deleted": False, **fields}.items():
        setattr(entry, k, v)
    db.flush()


def _row_values(row) -> dict:
    values = {**(row.micros or {}), "kcal": row.calories, "protein_g": row.protein_g,
              "carbs_g": row.carbs_g, "fat_g": row.fat_g}
    return {k: v for k, v in values.items() if v is not None}


def _empty_day(db: DBSession, user_id: int, day: date) -> None:
    """Nothing is logged any more: drop the diary's total, and put back the one it replaced."""
    row = nutrition_row(db, user_id, day)
    if row is None or row.source != "manual":
        return
    old = db.query(FoodEntry).filter(
        FoodEntry.user_id == user_id, FoodEntry.date == day, FoodEntry.source == "replaced").first()
    if old is None:
        db.delete(row)
        return
    micros = dict(old.nutrients)
    row.calories, row.protein_g = micros.pop("kcal"), micros.pop("protein_g", None)
    row.carbs_g, row.fat_g = micros.pop("carbs_g", None), micros.pop("fat_g", None)
    row.micros, row.source = micros, old.source_id


def refresh_day(db: DBSession, settings: AppSettings, day: date, clear: bool = True) -> None:
    """Write the day's nutrition again from what is logged. With nothing logged
    any more, `clear` empties the day."""
    ticked, entries = _ticked(settings, day), entries_for(db, settings.user_id, day)
    if ticked or entries:
        row = nutrition_row(db, settings.user_id, day)
        if row and row.source != "manual":
            _own_entry(db, settings.user_id, day, "replaced", name="Replaced total", source="replaced",
                       source_id=row.source, nutrients=_row_values(row), deleted=True)
        upsert_nutrition(db, day_total(day, ticked, entries, food_index(settings.custom_foods or [])), settings.user_id)
    elif clear:
        _empty_day(db, settings.user_id, day)


def _keep_typed_total(db: DBSession, settings: AppSettings, day: date) -> None:
    """A total typed in by hand would vanish under the first logged food, so it
    becomes an entry of its own first."""
    if _ticked(settings, day) or entries_for(db, settings.user_id, day):
        return
    row = nutrition_row(db, settings.user_id, day)
    if row is None or row.source != "manual":
        return
    # With tracking off, a total that is just the ticked meals wasn't typed in
    # (keeping it would count them twice once tracking is on again).
    items = _all_ticked(settings, day)
    if items and abs(day_total(day, items, [], food_index(settings.custom_foods or [])).calories - row.calories) < 1:
        return
    values = {k: v for k, v in canonical_micros(_row_values(row)).items() if k in FoodEntryIn.KEYS}
    _own_entry(db, settings.user_id, day, "total", name="Earlier total", source="typed", nutrients=values)


def keep_old_ticks(db: DBSession, settings: AppSettings, day: date, items: list[dict]) -> None:
    """The meal log is about to forget this day. If it also has diary entries, a
    later change would add it up again without its ticked meals: keep their sum."""
    if items and entries_for(db, settings.user_id, day):
        total = day_total(day, items, [], food_index(settings.custom_foods or []))
        _own_entry(db, settings.user_id, day, "plan", name="Earlier total", source="typed", nutrients=_row_values(total))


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
                FoodEntry.date >= local_today() - timedelta(days=RECENT_DAYS))
        .order_by(FoodEntry.created_at.desc()).all()
    )
    seen: dict[tuple, FoodEntry] = {}
    for r in rows:
        seen.setdefault((r.source, r.source_id or r.name), r)
    return list(seen.values())[:RECENT_FOODS]


def after_sync(db: DBSession, settings: AppSettings, rows: list[FoodEntry], totals_for: set[date]) -> None:
    """Two devices can each add foods to the same day offline, and each sends a
    day total that misses the other's. Add the day up again here. A day left
    empty loses its total too, unless that was typed in after the last delete.
    `totals_for`: days that only got a new total, from a device that may not know
    about foods logged elsewhere."""
    for day in {r.date for r in rows}:
        last = max(r.updated_at for r in rows if r.date == day)
        total = nutrition_row(db, settings.user_id, day)
        refresh_day(db, settings, day, clear=total is not None and total.updated_at <= last)
    for day in totals_for - {r.date for r in rows}:
        if entries_for(db, settings.user_id, day):
            refresh_day(db, settings, day)
