"""Weight goal as % of bodyweight per week, protein as g per kg — the pure maths.

The user picks a *ratio*: a weekly goal in % of bodyweight
(``goal_pct_per_week``) and a protein ratio (``protein_g_per_kg``). The
engines downstream (calorie_adapt, starting_target, the meal generator) keep
working in kg and grams; they get numbers derived here from the **trend
weight** — the latest ISO-week average of real weigh-ins
(weight_trend.weekly_averages), so one noisy weigh-in barely moves anything.

    kg/week  = goal_pct_per_week / 100 × trend weight    (no weight ⇒ 0)
    protein  = round(protein_g_per_kg × trend weight)    (no weight ⇒ the stored grams)

Mirrored 1:1 in frontend/src/local/goalTargets.js; the shared cases live in
backend/tests/fixtures/goal_targets_cases.json and run in both suites.
"""
from __future__ import annotations

import math
from datetime import date
from typing import Optional

from app.services.diet.weight_trend import weekly_averages

# ---- weekly goal, % of bodyweight ----
PCT_STEP = 0.25
MIN_PCT = -1.0
MAX_PCT = 1.0
# Faster than this (i.e. −1.0 %) needs training_experience == "3plus".
SAFE_MIN_PCT = -0.75
DEFAULT_PCT = -0.5
# The slider's stops and their names (message keys diet.goalLevels.<key>).
GOAL_LEVELS = {
    -1.0: "aggressiveCut", -0.75: "moderateCut", -0.5: "easyCut", -0.25: "gentleCut",
    0.0: "maintain", 0.25: "leanBulk", 0.5: "bulk", 0.75: "fastBulk", 1.0: "fastBulk",
}

# ---- protein, g per kg of bodyweight ----
PROTEIN_STEP = 0.1
MIN_PROTEIN = 1.8
MAX_PROTEIN = 2.2
DEFAULT_PROTEIN = 2.0

# Guards x.5 cases against binary float noise (2.05 * 10 = 20.499999…), so
# Python and JS land on the same step.
_EPS = 1e-9


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _round_half_away(x: float, places: int) -> float:
    """Half away from zero (JS twin does the same), not banker's rounding."""
    f = 10 ** places
    return math.copysign(math.floor(abs(x) * f + 0.5 + _EPS) / f, x) + 0.0


def snap_pct(x: float) -> float:
    """Nearest 0.25 step, inside −1.0…+1.0."""
    stepped = math.floor(x / PCT_STEP + 0.5 + _EPS) * PCT_STEP
    return _clamp(stepped, MIN_PCT, MAX_PCT) + 0.0


def snap_protein(x: float) -> float:
    """Nearest 0.1 g/kg, inside 1.8…2.2."""
    stepped = math.floor(x / PROTEIN_STEP + 0.5 + _EPS) / 10
    return round(_clamp(stepped, MIN_PROTEIN, MAX_PROTEIN), 1)


def is_pct_step(x: float) -> bool:
    return abs(x / PCT_STEP - round(x / PCT_STEP)) < 1e-6


def is_protein_step(x: float) -> bool:
    return abs(x / PROTEIN_STEP - round(x / PROTEIN_STEP)) < 1e-6


def trend_weight(weight_by_date: dict[date, float], today: date | None = None) -> Optional[float]:
    """The latest ISO-week average of the given weigh-ins (pass real readings
    only), or None with none."""
    weeks = weekly_averages(weight_by_date, today)
    return weeks[-1].avg_kg if weeks else None


def goal_kg_per_week(goal_pct: float, trend_kg: Optional[float]) -> float:
    """The signed kg/week the calorie engine works with; 0 with no weight yet."""
    if not trend_kg:
        return 0.0
    return _round_half_away(goal_pct / 100 * trend_kg, 2)


def protein_grams(g_per_kg: float, trend_kg: Optional[float], fallback_g: int) -> int:
    """Today's protein target in grams; the stored grams with no weight yet."""
    if not trend_kg:
        return int(fallback_g)
    return int(math.floor(g_per_kg * trend_kg + 0.5))


def pct_from_kg(kg: float, trend_kg: Optional[float], veteran: bool) -> tuple[float, bool]:
    """(goal %, clamped?) for a goal given in kg/week — the migration and old
    clients. Rounds to the nearest 0.25 step; ``clamped`` is True only when the
    value had to be pulled into range or under the veteran rule, not for
    ordinary step rounding. With no weight: 0 stays maintain, a cut becomes
    −0.5 %, a bulk +0.25 % (the sign of the goal is never flipped)."""
    if kg == 0:
        return 0.0, False
    if not trend_kg:
        return (DEFAULT_PCT if kg < 0 else 0.25), False
    raw = kg / trend_kg * 100
    stepped = math.floor(raw / PCT_STEP + 0.5 + _EPS) * PCT_STEP
    lo = MIN_PCT if veteran else SAFE_MIN_PCT
    pct = _clamp(stepped, lo, MAX_PCT) + 0.0
    return pct, pct != stepped


def ratio_from_grams(grams: Optional[float], trend_kg: Optional[float]) -> tuple[float, bool]:
    """(g/kg, clamped?) for a protein target given in grams. No weight ⇒ 2.0."""
    if grams is None or not trend_kg:
        return DEFAULT_PROTEIN, False
    raw = grams / trend_kg
    stepped = math.floor(raw / PROTEIN_STEP + 0.5 + _EPS) / 10
    ratio = round(_clamp(stepped, MIN_PROTEIN, MAX_PROTEIN), 1)
    return ratio, abs(ratio - stepped) > 1e-9
