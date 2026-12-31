"""Rank ladder — per-body-part tier / division / LP from logged data and
current bodyweight.

GET /api/ranks — body-map data: every muscle group's rank (the average of its
exercises' benchmark scores) plus the per-exercise PR breakdown behind it.
GET /api/ranks/exercises — one rank per exercise, for the exercise cards.
GET /api/ranks/session/{id} — what one workout did: rank and LP gained.
"""
from fastapi import APIRouter, Depends
from sqlalchemy import or_
from sqlalchemy.orm import Session as DBSession

from app.core.auth import require_auth
from app.core.db import get_db
from app.core.errors import not_found
from app.models import Exercise, Session, User
from app.schemas import SessionRanksOut
from app.services.training import ranks as R
from app.services.training.exercise_library import counts_for_rank
from app.services.training.exercise_ranks import (
    best_alltime_by_exercise,
    exercise_ranks,
    latest_bodyweight,
    session_ranks,
)
from app.services.training.muscles import MUSCLE_GROUPS
from app.services.user_settings import get_or_create_settings

router = APIRouter(prefix="/api/ranks", tags=["ranks"])


@router.get("/exercises")
def get_exercise_ranks(
    db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)
):
    """{exercise_id: {ranked, reason, tier, division, lp, color}} — the per-exercise rank
    that colours exercise cards in the workout/exercise UI.

    Same maths as get_ranks' per-exercise contributions below, but flattened and
    keyed by exercise so a page can look one up directly instead of walking the
    body-map payload. Unranked (no real bodyweight, nothing logged, or no muscle
    group) returns the muted UNRANKED_COLOR and the `reason`.
    """
    return exercise_ranks(db, current_user.id)


@router.get("/session/{session_id}", response_model=SessionRanksOut)
def get_session_ranks(
    session_id: int, db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)
):
    """Rank and LP gained for each exercise of one workout, live or finished."""
    session = db.get(Session, session_id)
    if not session or session.user_id != current_user.id:
        raise not_found("session")
    return session_ranks(db, session, current_user.id)


@router.get("")
def get_ranks(db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    user_id = current_user.id
    settings = get_or_create_settings(db, user_id)
    cfg = R.resolve_config(settings.rank_config)
    bw = latest_bodyweight(db, user_id)
    sex = settings.sex

    # The shared global library plus this user's own custom exercises.
    exercises = db.query(Exercise).filter(
        or_(Exercise.user_id.is_(None), Exercise.user_id == user_id)
    ).all()
    by_id = {e.id: e for e in exercises}
    by_group: dict[str, list[int]] = {}
    for e in exercises:
        if e.primary_muscle_group and counts_for_rank(e.name, e.equipment, e.media_slug):
            by_group.setdefault(e.primary_muscle_group, []).append(e.id)

    best_all = best_alltime_by_exercise(db, user_id)

    # A muscle's rank is the AVERAGE of its exercises' scores. Each exercise's
    # score = all-time best 1RM ÷ bodyweight, measured against that exercise's
    # own benchmark (equipment- and unilateral-aware for custom exercises), so
    # every logged movement for the muscle contributes.
    body_parts = []
    for m in list(MUSCLE_GROUPS) + list(R.BODY_MAP_EXTRA):
        contribs = []
        if bw:
            for eid in by_group.get(m, []):
                rec = best_all.get(eid)
                if not rec:
                    continue
                e1rm, w, reps = rec
                ex = by_id[eid]
                bench = R.exercise_benchmark(ex.name, m, sex, cfg, ex.equipment)
                score = (e1rm / bw) / bench
                er = R.compute_rank(score, R.COMMON_ANCHORS)
                contribs.append({
                    "exercise_name": ex.name,
                    "equipment": ex.equipment,
                    "best_1rm": round(e1rm, 1),
                    "best_set": f"{w:g} kg × {reps}",
                    "relative": round(e1rm / bw, 2),
                    "score": round(score, 2),
                    "tier": er["tier"], "tier_index": er["tier_index"],
                    "division": er["division"], "lp": er["lp"], "color": er["color"],
                })
        contribs.sort(key=lambda c: (-(c["tier_index"] + c["lp"] / 100), c["exercise_name"]))
        bp = {"muscle": m, "ranked": False, "color": R.UNRANKED_COLOR,
              # tracked = part of the muscle taxonomy; BODY_MAP_EXTRA regions
              # are anatomy-only and can never rank.
              "tracked": m in MUSCLE_GROUPS,
              "n_exercises": len(contribs), "exercises": contribs}
        if contribs:
            mean_score = sum(c["score"] for c in contribs) / len(contribs)
            rank = R.compute_rank(mean_score, R.COMMON_ANCHORS)
            bp.update({"ranked": True, "score": round(mean_score, 2), **rank})
        body_parts.append(bp)

    return {
        "bodyweight": bw, "sex": sex,
        "tiers": R.TIERS, "tier_colors": R.TIER_COLORS, "unranked_color": R.UNRANKED_COLOR,
        "body_parts": body_parts,
        "note": None if bw else "Log your bodyweight to see ranks.",
    }
