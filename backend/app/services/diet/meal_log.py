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
services/health/store.upsert_nutrition, the only writer of health rows, together with
the day's food diary entries (diary.refresh_day).
Twin: frontend/src/local/api/diet.js (saveMealLog).
"""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy.orm import Session as DBSession

from app.core.localtime import local_today
from app.models import AppSettings
from app.services.diet.diary import keep_old_ticks, refresh_day

MEAL_LOG_DAYS = 62


def in_window(day: date) -> bool:
    """Days a log can be written for: the last MEAL_LOG_DAYS days up to tomorrow."""
    today = local_today()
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


def save_log(db: DBSession, settings: AppSettings, day: date, template_id, eaten, items) -> dict:
    """Store the day's log and, with tracking on, write (or clear) its nutrition."""
    key = day.isoformat()
    log = dict(settings.meal_log or {})
    had_items = bool((log.get(key) or {}).get("items"))
    log[key] = {"template_id": template_id, "eaten": sorted(set(eaten)), "items": items}
    cutoff = (local_today() - timedelta(days=MEAL_LOG_DAYS)).isoformat()
    if tracking_on(settings):
        for d, v in log.items():
            if d < cutoff:
                keep_old_ticks(db, settings, date.fromisoformat(d), v.get("items") or [])
    settings.meal_log = {d: v for d, v in log.items() if d >= cutoff}

    if tracking_on(settings) and (items or had_items):
        refresh_day(db, settings, day)
    db.commit()
    db.refresh(settings)
    return get_log(settings, day)
