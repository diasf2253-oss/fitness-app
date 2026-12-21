"""weight goal as % of bodyweight per week, protein as g per kg

Revision ID: f6a8c0e2b4d7
Revises: b8d0f2a4c6e9
Create Date: 2026-12-20

Why: a fixed kg/week goal and a fixed protein number don't follow the person
as their weight changes. The choice is now stored as ratios and turned into
kg and grams from the trend weight (services/diet/goal_targets.py):

  goal_pct_per_week — −1.0…+1.0 in 0.25 steps (−1.0 needs 3+ years training)
  protein_g_per_kg  — 1.8…2.2 in 0.1 steps

Additive: goal_kg_per_week and protein_target_g stay (older app versions
still read them; the app keeps them mirrored). Columns on an existing table
(RLS already on), so no RLS step is needed.

Backfill, per settings row, against the user's trend weight (the average of
the most recent ISO week with real weigh-ins — never 'sample'/'estimated'):
  goal_pct_per_week = goal_kg_per_week ÷ trend × 100, nearest 0.25, clamped
      into −1.0…+1.0, and to −0.75 for anyone not at 3+ years. No weight:
      a maintain stays 0, a cut becomes −0.5, a bulk +0.25.
  protein_g_per_kg  = protein_target_g ÷ trend, nearest 0.1, clamped 1.8…2.2.
      No weight: 2.0.
It prints how many rows were clamped. The maths is frozen here on purpose (a
migration must not change when app code does); tests check it still agrees
with goal_targets.py.
"""
import math
from datetime import date, timedelta

import sqlalchemy as sa
from alembic import op

revision = "f6a8c0e2b4d7"
down_revision = "b8d0f2a4c6e9"
branch_labels = None
depends_on = None

DERIVED_SOURCES = ("estimated", "sample")
_EPS = 1e-9


def pct_from_kg(kg, trend_kg, veteran):
    """(goal %, clamped?) — frozen copy of goal_targets.pct_from_kg."""
    if kg == 0:
        return 0.0, False
    if not trend_kg:
        return (-0.5 if kg < 0 else 0.25), False
    stepped = math.floor(kg / trend_kg * 100 / 0.25 + 0.5 + _EPS) * 0.25
    pct = max(-1.0 if veteran else -0.75, min(1.0, stepped)) + 0.0
    return pct, pct != stepped


def ratio_from_grams(grams, trend_kg):
    """(g/kg, clamped?) — frozen copy of goal_targets.ratio_from_grams."""
    if grams is None or not trend_kg:
        return 2.0, False
    stepped = math.floor(grams / trend_kg / 0.1 + 0.5 + _EPS) / 10
    ratio = round(max(1.8, min(2.2, stepped)), 1)
    return ratio, abs(ratio - stepped) > 1e-9


def _as_date(v):
    return date.fromisoformat(v[:10]) if isinstance(v, str) else v


def trend_weight(conn, user_id):
    """Average of the most recent ISO week with real weigh-ins, or None."""
    rows = conn.execute(
        sa.text(
            "SELECT date, weight_kg FROM weight_log WHERE user_id = :u "
            "AND source NOT IN ('estimated', 'sample') ORDER BY date DESC"
        ),
        {"u": user_id},
    ).fetchall()
    if not rows:
        return None
    latest = _as_date(rows[0][0])
    monday = latest - timedelta(days=latest.weekday())
    week = [float(kg) for d, kg in rows if _as_date(d) >= monday]
    return round(sum(week) / len(week), 2)


def backfill(conn) -> dict:
    """Fill both ratios for every settings row; returns the counts."""
    stats = {"rows": 0, "no_weight": 0, "goal_clamped": 0, "protein_clamped": 0}
    rows = conn.execute(sa.text(
        "SELECT id, user_id, goal_kg_per_week, protein_target_g, training_experience FROM settings"
    )).fetchall()
    for sid, uid, kg, grams, experience in rows:
        trend = trend_weight(conn, uid)
        pct, goal_clamped = pct_from_kg(kg or 0.0, trend, experience == "3plus")
        ratio, protein_clamped = ratio_from_grams(grams, trend)
        conn.execute(
            sa.text("UPDATE settings SET goal_pct_per_week = :p, protein_g_per_kg = :r WHERE id = :id"),
            {"p": pct, "r": ratio, "id": sid},
        )
        stats["rows"] += 1
        stats["no_weight"] += trend is None
        stats["goal_clamped"] += goal_clamped
        stats["protein_clamped"] += protein_clamped
    return stats


def upgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.add_column(sa.Column("goal_pct_per_week", sa.Float(), nullable=False, server_default="-0.5"))
        batch.add_column(sa.Column("protein_g_per_kg", sa.Float(), nullable=False, server_default="2.0"))
    stats = backfill(op.get_bind())
    print(
        f"[f6a8c0e2b4d7] settings rows: {stats['rows']} · no weigh-in: {stats['no_weight']} · "
        f"goal clamped: {stats['goal_clamped']} · protein clamped: {stats['protein_clamped']}"
    )


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.drop_column("protein_g_per_kg")
        batch.drop_column("goal_pct_per_week")
