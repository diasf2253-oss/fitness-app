"""
Starting calorie + protein target for a brand-new account (the intro's
"Your plan" screen). Pure function: numbers in, numbers out, no database.

This is only the *starting point*. After it, the adaptive engine
(calorie_adapt.py) nudges the target each week from the real weight trend.

Mirrored 1:1 in frontend/src/local/startingTarget.js, because production
phones run local-first and must compute the same suggestion offline. Change
one, change both — the worked-example test exists in both suites.

Formula:
  BMR (Mifflin-St Jeor) = 10·kg + 6.25·cm − 5·age + 5 (male) / − 161 (female)
  activity factor from training days: 0–1 → 1.2 · 2–3 → 1.375 · 4–5 → 1.55 · 6–7 → 1.725
  goal adjustment (kcal/day) = goal_kg_per_week × 7700 / 7
      (the intro passes kg/week = its % goal / 100 × the weight typed in)
  calories = round-to-10(BMR × factor + adjustment), never below 1,600
  protein  = round(2.0 g/kg × bodyweight kg) — the intro stores the ratio 2.0
"""
import math
from typing import Optional

# The lowest daily calorie target the app will ever save (intro, Settings,
# Diet). Also the adaptive floor given to people who finish the intro.
MIN_CALORIES = 1600
# "I'm not sure" on the training-days question means this many days.
NOT_SURE_DAYS = 4
KCAL_PER_KG = 7700
# The intro's protein ratio (stored as settings.protein_g_per_kg).
STARTING_PROTEIN_G_PER_KG = 2.0


def activity_factor(days_per_week: int) -> float:
    if days_per_week <= 1:
        return 1.2
    if days_per_week <= 3:
        return 1.375
    if days_per_week <= 5:
        return 1.55
    return 1.725


def bmr(sex: str, weight_kg: float, height_cm: float, age: int) -> float:
    base = 10 * weight_kg + 6.25 * height_cm - 5 * age
    return base + (5 if sex == "male" else -161)


def _round_to_10(x: float) -> int:
    # Half-up (not Python's banker's rounding) so JS's Math.round matches.
    return int(math.floor(x / 10 + 0.5) * 10)


def starting_target(
    sex: str,
    age: int,
    height_cm: float,
    weight_kg: float,
    days_per_week: Optional[int],
    goal_kg_per_week: float,
) -> dict:
    """{'calories': int, 'protein_g': int}. days_per_week=None means "not sure" (4)."""
    days = NOT_SURE_DAYS if days_per_week is None else days_per_week
    maintenance = bmr(sex, weight_kg, height_cm, age) * activity_factor(days)
    adjustment = goal_kg_per_week * KCAL_PER_KG / 7
    calories = max(MIN_CALORIES, _round_to_10(maintenance + adjustment))
    protein = int(math.floor(STARTING_PROTEIN_G_PER_KG * weight_kg + 0.5))
    return {"calories": calories, "protein_g": protein}
