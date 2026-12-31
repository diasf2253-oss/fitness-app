"""Numbers that must not claim more than we know: estimated weigh-ins, a day
that isn't over, foods without macros, and which day a workout belongs to.
Twin: frontend/src/local/api/honestNumbers.test.js (same cases)."""
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models import Exercise, NutritionDay, Session, SessionExercise, Set, WeightLog
from app.services.diet.calorie_adapt import estimate_maintenance
from app.services.diet.diary import day_total
from tests.conftest import TestingSession

CASES = json.loads((Path(__file__).parent / "fixtures" / "honest_numbers_cases.json").read_text())
TODAY = date(2026, 12, 30)


@pytest.mark.parametrize("case", CASES["maintenance"], ids=lambda c: c["name"])
def test_maintenance(case):
    by_day = lambda rows: {TODAY - timedelta(days=ago): v for ago, v in rows}   # noqa: E731
    assert estimate_maintenance(by_day(case["kg"]), by_day(case["kcal"]), TODAY) == case["expect"]


@pytest.mark.parametrize("case", CASES["day_total"], ids=lambda c: c["name"])
def test_day_total(case):
    got = day_total(TODAY, [], [SimpleNamespace(**e) for e in case["entries"]], {})
    assert got.model_dump(exclude={"date", "source"}) == case["expect"]


def _add(uid, *rows):
    with TestingSession() as db:
        for r in rows:
            r.user_id = uid
            db.add(r)
        db.commit()


def test_estimated_weigh_ins_never_move_the_target(auth_client):
    uid, today = auth_client.test_user_id, date.today()
    week = today - timedelta(days=today.weekday())
    last, before = week - timedelta(7), week - timedelta(14)
    _add(uid, *[WeightLog(date=before + timedelta(i), weight_kg=80, source="manual") for i in (0, 2, 4)],
         WeightLog(date=last + timedelta(6), weight_kg=80, source="manual"),
         *[WeightLog(date=last + timedelta(i), weight_kg=80, source="estimated") for i in (1, 3)])
    e = auth_client.get("/api/diet").json()["energy"]
    assert (e["calorie_target"], e["entries_last_week"], e["last_adapted"]) == (2300, 1, None)
    # nor make up a trend elsewhere
    _add(uid, WeightLog(date=today, weight_kg=60, source="estimated"))
    assert auth_client.get("/api/insights/weekly").json()["current"]["weight_change_kg"] is None


def test_today_and_unknown_protein_stay_out_of_the_averages(auth_client):
    today = date.today()
    _add(auth_client.test_user_id,
         NutritionDay(date=today, calories=300, protein_g=5, carbs_g=1, fat_g=1, source="manual"),
         NutritionDay(date=today - timedelta(1), calories=2300, protein_g=None, source="manual"),
         NutritionDay(date=today - timedelta(2), calories=2300, protein_g=200, carbs_g=1, fat_g=1, source="manual"))
    week = auth_client.get("/api/insights/weekly").json()["current"]
    assert (week["calories_avg"], week["protein_avg_g"]) == (2300, 200)
    d = auth_client.get("/api/report").json()["diet"]
    assert (d["logged_days"], d["calorie_pct"], d["protein_days"], d["protein_pct"]) == (2, 100, 1, 100)
    assert auth_client.get("/api/diet").json()["energy"]["avg_intake_7d"] == 2300


def test_a_quick_calories_entry_leaves_the_macros_unknown(auth_client):
    day = date.today().isoformat()
    r = auth_client.post("/api/diet/diary", json={"date": day, "meal": "snack", "name": "Quick", "grams": 100,
                                                  "source": "quick", "nutrients": {"kcal": 500}})
    assert r.status_code == 201
    n = auth_client.get("/api/dashboard").json()["nutrition_today"]
    assert (n["calories"], n["protein_g"], n["carbs_g"], n["fat_g"]) == (500, None, None, None)
    # and emptying the day again works without them
    assert auth_client.delete(f"/api/diet/diary/{r.json()['id']}").status_code == 204


def _workout(uid, started_at):
    with TestingSession() as db:
        ex = db.query(Exercise).first() or Exercise(name="Bench", primary_muscle_group="Chest")
        s = Session(user_id=uid, name="W", started_at=started_at)
        s.exercises.append(SessionExercise(user_id=uid, exercise=ex, position=0, sets=[
            Set(user_id=uid, set_number=1, weight_kg=80, reps=5, is_completed=True)]))
        db.add(s)
        db.commit()


@pytest.mark.parametrize("case", CASES["local_day"], ids=lambda c: f"{c['zone']} {c['moment'][:16]}")
def test_a_workout_counts_on_the_persons_own_day(auth_client, case):
    _workout(auth_client.test_user_id, datetime.fromisoformat(case["moment"]))
    zone = {"X-Timezone": case["zone"]}
    assert len(auth_client.get(f"/api/day/{case['day']}", headers=zone).json()["sessions"]) == 1
    y, m = case["day"].split("-")[:2]
    days = auth_client.get(f"/api/calendar/{y}/{int(m)}", headers=zone).json()["days"]
    assert [d["date"] for d in days if d["sessions"]] == [case["day"]]
    assert auth_client.get("/api/streak", headers=zone).json()["last_workout_date"] == case["day"]


@pytest.mark.parametrize("zone", ["", "Nowhere/Land", "../../etc/passwd", "x" * 500, "Europe"])
def test_a_strange_time_zone_is_ignored(auth_client, zone):
    _workout(auth_client.test_user_id, datetime(2026, 12, 10, 0, 30))
    r = auth_client.get("/api/day/2026-12-10", headers={"X-Timezone": zone})
    assert r.status_code == 200 and len(r.json()["sessions"]) == 1
