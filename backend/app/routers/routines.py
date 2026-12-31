"""
Routine CRUD.
GET    /api/routines          — list all routines
POST   /api/routines          — create routine
GET    /api/routines/{id}     — get routine with exercises
PUT    /api/routines/{id}     — replace routine (name + exercise list)
DELETE /api/routines/{id}     — delete routine
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.auth import require_auth
from app.core.db import get_db
from app.models import Exercise, Routine, RoutineExercise, User
from app.schemas import RoutineCreate, RoutineOut, RoutineUpdate
from app.core.errors import not_found

router = APIRouter(prefix="/api/routines", tags=["routines"])


def _build_routine_exercises(
    db: Session, routine: Routine, exercise_defs: list, user_id: int
) -> None:
    """
    Make the routine's exercises match the provided list. An exercise that stays
    keeps its row (and so its uuid): to other devices it is then a change, not a
    deletion plus something new.
    Validates that each exercise_id exists and is visible to this user
    (global library or their own custom exercise).
    """
    old: dict[int, list[RoutineExercise]] = {}
    for row in routine.exercises:
        old.setdefault(row.exercise_id, []).append(row)
    kept: list[RoutineExercise] = []
    for ex_def in exercise_defs:
        ex = (
            db.query(Exercise)
            .filter(
                Exercise.id == ex_def.exercise_id,
                or_(Exercise.user_id.is_(None), Exercise.user_id == user_id),
            )
            .first()
        )
        if not ex:
            raise not_found("exercise")
        same = old.get(ex_def.exercise_id)
        row = same.pop(0) if same else RoutineExercise(user_id=user_id, exercise_id=ex_def.exercise_id)
        row.position = ex_def.position
        row.target_rep_low = ex_def.target_rep_low
        row.target_rep_high = ex_def.target_rep_high
        row.rest_seconds = ex_def.rest_seconds
        row.target_rir = ex_def.target_rir
        row.planned_sets = ex_def.planned_sets
        # The plan is the source of truth for how many sets there are;
        # target_sets mirrors it so the generator, coach and the
        # workout badge keep working off one number.
        row.target_sets = len(ex_def.planned_sets) if ex_def.planned_sets else ex_def.target_sets
        kept.append(row)
    routine.exercises[:] = kept   # rows left out are deleted (delete-orphan)


@router.get("", response_model=list[RoutineOut])
def list_routines(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    return db.query(Routine).filter(Routine.user_id == current_user.id).order_by(Routine.name).all()


@router.post("", response_model=RoutineOut, status_code=201)
def create_routine(
    body: RoutineCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    routine = Routine(
        user_id=current_user.id, name=body.name,
        split_id=body.split_id, notes=body.notes,
    )
    db.add(routine)
    db.flush()  # assigns routine.id before we attach exercises
    if body.exercises:
        _build_routine_exercises(db, routine, body.exercises, current_user.id)
    db.commit()
    db.refresh(routine)
    return routine


@router.get("/{routine_id}", response_model=RoutineOut)
def get_routine(
    routine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    r = db.get(Routine, routine_id)
    if not r or r.user_id != current_user.id:
        raise not_found("routine")
    return r


@router.put("/{routine_id}", response_model=RoutineOut)
def update_routine(
    routine_id: int,
    body: RoutineUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    r = db.get(Routine, routine_id)
    if not r or r.user_id != current_user.id:
        raise not_found("routine")
    if body.name is not None:
        r.name = body.name
    if body.split_id is not None:
        r.split_id = body.split_id
    if body.notes is not None:
        r.notes = body.notes
    if body.exercises is not None:
        _build_routine_exercises(db, r, body.exercises, current_user.id)
    db.commit()
    db.refresh(r)
    return r


@router.delete("/{routine_id}", status_code=204)
def delete_routine(
    routine_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    r = db.get(Routine, routine_id)
    if not r or r.user_id != current_user.id:
        raise not_found("routine")
    db.delete(r)
    db.commit()
