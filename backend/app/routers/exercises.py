"""
Exercise library CRUD.
GET  /api/exercises          — list with optional search and muscle filter
POST /api/exercises          — create custom exercise
GET  /api/exercises/{id}     — get single exercise
PUT  /api/exercises/{id}     — update exercise
DELETE /api/exercises/{id}   — delete (only custom exercises; hidden if still in use)
"""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.auth import require_auth
from app.core.db import get_db
from app.models import Exercise, User
from app.schemas import ExerciseCreate, ExerciseOut, ExerciseUpdate
from app.services.training.muscles import suggest_muscle_group
from app.core.errors import AppError, not_found

router = APIRouter(prefix="/api/exercises", tags=["exercises"])


def _visible_to(db: Session, user_id: int):
    """The shared global library plus this user's own custom exercises."""
    return db.query(Exercise).filter(
        or_(Exercise.user_id.is_(None), Exercise.user_id == user_id)
    )


def _name_taken(db: Session, user_id: int, name: str, but: Optional[int] = None) -> Optional[Exercise]:
    return _visible_to(db, user_id).filter(Exercise.name == name, Exercise.id != (but or 0)).first()


@router.get("", response_model=list[ExerciseOut])
def list_exercises(
    search: Optional[str] = Query(None, description="Substring search on name"),
    muscle: Optional[str] = Query(None, description="Filter by primary_muscle"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    """Return all exercises visible to this user (global + their own custom
    ones), optionally filtered by name search and/or muscle group."""
    q = _visible_to(db, current_user.id).filter(Exercise.is_archived.is_(False))
    if search:
        q = q.filter(Exercise.name.ilike(f"%{search}%"))
    if muscle:
        q = q.filter(Exercise.primary_muscle.ilike(f"%{muscle}%"))
    return q.order_by(Exercise.name).all()


@router.post("", response_model=ExerciseOut, status_code=201)
def create_exercise(
    body: ExerciseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    """Create a new custom exercise, owned by the caller. The canonical
    muscle group is auto-tagged from the name when not provided, so custom
    exercises feed the Ranks map. A name can be used once among the exercises
    this person sees. Making one they deleted earlier brings it back, with its
    history."""
    existing = _name_taken(db, current_user.id, body.name)
    if existing and not existing.is_archived:
        raise AppError(409, "exercise_exists", "Exercise name already exists")
    data = body.model_dump()
    if not data.get("primary_muscle_group"):
        data["primary_muscle_group"] = suggest_muscle_group(body.name, body.primary_muscle)
    if existing:
        ex = existing
        ex.is_archived = False
        for field, value in data.items():
            setattr(ex, field, value)
    else:
        ex = Exercise(user_id=current_user.id, **data)
        db.add(ex)
    db.commit()
    db.refresh(ex)
    return ex


@router.get("/{exercise_id}", response_model=ExerciseOut)
def get_exercise(
    exercise_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    ex = _visible_to(db, current_user.id).filter(Exercise.id == exercise_id).first()
    if not ex:
        raise not_found("exercise")
    return ex


@router.put("/{exercise_id}", response_model=ExerciseOut)
def update_exercise(
    exercise_id: int,
    body: ExerciseUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    ex = db.get(Exercise, exercise_id)
    if not ex or ex.user_id != current_user.id:
        # user_id is None for the seeded global library — never editable
        # here, regardless of who asks.
        raise not_found("exercise")
    if body.name is not None and _name_taken(db, current_user.id, body.name, but=ex.id):
        raise AppError(409, "exercise_exists", "Exercise name already exists")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(ex, field, value)
    db.commit()
    db.refresh(ex)
    return ex


@router.delete("/{exercise_id}", status_code=204)
def delete_exercise(
    exercise_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    ex = db.get(Exercise, exercise_id)
    if not ex or ex.user_id != current_user.id:
        raise not_found("exercise")
    if not ex.is_custom:
        raise AppError(403, "builtin_exercise", "Cannot delete built-in exercises")
    # Still used by a routine or a past workout: hide it, so those keep working
    # and the history keeps its name.
    if ex.routine_exercises or ex.session_exercises:
        ex.is_archived = True
    else:
        db.delete(ex)
    db.commit()
