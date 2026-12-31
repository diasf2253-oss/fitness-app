"""Rank of each exercise, and what one workout did to it.

Ranks come from the best lift ever, so LP ("League Points", 0–100 inside each
division) only moves when a set beats that best. `session_ranks` compares the
best before the workout with the best including it; the difference is the LP
gained. Nothing is stored: unticking or deleting a set undoes its LP.

The two pure functions at the top have a 1:1 twin in
frontend/src/local/api/ranks.js, checked by the same cases
(tests/fixtures/session_rank_cases.json).
"""
from typing import Optional

from sqlalchemy import or_
from sqlalchemy.orm import Session as DBSession

from app.models import Exercise, Session, SessionExercise, Set, WeightLog
from app.services.health.store import DERIVED_SOURCES
from app.services.training import ranks as R
from app.services.training.exercise_library import counts_for_rank
from app.services.user_settings import get_or_create_settings


# ---------------------------------------------------------------------------
# Pure rules (twin: noRankReason / sessionRankEntry)
# ---------------------------------------------------------------------------

def no_rank_reason(
    *, name: str, group: Optional[str], equipment: Optional[str],
    media_slug: Optional[str], bodyweight: Optional[float], best_1rm: Optional[float],
) -> Optional[str]:
    """Why an exercise has no rank, as a code the app translates; None = it has one."""
    if not group:
        return "no_muscle_group"
    if not counts_for_rank(name, equipment, media_slug):
        return "band" if equipment == "band" else "bodyweight"
    if not bodyweight:
        return "no_bodyweight"
    if not best_1rm:
        # Pull-ups and the like do rank, but only through the weight added.
        return "added_weight" if equipment == "bodyweight" else "no_sets"
    return None


def ladder_points(rank: dict) -> int:
    """Position on the whole ladder in LP: 100 per division, 300 per tier."""
    return (rank["tier_index"] * 3 + R.DIVISIONS.index(rank["division"])) * 100 + rank["lp"]


def session_rank_entry(
    *, name: str, group: Optional[str], equipment: Optional[str], media_slug: Optional[str],
    bodyweight: Optional[float], sex: str, cfg: dict,
    previous_1rm: Optional[float], session_1rm: Optional[float],
) -> dict:
    """An exercise's rank now, and what this workout added.

    `lp_gained` is None when there was nothing to compare with (no rank, or
    ranked for the first time: `first_rank`). `percent_of_best` compares the
    workout's best set with the previous best; it is rounded down, so 100 means
    the best was really matched.
    """
    best = max((v for v in (previous_1rm, session_1rm) if v), default=None)
    reason = no_rank_reason(
        name=name, group=group, equipment=equipment, media_slug=media_slug,
        bodyweight=bodyweight, best_1rm=best,
    )
    entry = {
        "ranked": False, "reason": reason, "tier": None, "division": None, "lp": None,
        "color": R.UNRANKED_COLOR, "first_rank": False, "lp_gained": None,
        "new_best": False, "percent_of_best": None,
    }
    if previous_1rm and session_1rm:
        entry["new_best"] = session_1rm > previous_1rm
        entry["percent_of_best"] = int(session_1rm / previous_1rm * 100 + 1e-9)
    if reason:
        return entry

    bench = R.exercise_benchmark(name, group, sex, cfg, equipment)
    now = R.compute_rank(best / bodyweight / bench, R.COMMON_ANCHORS)
    entry.update(ranked=True, **{k: now[k] for k in ("tier", "division", "lp", "color")})
    if previous_1rm:
        before = R.compute_rank(previous_1rm / bodyweight / bench, R.COMMON_ANCHORS)
        entry["lp_gained"] = ladder_points(now) - ladder_points(before)
    else:
        entry["first_rank"] = True
    return entry


# ---------------------------------------------------------------------------
# Reading the user's data
# ---------------------------------------------------------------------------

def latest_bodyweight(db: DBSession, user_id: int) -> Optional[float]:
    """Latest REAL reading only — a leftover demo ('sample') or interpolated
    ('estimated') row must never set the bodyweight every rank divides by."""
    row = (
        db.query(WeightLog)
        .filter(WeightLog.user_id == user_id, WeightLog.source.notin_(DERIVED_SOURCES))
        .order_by(WeightLog.date.desc())
        .first()
    )
    return row.weight_kg if row else None


def _best_by_exercise(db: DBSession, user_id: int, *filters) -> dict[int, tuple]:
    rows = (
        db.query(SessionExercise.exercise_id, Set.weight_kg, Set.reps)
        .join(Session, Session.id == SessionExercise.session_id)
        .join(Set, Set.session_exercise_id == SessionExercise.id)
        .filter(
            Session.user_id == user_id,
            Set.is_completed == True, Set.is_warmup == False,   # noqa: E712
            Set.reps > 0, Set.weight_kg > 0,
            *filters,
        )
        .all()
    )
    best: dict[int, tuple] = {}
    for exid, w, reps in rows:
        e = R.epley_1rm(w, reps)
        # Equally good sets: the heavier one, then more reps (same on the phone)
        if exid not in best or (e, w, reps) > best[exid]:
            best[exid] = (e, w, reps)
    return best


def best_alltime_by_exercise(db: DBSession, user_id: int) -> dict[int, tuple]:
    """{exercise_id: (best_1rm, weight, reps)} over ALL completed working sets
    ever (no recency window) — the ranks are PR-based, using the same capped
    Epley as the PR system so the two never disagree."""
    return _best_by_exercise(db, user_id)


def exercise_ranks(db: DBSession, user_id: int) -> dict[str, dict]:
    """{exercise_id: {ranked, reason, tier, division, lp, color}} for the shared
    library plus the user's own exercises."""
    settings = get_or_create_settings(db, user_id)
    cfg = R.resolve_config(settings.rank_config)
    bw = latest_bodyweight(db, user_id)
    best_all = best_alltime_by_exercise(db, user_id)
    exercises = db.query(Exercise).filter(
        or_(Exercise.user_id.is_(None), Exercise.user_id == user_id)
    ).all()

    out: dict[str, dict] = {}
    for ex in exercises:
        rec = best_all.get(ex.id)
        entry = session_rank_entry(
            name=ex.name, group=ex.primary_muscle_group, equipment=ex.equipment,
            media_slug=ex.media_slug, bodyweight=bw, sex=settings.sex, cfg=cfg,
            previous_1rm=rec[0] if rec else None, session_1rm=None,
        )
        out[str(ex.id)] = {k: entry[k] for k in ("ranked", "reason", "tier", "division", "lp", "color")}
    return out


def session_ranks(db: DBSession, session: Session, user_id: int) -> dict:
    """Every exercise of a workout with its rank now and the LP it gained, in
    workout order, plus the total. "Before" is every other session, like the
    PRs in stats.session_summary."""
    settings = get_or_create_settings(db, user_id)
    cfg = R.resolve_config(settings.rank_config)
    bw = latest_bodyweight(db, user_id)
    ids = {se.exercise_id for se in session.exercises}
    before = _best_by_exercise(db, user_id, SessionExercise.exercise_id.in_(ids), Session.id != session.id)
    during = _best_by_exercise(db, user_id, Session.id == session.id)

    rows, seen = [], set()
    for se in sorted(session.exercises, key=lambda x: (x.position, x.id)):
        if se.exercise_id in seen:      # the same exercise twice counts once
            continue
        seen.add(se.exercise_id)
        ex = se.exercise
        entry = session_rank_entry(
            name=ex.name, group=ex.primary_muscle_group, equipment=ex.equipment,
            media_slug=ex.media_slug, bodyweight=bw, sex=settings.sex, cfg=cfg,
            previous_1rm=before.get(ex.id, (None,))[0],
            session_1rm=during.get(ex.id, (None,))[0],
        )
        rows.append({"exercise_id": ex.id, "exercise_name": ex.name,
                     "trained": any(s.is_completed for other in session.exercises
                                    if other.exercise_id == ex.id for s in other.sets),
                     **entry})
    return {"lp_gained": sum(r["lp_gained"] or 0 for r in rows), "exercises": rows}
