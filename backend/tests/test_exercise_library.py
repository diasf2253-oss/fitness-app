"""The big shared exercise library (app.cli.import_exercises) and the walls
that keep it from disturbing Ranks, the generator and other people's data.

The records below are made up: RepDB's own file is never committed (its licence
forbids republishing it), so nothing here touches the network either.
"""
import re
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from app.cli import import_exercises as imp
from app.cli import seed as seed_module
from app.models import Exercise, Session, SessionExercise
from app.services.training.exercise_library import (
    CORE_EXERCISES, CORE_MEDIA, map_equipment, map_exercise, pick_muscle_group,
)
from tests.conftest import TestingSession, _make_user


def raw(slug, name, primary, *, category="strength", equipment=None, secondary=()):
    return {"id": slug, "name_en": name, "category": category, "equipment": equipment,
            "primary_muscles": primary, "secondary_muscles": list(secondary)}


EXTRAS = [
    raw("air-squat", "Air Squat", ["quadriceps"]),
    raw("aaa-press", "Aaa Press", ["anterior_deltoid", "pectoralis_major"], equipment="barbell"),
    raw("front-squat", "Front Squat", ["gluteus_maximus", "quadriceps"], equipment="barbell"),
    raw("toe-touch", "Toe Touch", ["hamstrings"], category="stretching"),
    raw("rest-pose", "Rest Pose", None, category="stretching"),
]


def library(extras=EXTRAS):
    core = [raw(slug, f"Their {name}", ["quadriceps"]) for name, slug in CORE_MEDIA.items()]
    exercises = core + list(extras)
    return imp.parse({"count": len(exercises), "exercises": exercises})


def run_import(extras=EXTRAS):
    db = TestingSession()
    report = imp.import_library(db, library(extras))
    db.commit()
    db.close()
    return report


@pytest.fixture
def seeded(monkeypatch):
    _make_user("admin@example.com", role="admin")
    monkeypatch.setattr(seed_module, "SessionLocal", TestingSession)
    seed_module.seed()


def snapshot():
    db = TestingSession()
    out = {e.name: e for e in db.query(Exercise).all()}
    db.expunge_all()
    db.close()
    return out


# ---- mapping -------------------------------------------------------------

def test_core_list_is_the_seeded_library():
    assert CORE_EXERCISES == {e["name"] for e in seed_module.EXERCISES}
    assert len(set(CORE_MEDIA.values())) == len(CORE_MEDIA)


@pytest.mark.parametrize("name,primaries,group", [
    # Upstream lists muscles alphabetically: glutes first must not win a squat
    ("Barbell Front Squat", ["gluteus_maximus", "quadriceps"], "Quads"),
    ("Dumbbell Romanian Deadlift", ["gluteus_maximus", "hamstrings"], "Hamstrings"),
    ("Glute Bridge", ["gluteus_maximus", "hamstrings"], "Glutes"),
    ("Floor Press", ["anterior_deltoid", "pectoralis_major", "triceps_brachii"], "Chest"),
    # The name says Biceps ("curl") but no biceps is trained: don't believe it
    ("Barbell Wrist Curl", ["forearm_flexors"], None),
])
def test_muscle_group(name, primaries, group):
    assert pick_muscle_group(name, primaries) == group


def test_equipment_terms():
    assert map_equipment(None) == "bodyweight"
    assert map_equipment("ez_bar") == "barbell"
    assert map_equipment("smith_machine") == "smith"
    assert map_equipment("some_new_machine") == "machine"
    assert map_equipment("sandbag") == "other"


def test_unexpected_data_stops_the_import():
    with pytest.raises(ValueError, match="unknown muscles"):
        map_exercise(raw("x", "X", ["third_arm"]))
    with pytest.raises(ValueError, match="unknown category"):
        map_exercise(raw("x", "X", [], category="napping"))
    with pytest.raises(ValueError, match="core exercises have no match"):
        imp.parse({"count": 1, "exercises": EXTRAS[:1]})
    with pytest.raises(ValueError, match="file says"):
        imp.parse({"count": 9, "exercises": EXTRAS})


# ---- import --------------------------------------------------------------

def test_import_keeps_core_rows_and_adds_the_rest(seeded):
    before = snapshot()
    report = run_import()
    after = snapshot()

    assert report["added"] == len(EXTRAS)
    assert len(after) == len(before) + len(EXTRAS)
    for name, old in before.items():
        new = after[name]
        assert (new.id, new.uuid) == (old.id, old.uuid)
        assert (new.primary_muscle, new.primary_muscle_group, new.equipment) == (
            old.primary_muscle, old.primary_muscle_group, old.equipment)
        assert new.media_slug == CORE_MEDIA[name]
        assert new.updated_at > old.updated_at      # phones will pull it
    assert after["Front Squat"].primary_muscle_group == "Quads"
    assert after["Rest Pose"].primary_muscle is None


def test_second_import_changes_nothing(seeded):
    run_import()
    before = snapshot()
    report = run_import()
    after = snapshot()
    assert report == {"added": 0, "updated": 0, "unchanged": len(before), "renamed": []}
    assert {n: e.updated_at for n, e in after.items()} == {n: e.updated_at for n, e in before.items()}


def test_custom_exercise_with_the_same_name_is_left_alone(seeded):
    uid = _make_user("friend@example.com")
    db = TestingSession()
    db.add(Exercise(user_id=uid, name="front squat", is_custom=True, notes="mine"))
    db.commit()
    db.close()

    report = run_import()
    after = snapshot()
    assert report["renamed"] == ["Front Squat (Barbell)"]
    assert after["front squat"].notes == "mine" and after["front squat"].media_slug is None
    assert after["Front Squat (Barbell)"].user_id is None
    assert run_import()["added"] == 0               # recognised by slug next time


def test_seed_does_not_tag_imported_stretches(seeded):
    run_import()
    seed_module.seed()
    after = snapshot()
    assert after["Toe Touch"].primary_muscle_group is None
    assert after["Toe Touch"].primary_muscle == "hamstrings"


# ---- the rest of the app -------------------------------------------------

def test_a_phone_syncing_during_the_import_still_gets_it(seeded, auth_client):
    db = TestingSession()
    imp.import_library(db, library())
    cursor = datetime.utcnow().isoformat()      # a phone syncs before the commit
    db.commit()
    db.close()
    pulled = auth_client.get("/api/sync/pull", params={"since": cursor}).json()
    assert "Front Squat" in {e["name"] for e in pulled["tables"]["exercise"]}


def test_imported_bodyweight_moves_do_not_drag_a_rank_down(seeded, auth_client):
    run_import()
    ids = {n: e.id for n, e in snapshot().items()}
    auth_client.post("/api/health/weight", json={"date": datetime.utcnow().date().isoformat(), "weight_kg": 80})
    session = auth_client.post("/api/sessions", json={"name": "Legs"}).json()

    def log(name, kg):
        se = auth_client.post(f"/api/sessions/{session['id']}/exercises", json={"exercise_id": ids[name], "position": 0}).json()
        r = auth_client.post(f"/api/sessions/{session['id']}/exercises/{se['id']}/sets",
                             json={"set_number": 1, "weight_kg": kg, "reps": 5, "is_completed": True})
        assert r.status_code < 300, r.text

    def quads():
        return next(b for b in auth_client.get("/api/ranks").json()["body_parts"] if b["muscle"] == "Quads")

    log("Barbell Squat", 120)
    before = quads()
    assert before["ranked"]
    log("Air Squat", 10)
    assert quads() == before
    assert auth_client.get("/api/ranks/exercises").json()[str(ids["Air Squat"])]["ranked"] is False
    log("Front Squat", 100)                     # an imported barbell lift does count
    assert quads()["n_exercises"] == 2


def test_api_returns_the_new_fields(seeded, auth_client):
    run_import()
    rows = {e["name"]: e for e in auth_client.get("/api/exercises").json()}
    assert rows["Barbell Squat"]["media_slug"] == "squat"
    assert rows["Toe Touch"]["category"] == "stretching"


def test_generator_ignores_the_imported_library(seeded, auth_client):
    body = {"priority_muscles": ["Chest"], "days_per_week": 3, "split_type": "ppl"}
    before = auth_client.post("/api/generator/preview", json=body)
    assert before.status_code == 200
    run_import()      # "Aaa Press" would sort first for its muscle
    assert auth_client.post("/api/generator/preview", json=body).json() == before.json()


def test_a_phone_cannot_rewrite_a_shared_exercise(seeded, auth_client):
    run_import()
    shared = snapshot()["Front Squat"]
    later = (datetime.utcnow() + timedelta(hours=1)).isoformat()
    r = auth_client.post("/api/sync/push", json={"tables": {
        "exercise": [
            {"uuid": "phone-fs", "name": "Front Squat", "is_custom": True,
             "notes": "my cue", "updated_at": later},
            {"uuid": shared.uuid, "name": "Hijacked", "is_custom": True, "updated_at": later},
        ],
        "session": [{"uuid": "s-1", "name": "Legs", "started_at": later, "updated_at": later}],
        "session_exercise": [{"uuid": "se-1", "session_uuid": "s-1", "exercise_uuid": "phone-fs",
                              "position": 0, "updated_at": later}],
    }})
    assert r.status_code == 200
    after = snapshot()
    assert "Hijacked" not in after
    assert after["Front Squat"].notes is None and after["Front Squat"].is_custom is False
    db = TestingSession()
    # …but the workout logged against it still arrives, linked to the shared row
    assert db.query(SessionExercise).one().exercise_id == shared.id
    assert db.query(Session).count() == 1
    db.close()


def test_core_list_matches_the_phone_twin():
    js = (Path(__file__).parents[2] / "frontend/src/local/api/coreExercises.js").read_text()
    names = re.findall(r"^  '(.+)',$", js, re.M)
    assert set(names) == CORE_EXERCISES and len(names) == len(CORE_EXERCISES)


def test_import_recognises_its_rows_after_a_migration_rollback(seeded):
    run_import()
    before = snapshot()
    db = TestingSession()
    db.query(Exercise).update({"media_slug": None, "category": None})
    db.commit()
    db.close()
    assert run_import()["added"] == 0
    after = snapshot()
    assert set(after) == set(before)
    assert after["Front Squat"].media_slug == "front-squat"
