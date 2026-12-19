"""Per-user app settings (the AppSettings row) — shared lookup used by many
routers and services. HTTP endpoints live in routers/settings.py.

Also the cross-field rules a settings row must satisfy. They are checked on
the *merged* state (what's stored + what's being changed), because a save is
partial: sending goal −1.0 alone is fine for someone already marked 3+ years.
Mirrored in frontend/src/local/settingsRules.js for the local-first phone.
"""
from sqlalchemy.orm import Session as DBSession

from pydantic import ValidationError

from app.models import AppSettings, WeightLog
from app.services.diet.meal_plan import fat_minimum_g

# Experience level that unlocks the aggressive options (−1.0 kg/week, 7 days).
VETERAN = "3plus"
# Below this weekly goal (a faster cut) needs VETERAN.
SAFE_MIN_GOAL = -0.5
TRAINING_EXPERIENCE = ("new", "lt1", "1to3", VETERAN)
INTRO_REASONS = ("lose_fat", "build_muscle", "get_stronger", "get_healthier", "exploring")
# Interface languages (NULL = never chosen ⇒ English). Twin: frontend/src/i18n/index.js.
LANGUAGES = ("en", "pt-BR", "de")


def get_or_create_settings(db: DBSession, user_id: int) -> AppSettings:
    """Fetch this user's settings row, creating it with defaults if absent."""
    row = db.query(AppSettings).filter(AppSettings.user_id == user_id).first()
    if not row:
        row = AppSettings(user_id=user_id)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


# English text for each cross-field rule code; the app translates the code
# (frontend errors.<code>). Twin: frontend/src/local/settingsRules.js.
SETTINGS_RULE_MESSAGES = {
    "goal_needs_veteran": "A goal faster than −0.5 kg/week needs 3+ years of training.",
    "days_needs_veteran": "Training 7 days a week needs 3+ years of training.",
    "fat_below_minimum": "Fat can't go below {min} g a day.",
    "unknown_food": "This plan uses a food that doesn't exist ({food}).",
}

# The settings fields that name foods; a save touching any of them is checked
# on the merged row, so deleting a custom food that a plan still uses fails.
DIET_FOOD_FIELDS = ("diet_plan", "custom_foods", "saved_meals", "food_prices", "disliked_foods")


def diet_food_error(merged: dict) -> str | None:
    """The first food key the merged row uses that is neither built in nor one
    of the user's custom foods, or None. Twin: settingsRules.unknownFood."""
    from app.services.diet.meal_plan import food_index
    known = food_index(merged.get("custom_foods") or [])
    used: list[str] = []
    for t in (merged.get("diet_plan") or {}).get("templates", []):
        used += [it["food"] for it in t.get("items", [])]
    for m in merged.get("saved_meals") or []:
        used += [it["food"] for it in m.get("items", [])]
    used += list((merged.get("food_prices") or {}).keys())
    used += list(merged.get("disliked_foods") or [])
    for key in used:
        if key not in known:
            return key
    return None


def latest_real_weight(db: DBSession, user_id: int) -> float | None:
    """Most recent real weigh-in (never a sample/estimated row), or None."""
    from app.services.health.store import DERIVED_SOURCES  # store imports this module
    row = (
        db.query(WeightLog)
        .filter(WeightLog.user_id == user_id, WeightLog.source.notin_(DERIVED_SOURCES))
        .order_by(WeightLog.date.desc())
        .first()
    )
    return row.weight_kg if row else None


def fat_minimum_for(db: DBSession, row: AppSettings) -> int:
    """The lowest fat target a save accepts (owner's Q2): 0.6 g per kg of real
    bodyweight, or 20 % of calories with no weigh-in. Twin: mealPlan.fatMinimumG."""
    return fat_minimum_g(latest_real_weight(db, row.user_id), row.calorie_target)


def settings_rule_error(merged: dict) -> str | None:
    """The code of the first broken cross-field rule in a merged settings dict,
    or None. Its English text is SETTINGS_RULE_MESSAGES[code].

    Single-field ranges (goal −1.0…+0.5, days 0…7, calories ≥ 1,600) live in
    the Pydantic schema; these are the rules that depend on another field.
    """
    veteran = merged.get("training_experience") == VETERAN
    goal = merged.get("goal_kg_per_week")
    if goal is not None and goal < SAFE_MIN_GOAL and not veteran:
        return "goal_needs_veteran"
    if merged.get("training_days_per_week") == 7 and not veteran:
        return "days_needs_veteran"
    return None


def clamp_settings(row: AppSettings) -> bool:
    """Pull a row that breaks the cross-field rules back into range, in place.
    Returns True if anything changed.

    Used by the sync merge, which can't reject one row with a 422 the way the
    settings endpoint does — a whole device's push would fail. The phone
    enforces the same rules before saving, so this is a safety net only.
    """
    changed = False
    if row.language is not None and row.language not in LANGUAGES:
        row.language = None  # an unknown language falls back to English
        changed = True
    if row.diet_plan is not None:
        from app.schemas import DietPlan
        try:
            DietPlan.model_validate(row.diet_plan)
        except ValidationError:
            row.diet_plan = None  # a malformed plan falls back to "not answered"
            changed = True
    # The other diet fields: anything malformed falls back to "none".
    from pydantic import TypeAdapter
    from app.schemas import AppSettingsUpdate
    for field in ("custom_foods", "saved_meals", "food_prices", "currency", "dietary_prefs", "disliked_foods"):
        value = getattr(row, field)
        if value is None:
            continue
        try:
            TypeAdapter(AppSettingsUpdate.model_fields[field].annotation).validate_python(value)
        except ValidationError:
            setattr(row, field, None)
            changed = True
    if row.training_experience == VETERAN:
        return changed
    if row.goal_kg_per_week is not None and row.goal_kg_per_week < SAFE_MIN_GOAL:
        row.goal_kg_per_week = SAFE_MIN_GOAL
        changed = True
    if row.training_days_per_week == 7:
        row.training_days_per_week = 6
        changed = True
    return changed
