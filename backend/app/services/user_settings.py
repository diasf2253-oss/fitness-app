"""Per-user app settings (the AppSettings row) — shared lookup used by many
routers and services. HTTP endpoints live in routers/settings.py.

Also the cross-field rules a settings row must satisfy. They are checked on
the *merged* state (what's stored + what's being changed), because a save is
partial: sending goal −1.0 % alone is fine for someone already marked 3+ years.

The weekly goal (``goal_pct_per_week``, % of bodyweight) and protein
(``protein_g_per_kg``) are stored as ratios; the kg/week and grams the app
shows and the engines use are derived from the trend weight on every read
(``effective_targets``). The old ``goal_kg_per_week`` / ``protein_target_g``
columns are kept only as a mirror for app versions that predate the change.
Mirrored in frontend/src/local/settingsRules.js for the local-first phone.
"""
from sqlalchemy.orm import Session as DBSession

from pydantic import ValidationError

from app.core.db import get_or_create_user_row
from app.models import AppSettings, WeightLog
from app.services.diet import goal_targets
from app.services.diet.meal_plan import fat_minimum_g
from app.services.diet.weight_trend import iso_week_start

# Experience level that unlocks the aggressive options (−1.0 %/week, 7 days).
VETERAN = "3plus"
# Below this weekly goal (% of bodyweight; a faster cut) needs VETERAN.
SAFE_MIN_GOAL = goal_targets.SAFE_MIN_PCT
# Columns now derived from the ratios. Kept in API answers and the database
# (mirrored on save) for older app versions, never read as a user's choice,
# and ignored when a device pushes them through sync.
LEGACY_DERIVED_FIELDS = ("goal_kg_per_week", "protein_target_g")
TRAINING_EXPERIENCE = ("new", "lt1", "1to3", VETERAN)
INTRO_REASONS = ("lose_fat", "build_muscle", "get_stronger", "get_healthier", "exploring")
# Interface languages (NULL = never chosen ⇒ English). Twin: frontend/src/i18n/index.js.
LANGUAGES = ("en", "pt-BR", "de")


def get_or_create_settings(db: DBSession, user_id: int) -> AppSettings:
    """Fetch this user's settings row, creating it with defaults if absent."""
    row = db.query(AppSettings).filter(AppSettings.user_id == user_id).first()
    if not row:
        row = get_or_create_user_row(db, AppSettings, user_id)
        db.commit()
        db.refresh(row)
    return row


# English text for each cross-field rule code; the app translates the code
# (frontend errors.<code>). Twin: frontend/src/local/settingsRules.js.
SETTINGS_RULE_MESSAGES = {
    "goal_needs_veteran": "A goal faster than −0.75% of bodyweight a week needs 3+ years of training.",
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


def uncounted_weight_sources() -> tuple[str, ...]:
    """Weigh-ins no calculation may use: ours, not the person's (see below)."""
    from app.core.config import settings as app_config
    return trend_excluded_sources(app_config.app_env)


def trend_excluded_sources(app_env: str) -> tuple[str, ...]:
    """Weigh-in sources the trend weight ignores. Production: every derived
    source (sample, estimated) — invented data never sets a real target.
    Staging only: labelled fictional 'sample' weigh-ins count too, so the
    owner can see the % goal and g/kg protein working on fictional data
    (app.cli.seed_sample). Twin: goalTargets.trendExcludedSources."""
    from app.services.health.store import DERIVED_SOURCES
    if app_env == "staging":
        return tuple(s for s in DERIVED_SOURCES if s != "sample")
    return DERIVED_SOURCES


def trend_weight_for(db: DBSession, user_id: int) -> float | None:
    """The trend weight: the average of the most recent ISO week that has
    weigh-ins from a counted source (real only, except 'sample' on staging —
    see trend_excluded_sources), or None with none.
    Twin: local/api/diet.js trendWeightFor."""
    excluded = uncounted_weight_sources()
    real = (WeightLog.user_id == user_id, WeightLog.source.notin_(excluded))
    latest = db.query(WeightLog.date).filter(*real).order_by(WeightLog.date.desc()).first()
    if latest is None:
        return None
    rows = db.query(WeightLog).filter(*real, WeightLog.date >= iso_week_start(latest[0])).all()
    return goal_targets.trend_weight({r.date: r.weight_kg for r in rows}, latest[0])


def effective_targets(row: AppSettings, trend_kg: float | None) -> dict:
    """{'goal_kg_per_week', 'protein_target_g'} for this row at this trend weight."""
    return {
        "goal_kg_per_week": goal_targets.goal_kg_per_week(row.goal_pct_per_week, trend_kg),
        "protein_target_g": goal_targets.protein_grams(row.protein_g_per_kg, trend_kg, row.protein_target_g),
    }


def mirror_legacy(row: AppSettings, trend_kg: float | None) -> None:
    """Write the derived kg/week and grams into the old columns, so an app
    version that still reads them sees today's numbers. Only with a weight:
    with none, the old values are the best guess there is."""
    if trend_kg:
        for field, value in effective_targets(row, trend_kg).items():
            if getattr(row, field) != value:
                setattr(row, field, value)


def convert_legacy_changes(changes: dict, row: AppSettings, trend_kg: float | None) -> dict:
    """An older client's PUT /api/settings still sends kg/week and grams:
    turn them into the ratios instead of refusing them (clamped into range).
    A ratio sent in the same body wins."""
    changes = dict(changes)
    kg = changes.pop("goal_kg_per_week", None)
    if kg is not None and "goal_pct_per_week" not in changes:
        # Range-clamp only: the veteran rule below still answers 422, as before.
        changes["goal_pct_per_week"], _ = goal_targets.pct_from_kg(kg, trend_kg, veteran=True)
    grams = changes.pop("protein_target_g", None)
    if grams is not None and "protein_g_per_kg" not in changes:
        if trend_kg:
            changes["protein_g_per_kg"], _ = goal_targets.ratio_from_grams(grams, trend_kg)
        # no weight: nothing to convert against — keep the grams as the fallback
        else:
            changes["protein_target_g"] = grams
    return changes


def fat_minimum_for(db: DBSession, row: AppSettings) -> int:
    """The lowest fat target a save accepts (owner's Q2): 0.6 g per kg of real
    bodyweight, or 20 % of calories with no weigh-in. Twin: mealPlan.fatMinimumG."""
    return fat_minimum_g(latest_real_weight(db, row.user_id), row.calorie_target)


def settings_rule_error(merged: dict) -> str | None:
    """The code of the first broken cross-field rule in a merged settings dict,
    or None. Its English text is SETTINGS_RULE_MESSAGES[code].

    Single-field ranges (goal −1.0…+1.0 %, protein 1.8…2.2 g/kg, days 0…7,
    calories ≥ 1,600) live in the Pydantic schema; these are the rules that
    depend on another field.
    """
    veteran = merged.get("training_experience") == VETERAN
    goal = merged.get("goal_pct_per_week")
    if goal is not None and goal < SAFE_MIN_GOAL and not veteran:
        return "goal_needs_veteran"
    if merged.get("training_days_per_week") == 7 and not veteran:
        return "days_needs_veteran"
    return None


AREAS = ("health", "training", "diet")


def valid_areas(value) -> bool:
    """A non-empty list of distinct known areas (what enabled_areas may hold)."""
    return (isinstance(value, list) and 0 < len(value) == len({str(v) for v in value})
            and all(v in AREAS for v in value))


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
    if row.enabled_areas is not None and not valid_areas(row.enabled_areas):
        row.enabled_areas = None  # a malformed list falls back to all three areas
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
    # The ratios: onto their steps and into range (a missing value ⇒ default).
    pct = goal_targets.DEFAULT_PCT if row.goal_pct_per_week is None else goal_targets.snap_pct(row.goal_pct_per_week)
    if pct != row.goal_pct_per_week:
        row.goal_pct_per_week = pct
        changed = True
    ratio = (goal_targets.DEFAULT_PROTEIN if row.protein_g_per_kg is None
             else goal_targets.snap_protein(row.protein_g_per_kg))
    if ratio != row.protein_g_per_kg:
        row.protein_g_per_kg = ratio
        changed = True
    if row.training_experience == VETERAN:
        return changed
    if row.goal_pct_per_week < SAFE_MIN_GOAL:
        row.goal_pct_per_week = SAFE_MIN_GOAL
        changed = True
    if row.training_days_per_week == 7:
        row.training_days_per_week = 6
        changed = True
    return changed
