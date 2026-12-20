"""
seed_sample fills ONE existing account with labelled fictional data; real
rows always win, and purge_sample removes exactly the labelled rows.
"""
import random
import sys
from datetime import date, datetime, timedelta

import pytest

from app.cli import purge_sample, seed_demo
from app.cli.seed_sample import SAMPLE_NOTE_PREFIX, seed_sample
from app.models import (
    Activity, NutritionDay, Session, SessionExercise, Set, SleepLog, StepsLog, User, WeightLog,
)
from tests.conftest import TestingSession, _make_user

TODAY = date(2026, 12, 20)


@pytest.fixture
def db():
    s = TestingSession()
    seed_demo._ensure_library(s)   # the shared exercise library (user_id NULL)
    s.commit()
    yield s
    s.close()


def _seed(db, uid, days=60):
    user = db.get(User, uid)
    counts = seed_sample(db, user, days, TODAY, random.Random(11))
    db.commit()
    return counts


def test_fills_every_area_with_labelled_rows(db):
    uid = _make_user("dias@example.com")
    counts = _seed(db, uid)

    assert counts["workouts"] >= 20 and counts["sets"] > 100
    for model in (WeightLog, StepsLog, SleepLog, NutritionDay):
        rows = db.query(model).filter_by(user_id=uid).all()
        assert len(rows) == 60
        assert {r.source for r in rows} == {"sample"}
    sessions = db.query(Session).filter_by(user_id=uid).all()
    assert sessions and all(s.notes.startswith(SAMPLE_NOTE_PREFIX) for s in sessions)
    assert all(a.source == "sample" for a in db.query(Activity).filter_by(user_id=uid))


def test_real_data_always_wins(db):
    uid = _make_user("dias@example.com")
    real_day = TODAY - timedelta(days=3)
    db.add(WeightLog(user_id=uid, date=real_day, weight_kg=71.3, source="manual"))
    monday = TODAY - timedelta(days=TODAY.weekday())     # a planned Upper A day
    db.add(Session(user_id=uid, name="My real workout", started_at=datetime.combine(monday, datetime.min.time())))
    db.commit()

    counts = _seed(db, uid)

    kept = db.query(WeightLog).filter_by(user_id=uid, date=real_day).one()
    assert (kept.weight_kg, kept.source) == (71.3, "manual")
    day_sessions = [s for s in db.query(Session).filter_by(user_id=uid) if s.started_at.date() == monday]
    assert [s.name for s in day_sessions] == ["My real workout"]
    assert counts["skipped_real_workout_days"] <= 1
    # The fake weight trend is anchored near the real weigh-in, not 82 kg.
    latest_fake = db.query(WeightLog).filter_by(user_id=uid, date=TODAY).one()
    assert abs(latest_fake.weight_kg - 71.3) < 4


def test_purge_removes_exactly_the_sample_rows(db, monkeypatch):
    uid = _make_user("dias@example.com")
    other = _make_user("friend@example.com")
    db.add(WeightLog(user_id=uid, date=TODAY - timedelta(days=200), weight_kg=80, source="manual"))
    db.add(Session(user_id=uid, name="Real", started_at=datetime(2026, 1, 5, 18)))
    db.commit()
    _seed(db, uid)
    _seed(db, other)

    monkeypatch.setattr(purge_sample, "SessionLocal", TestingSession)
    monkeypatch.setattr(sys, "argv", ["purge_sample", "--yes", "--user", str(uid)])
    purge_sample.main()

    db.expire_all()
    assert [w.source for w in db.query(WeightLog).filter_by(user_id=uid)] == ["manual"]
    assert [s.name for s in db.query(Session).filter_by(user_id=uid)] == ["Real"]
    assert db.query(StepsLog).filter_by(user_id=uid).count() == 0
    # Orphans are gone too, and the other account is untouched.
    sess_ids = {s.id for s in db.query(Session)}
    assert all(se.session_id in sess_ids for se in db.query(SessionExercise))
    se_ids = {se.id for se in db.query(SessionExercise)}
    assert all(st.session_exercise_id in se_ids for st in db.query(Set))
    assert db.query(Session).filter_by(user_id=other).count() > 0


def test_rerun_does_not_duplicate_health_rows(db):
    uid = _make_user("dias@example.com")
    _seed(db, uid)
    _seed(db, uid)
    assert db.query(WeightLog).filter_by(user_id=uid).count() == 60


def test_dry_run_writes_nothing(db):
    uid = _make_user("dias@example.com")
    user = db.get(User, uid)
    seed_sample(db, user, 60, TODAY, random.Random(11))
    db.rollback()   # what main() does without --yes
    for model in (WeightLog, NutritionDay, Session, Activity):
        assert db.query(model).filter_by(user_id=uid).count() == 0, model.__tablename__
