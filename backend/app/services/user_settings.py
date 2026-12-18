"""Per-user app settings (the AppSettings row) — shared lookup used by many
routers and services. HTTP endpoints live in routers/settings.py.

Also the cross-field rules a settings row must satisfy. They are checked on
the *merged* state (what's stored + what's being changed), because a save is
partial: sending goal −1.0 alone is fine for someone already marked 3+ years.
Mirrored in frontend/src/local/settingsRules.js for the local-first phone.
"""
from sqlalchemy.orm import Session as DBSession

from app.models import AppSettings

# Experience level that unlocks the aggressive options (−1.0 kg/week, 7 days).
VETERAN = "3plus"
# Below this weekly goal (a faster cut) needs VETERAN.
SAFE_MIN_GOAL = -0.5
TRAINING_EXPERIENCE = ("new", "lt1", "1to3", VETERAN)
INTRO_REASONS = ("lose_fat", "build_muscle", "get_stronger", "get_healthier", "exploring")


def get_or_create_settings(db: DBSession, user_id: int) -> AppSettings:
    """Fetch this user's settings row, creating it with defaults if absent."""
    row = db.query(AppSettings).filter(AppSettings.user_id == user_id).first()
    if not row:
        row = AppSettings(user_id=user_id)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def settings_rule_error(merged: dict) -> str | None:
    """The first broken cross-field rule in a merged settings dict, or None.

    Single-field ranges (goal −1.0…+0.5, days 0…7, calories ≥ 1,600) live in
    the Pydantic schema; these are the rules that depend on another field.
    """
    veteran = merged.get("training_experience") == VETERAN
    goal = merged.get("goal_kg_per_week")
    if goal is not None and goal < SAFE_MIN_GOAL and not veteran:
        return "A goal faster than −0.5 kg/week needs 3+ years of training."
    if merged.get("training_days_per_week") == 7 and not veteran:
        return "Training 7 days a week needs 3+ years of training."
    return None


def clamp_settings(row: AppSettings) -> bool:
    """Pull a row that breaks the cross-field rules back into range, in place.
    Returns True if anything changed.

    Used by the sync merge, which can't reject one row with a 422 the way the
    settings endpoint does — a whole device's push would fail. The phone
    enforces the same rules before saving, so this is a safety net only.
    """
    if row.training_experience == VETERAN:
        return False
    changed = False
    if row.goal_kg_per_week is not None and row.goal_kg_per_week < SAFE_MIN_GOAL:
        row.goal_kg_per_week = SAFE_MIN_GOAL
        changed = True
    if row.training_days_per_week == 7:
        row.training_days_per_week = 6
        changed = True
    return changed
