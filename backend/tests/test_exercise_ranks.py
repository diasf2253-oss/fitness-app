"""LP per workout, why an exercise has no rank, and reordering a workout."""
import json
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

from app.models import Exercise, Session, SessionExercise, Set, WeightLog
from app.services.training.exercise_ranks import session_rank_entry
from app.services.training.ranks import resolve_config
from tests.conftest import TestingSession

CASES = json.loads((Path(__file__).parent / "fixtures/session_rank_cases.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["title"] for c in CASES])
def test_shared_cases(case):
    args = {"media_slug": None, "bodyweight": 80, **case["in"]}
    entry = session_rank_entry(sex="male", cfg=resolve_config(None), **args)
    assert {k: entry[k] for k in case["out"]} == case["out"]


def _workout(db, uid, exercises, days_ago=0):
    """One session; `exercises` = [(exercise, [(weight, reps, completed, warmup)])]."""
    s = Session(user_id=uid, name="W", started_at=datetime.utcnow() - timedelta(days=days_ago))
    db.add(s); db.flush()
    for pos, (ex, sets) in enumerate(exercises):
        se = SessionExercise(user_id=uid, session_id=s.id, exercise_id=ex.id, position=pos)
        db.add(se); db.flush()
        for n, (w, r, done, warm) in enumerate(sets, 1):
            db.add(Set(user_id=uid, session_exercise_id=se.id, set_number=n, weight_kg=w, reps=r,
                       is_completed=done, is_warmup=warm))
    db.commit()
    return s.id


@pytest.fixture
def gym(auth_client):
    """Bench at 100 kg last week; today's workout has bench and squat."""
    uid = auth_client.test_user_id
    db = TestingSession()
    bench = Exercise(user_id=uid, name="Barbell Bench Press", equipment="barbell", primary_muscle_group="Chest")
    squat = Exercise(user_id=uid, name="Barbell Squat", equipment="barbell", primary_muscle_group="Quads")
    db.add_all([bench, squat, WeightLog(user_id=uid, date=date.today(), weight_kg=80, source="manual")])
    db.flush()
    _workout(db, uid, [(bench, [(100, 1, True, False)])], days_ago=7)
    sid = _workout(db, uid, [(bench, [(120, 1, True, True), (106, 1, False, False)]), (squat, [(140, 1, False, False)])])
    db.close()
    return auth_client, sid


def _tick(client, sid, ex_index, set_index, done=True):
    se = client.get(f"/api/sessions/{sid}").json()["exercises"][ex_index]
    r = client.patch(f"/api/sessions/{sid}/exercises/{se['id']}/sets/{se['sets'][set_index]['id']}",
                     json={"is_completed": done})
    assert r.status_code == 200


def test_ticking_a_set_updates_lp_and_unticking_undoes_it(gym):
    client, sid = gym
    url = f"/api/ranks/session/{sid}"
    before = client.get(url).json()
    assert before["lp_gained"] == 0                      # the warm-up never counts
    assert before["exercises"][1]["reason"] == "no_sets"
    assert [e["trained"] for e in before["exercises"]] == [True, False]

    _tick(client, sid, 0, 1)
    _tick(client, sid, 1, 0)
    after = client.get(url).json()
    bench, squat = after["exercises"]
    assert bench["lp_gained"] == 126 and bench["tier"] == "Platinum"
    assert squat["first_rank"] and squat["lp_gained"] is None
    assert after["lp_gained"] == 126                     # the first rank adds nothing
    # The exercise cards elsewhere say the same
    ranks = client.get("/api/ranks/exercises").json()[str(bench["exercise_id"])]
    assert (ranks["tier"], ranks["division"], ranks["lp"]) == (bench["tier"], bench["division"], bench["lp"])

    _tick(client, sid, 0, 1, done=False)
    _tick(client, sid, 1, 0, done=False)
    assert client.get(url).json() == before


def test_the_same_exercise_twice_counts_once(gym):
    client, sid = gym
    bench_id = client.get(f"/api/sessions/{sid}").json()["exercises"][0]["exercise_id"]
    client.post(f"/api/sessions/{sid}/exercises", json={
        "exercise_id": bench_id, "position": 2,
        "sets": [{"set_number": 1, "weight_kg": 106, "reps": 1, "is_completed": True}]})
    body = client.get(f"/api/ranks/session/{sid}").json()
    assert len(body["exercises"]) == 2 and body["lp_gained"] == 126


def _ids(client, sid):
    return [e["id"] for e in client.get(f"/api/sessions/{sid}").json()["exercises"]]


def test_reorder_is_saved(gym):
    client, sid = gym
    first, second = _ids(client, sid)
    r = client.put(f"/api/sessions/{sid}/exercises/order", json={"order": [second, first]})
    assert r.status_code == 204
    assert _ids(client, sid) == [second, first]


def test_reorder_refuses_an_incomplete_or_foreign_list(gym):
    client, sid = gym
    first, second = _ids(client, sid)
    for bad in ([first], [first, first], [first, second, 999], [first, 999], [first, second, second]):
        assert client.put(f"/api/sessions/{sid}/exercises/order", json={"order": bad}).status_code == 422
    assert _ids(client, sid) == [first, second]


def test_another_persons_workout_is_off_limits(gym):
    client, sid = gym
    from app.models import User
    db = TestingSession()
    other = User(email="other@example.com", name="Other", status="active")
    db.add(other); db.flush()
    theirs = _workout(db, other.id, [])
    db.close()
    assert client.get(f"/api/ranks/session/{theirs}").status_code == 404
    assert client.put(f"/api/sessions/{theirs}/exercises/order", json={"order": []}).status_code == 404
