"""Workout generator — preview a program and apply it as routines.

GET  /api/generator/options  — split types + muscle groups for the form
POST /api/generator/preview  — build a program from inputs (not persisted)
POST /api/generator/apply    — persist it, replacing previously-generated
                               routines only (hand-made routines are untouched)
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session as DBSession

from app.core.auth import require_auth
from app.core.db import get_db
from app.models import Exercise, Routine, RoutineExercise, User
from app.schemas import GeneratorRequest, RoutineOut
from app.services.training import generator
from app.services.training.exercise_library import CORE_EXERCISES
from app.services.training.generator import SPLIT_LABELS, SPLITS
from app.services.training.muscles import MUSCLE_GROUPS, resolved_volume_targets
from app.services.user_settings import get_or_create_settings

router = APIRouter(prefix="/api/generator", tags=["generator"])


def _validate(body: GeneratorRequest) -> None:
    if body.split_type not in SPLITS:
        raise HTTPException(status_code=422, detail=f"split_type must be one of {list(SPLITS)}")
    bad = [m for m in body.priority_muscles if m not in MUSCLE_GROUPS]
    if bad:
        raise HTTPException(status_code=422, detail=f"unknown priority muscles: {bad}")


def _exercises_by_group(db: DBSession, user_id: int) -> dict[str, list]:
    out: dict[str, list] = {}
    rows = db.query(Exercise).filter(
        Exercise.primary_muscle_group.isnot(None),
        Exercise.is_archived.is_(False),   # deleted by the user, kept for its history
        # Core library + the user's own, not all ~700 (see CORE_EXERCISES).
        or_(
            and_(Exercise.user_id.is_(None), Exercise.name.in_(CORE_EXERCISES)),
            Exercise.user_id == user_id,
        ),
    ).all()
    for ex in rows:
        out.setdefault(ex.primary_muscle_group, []).append(ex)
    return out


def _build(db: DBSession, body: GeneratorRequest, user_id: int) -> generator.GenProgram:
    targets = resolved_volume_targets(get_or_create_settings(db, user_id).volume_targets)
    return generator.generate(
        priority=body.priority_muscles,
        days_per_week=body.days_per_week,
        split_type=body.split_type,
        targets=targets,
        exercises_by_group=_exercises_by_group(db, user_id),
    )


def _program_dict(prog: generator.GenProgram) -> dict:
    return {
        "split_type": prog.split_type,
        "split_label": prog.split_label,
        "days_per_week": prog.days_per_week,
        "arrangement": prog.arrangement,
        "weekly_sets": prog.weekly_sets,
        "targets": {m: {"low": lo, "high": hi} for m, (lo, hi) in prog.targets.items()},
        "notes": prog.notes,
        "note_items": prog.note_items,
        "routines": [
            {
                "name": r.name,
                "day_type": r.day_type,
                "exercises": [
                    {
                        "exercise_id": e.exercise_id, "name": e.name,
                        "muscle_group": e.muscle_group, "sets": e.sets,
                        "rep_low": e.rep_low, "rep_high": e.rep_high,
                        "is_compound": e.is_compound,
                    }
                    for e in r.exercises
                ],
            }
            for r in prog.routines
        ],
    }


@router.get("/options")
def options(_: User = Depends(require_auth)):
    """Split types and muscle groups to drive the generator form."""
    return {
        "muscle_groups": MUSCLE_GROUPS,
        "split_types": [{"value": k, "label": SPLIT_LABELS[k]} for k in SPLITS],
    }


@router.post("/preview")
def preview(
    body: GeneratorRequest,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    _validate(body)
    return _program_dict(_build(db, body, current_user.id))


@router.post("/apply")
def apply(
    body: GeneratorRequest,
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    """Persist the generated program. Deterministic, so it saves exactly what
    the review screen showed. Replaces only routines tagged 'generated'."""
    _validate(body)
    user_id = current_user.id
    prog = _build(db, body, user_id)

    old = db.query(Routine).filter(Routine.user_id == user_id, Routine.source == "generated").all()
    replaced = len(old)
    for r in old:
        db.delete(r)
    db.flush()

    created: list[Routine] = []
    for r in prog.routines:
        routine = Routine(user_id=user_id, name=r.name, source="generated")
        db.add(routine)
        db.flush()
        for pos, e in enumerate(r.exercises):
            db.add(RoutineExercise(
                user_id=user_id,
                routine_id=routine.id,
                exercise_id=e.exercise_id,
                position=pos,
                target_sets=e.sets,
                target_rep_low=e.rep_low,
                target_rep_high=e.rep_high,
                rest_seconds=180 if e.is_compound else 90,
            ))
        created.append(routine)

    db.commit()
    for routine in created:
        db.refresh(routine)

    return {
        "replaced": replaced,
        "notes": prog.notes,
        "note_items": prog.note_items,
        "routines": [RoutineOut.model_validate(r) for r in created],
    }
