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
    SETTINGS_RULE_MESSAGES, get_or_create_settings, settings_rule_error,
)

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("", response_model=AppSettingsOut)
def read_settings(
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    return get_or_create_settings(db, current_user.id)


@router.put("", response_model=AppSettingsOut)
def update_settings(
    body: AppSettingsUpdate,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    row = get_or_create_settings(db, current_user.id)
    changes = body.model_dump(exclude_unset=True)
    # Check the row as it would be after this (partial) save, so the rules see
    # the stored experience level when only the goal is sent, and vice versa.
    merged = {
        "goal_kg_per_week": row.goal_kg_per_week,
        "training_experience": row.training_experience,
        "training_days_per_week": row.training_days_per_week,
        **changes,
    }
    code = settings_rule_error(merged)
    if code:
        raise AppError(422, code, SETTINGS_RULE_MESSAGES[code])
    for field, value in changes.items():
        setattr(row, field, value)
    db.commit()
    db.refresh(row)
    return row
