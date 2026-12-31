"""
Dashboard endpoint — everything the home screen needs in ONE call,
so the phone PWA pays a single round-trip on cold start.

GET /api/dashboard
  - weight: last 90 days + 7-day moving average
  - steps: last 90 days (the card's 30/60/90D chip slices it)
  - sleep: hours per night, last 90 days
  - nutrition_today: today's intake (zeros + logged=False when empty)
  - targets: from the settings row
  - training: rolling-7-day volume, session count, and recent PRs

Training numbers reuse the Phase 1 stats logic (stats.session_summary)
rather than reimplementing volume/PR math here.
"""
from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session as DBSession

from app.core.localtime import day_start, local_day, local_today
from app.core.auth import require_auth
from app.core.db import get_db
from app.models import NutritionDay, SleepLog, StepsLog, User, WeightLog
from app.models import Session as WorkoutSession
from app.schemas import (
    DashboardOut,
    DashboardTargets,
    DashboardTraining,
    DashboardWeight,
    MovingAvgPoint,
    NutritionToday,
    RecentPR,
    SleepPoint,
    StepsPoint,
    WeightPoint,
)
from app.services.health.store import (
    DERIVED_SOURCES,
    real_weight_points,
    resolved_weight_for,
)
from app.services.training.stats import session_summary
from app.services.training.streak import streak_snapshot
from app.services.user_settings import get_or_create_settings, effective_targets, trend_weight_for

router = APIRouter(tags=["dashboard"])

# Cap the PR list so one big session doesn't flood the widget
MAX_RECENT_PRS = 5


# Steps/sleep history sent to the dashboard (the cards slice 30/60/90 days client-side).
STEPS_SLEEP_DAYS = 90

def moving_average_7d(series: list[tuple[date, float]]) -> list[tuple[date, float]]:
    """
    Trailing 7-day moving average over a (date, value) series.

    For each point, averages every reading within the previous 7 calendar
    days including the point itself (window = (d-6, ..., d]). Handles gaps:
    days without readings simply contribute nothing to the window.
    Input must be date-ascending; output has one point per input point.
    """
    out: list[tuple[date, float]] = []
    for i, (d, _val) in enumerate(series):
        window_start = d - timedelta(days=6)
        window_vals = [v for (dd, v) in series[: i + 1] if dd >= window_start]
        out.append((d, round(sum(window_vals) / len(window_vals), 2)))
    return out


@router.get("/api/dashboard", response_model=DashboardOut)
def get_dashboard(
    db: DBSession = Depends(get_db),
    current_user: User = Depends(require_auth),
):
    today = local_today()
    user_id = current_user.id

    # ---- Weight: 90-day series. Real weigh-ins show as-is; untracked days
    #      and days carrying only demo/estimate data are shown as interpolated
    #      estimates of the surrounding real readings (flagged). Moving average
    #      runs over the real readings only. ----
    weight_rows = (
        db.query(WeightLog)
        .filter(WeightLog.user_id == user_id, WeightLog.date >= today - timedelta(days=90))
        .order_by(WeightLog.date)
        .all()
    )
    by_date = {r.date: r for r in weight_rows}
    real_series = [(r.date, r.weight_kg) for r in weight_rows if r.source not in DERIVED_SOURCES]

    series_points: list[WeightPoint] = []
    if weight_rows:
        # Interpolate from the full history so a reading just outside the
        # window still anchors estimates near the window's leading edge.
        basis = real_weight_points(db, user_id)
        start = weight_rows[0].date
        for i in range((today - start).days + 1):
            d = start + timedelta(days=i)
            wkg, estimated, _ = resolved_weight_for(d, by_date.get(d), basis)
            if wkg is not None:
                series_points.append(WeightPoint(date=d, weight_kg=wkg, estimated=estimated))

    weight = DashboardWeight(
        series=series_points,
        moving_avg_7d=[
            MovingAvgPoint(date=d, avg_kg=v)
            for d, v in moving_average_7d(real_series)
        ],
    )

    # ---- Steps: last 14 days ----
    steps_rows = (
        db.query(StepsLog)
        .filter(StepsLog.user_id == user_id, StepsLog.date >= today - timedelta(days=STEPS_SLEEP_DAYS - 1))
        .order_by(StepsLog.date)
        .all()
    )
    steps = [StepsPoint(date=r.date, steps=r.steps) for r in steps_rows]

    # ---- Sleep: hours per night, last 14 days ----
    sleep_rows = (
        db.query(SleepLog)
        .filter(SleepLog.user_id == user_id, SleepLog.date >= today - timedelta(days=STEPS_SLEEP_DAYS - 1))
        .order_by(SleepLog.date)
        .all()
    )
    sleep = [
        SleepPoint(date=r.date, asleep_hours=round(r.asleep_minutes / 60, 1))
        for r in sleep_rows
    ]

    # ---- Nutrition: today's intake vs targets ----
    nut_row = db.query(NutritionDay).filter(NutritionDay.user_id == user_id, NutritionDay.date == today).first()
    nutrition_today = NutritionToday(
        date=today,
        logged=nut_row is not None,
        calories=nut_row.calories if nut_row else 0.0,
        protein_g=nut_row.protein_g if nut_row else 0.0,   # None = unknown
        carbs_g=nut_row.carbs_g if nut_row else 0.0,
        fat_g=nut_row.fat_g if nut_row else 0.0,
        micros=(nut_row.micros or {}) if nut_row else {},
    )

    s = get_or_create_settings(db, user_id)
    targets = DashboardTargets(
        calorie_target=s.calorie_target,
        protein_target_g=effective_targets(s, trend_weight_for(db, user_id))["protein_target_g"],
        fat_max_g=s.fat_max_g,
        unit_system=s.unit_system,
    )

    # ---- Training: reuse Phase 1 session summaries for the last 7 days ----
    week_start = day_start(today - timedelta(days=6))
    week_sessions = (
        db.query(WorkoutSession)
        .filter(WorkoutSession.user_id == user_id, WorkoutSession.started_at >= week_start)
        .order_by(WorkoutSession.started_at.desc())
        .all()
    )

    week_volume = 0.0
    recent_prs: list[RecentPR] = []
    for ws in week_sessions:
        summary = session_summary(db, ws, current_user.id)
        week_volume += summary.total_volume_kg
        for pr in summary.prs_hit:
            recent_prs.append(RecentPR(**pr.model_dump(), date=local_day(ws.started_at)))

    training = DashboardTraining(
        week_volume_kg=round(week_volume, 1),
        sessions_this_week=len(week_sessions),
        recent_prs=recent_prs[:MAX_RECENT_PRS],
    )

    return DashboardOut(
        weight=weight,
        steps=steps,
        sleep=sleep,
        nutrition_today=nutrition_today,
        targets=targets,
        training=training,
        streak=streak_snapshot(db, user_id),
    )
