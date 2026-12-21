"""
App settings — single-row table, id=1 always.

GET  /api/settings    — read current settings
PUT  /api/settings    — update (partial: only send fields you want to change)
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session as DBSession

from app.core.auth import require_auth
from app.core.db import get_db
from app.models import User
from app.schemas import AppSettingsOut, AppSettingsUpdate
from app.core.errors import AppError
from app.services.user_settings import (
    DIET_FOOD_FIELDS, SETTINGS_RULE_MESSAGES, convert_legacy_changes, diet_food_error,
    effective_targets, fat_minimum_for, get_or_create_settings, mirror_legacy,
    settings_rule_error, trend_weight_for,
)

router = APIRouter(prefix="/api/settings", tags=["settings"])


def settings_out(row, trend_kg) -> AppSettingsOut:
    """The row, with kg/week and protein grams derived from today's trend
    weight (the stored legacy columns are never returned as a choice)."""
    out = AppSettingsOut.model_validate(row)
    for field, value in effective_targets(row, trend_kg).items():
        setattr(out, field, value)
    out.weight_trend_kg = trend_kg
    return out


@router.get("", response_model=AppSettingsOut)
def read_settings(
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    row = get_or_create_settings(db, current_user.id)
    return settings_out(row, trend_weight_for(db, current_user.id))


@router.put("", response_model=AppSettingsOut)
def update_settings(
    body: AppSettingsUpdate,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    row = get_or_create_settings(db, current_user.id)
    trend = trend_weight_for(db, current_user.id)
    # Older app versions still send kg/week and protein grams: convert them.
    changes = convert_legacy_changes(body.model_dump(exclude_unset=True), row, trend)
    # Check the row as it would be after this (partial) save, so the rules see
    # the stored experience level when only the goal is sent, and vice versa.
    merged = {
        "goal_pct_per_week": row.goal_pct_per_week,
        "training_experience": row.training_experience,
        "training_days_per_week": row.training_days_per_week,
        **changes,
    }
    code = settings_rule_error(merged)
    if code:
        raise AppError(422, code, SETTINGS_RULE_MESSAGES[code])
    if any(f in changes for f in DIET_FOOD_FIELDS):
        food = diet_food_error({**{f: getattr(row, f) for f in DIET_FOOD_FIELDS}, **changes})
        if food:
            raise AppError(422, "unknown_food", SETTINGS_RULE_MESSAGES["unknown_food"].format(food=food), food=food)
    # Fat minimum — only when fat is being changed, so a row saved before the
    # rule existed is left alone until next edited (like the 1,600 kcal floor).
    if changes.get("fat_max_g") is not None:
        fat_min = fat_minimum_for(db, row)
        if changes["fat_max_g"] < fat_min:
            raise AppError(422, "fat_below_minimum",
                           SETTINGS_RULE_MESSAGES["fat_below_minimum"].format(min=fat_min),
                           min=fat_min)
    for field, value in changes.items():
        setattr(row, field, value)
    mirror_legacy(row, trend)
    db.commit()
    db.refresh(row)
    return settings_out(row, trend)
