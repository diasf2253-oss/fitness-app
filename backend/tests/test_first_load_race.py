"""Two first requests for a brand-new account both find no per-user row and
both try to create it. The loser must pick up the winner's row, not answer 500.

The shared in-memory test database has a single connection, so it can't show
two requests overlapping. These tests use a database file with a real
connection per session, and slip the rival's insert in at the exact moment
that matters: after our "is there a row?" read, before our own insert.
"""
from datetime import date

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.core.db import Base, get_or_create_user_row
from app.models import AppSettings, StepsLog, StreakState, User
from app.services.training.streak import streak_snapshot
from app.services.user_settings import get_or_create_settings


@pytest.fixture
def make_session(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'race.sqlite3'}")
    # SQLite only checks foreign keys when asked; Postgres always does.
    event.listen(engine, "connect", lambda conn, _: conn.execute("PRAGMA foreign_keys=ON"))
    Base.metadata.create_all(engine)
    yield sessionmaker(autocommit=False, autoflush=False, bind=engine)
    engine.dispose()


@pytest.fixture
def user_id(make_session):
    with make_session() as db:
        user = User(email="new@example.com", name="New", role="user", status="active")
        db.add(user)
        db.commit()
        return user.id


def rival_wins(db, make_session, row):
    """Another request commits `row` just before `db` first writes anything."""
    def insert_first(*_):
        with make_session() as rival:
            rival.add(row)
            rival.commit()
    event.listen(db, "before_flush", insert_first, once=True)


def test_streak_snapshot_survives_losing_the_race(make_session, user_id):
    with make_session() as db:
        get_or_create_settings(db, user_id)
        rival_wins(db, make_session, StreakState(user_id=user_id, longest_streak=7))
        out = streak_snapshot(db, user_id)
    assert out.current == 0
    assert out.longest == 7   # the winner's value is kept, never lowered
    with make_session() as db:
        assert db.query(StreakState).filter_by(user_id=user_id).count() == 1


def test_settings_survive_losing_the_race(make_session, user_id):
    with make_session() as db:
        rival_wins(db, make_session, AppSettings(user_id=user_id, calorie_target=2111))
        assert get_or_create_settings(db, user_id).calorie_target == 2111
    with make_session() as db:
        assert db.query(AppSettings).filter_by(user_id=user_id).count() == 1


def test_losing_the_race_keeps_other_pending_changes(make_session, user_id):
    with make_session() as db:
        db.add(StepsLog(user_id=user_id, date=date(2026, 1, 5), steps=4321, source="manual"))
        rival_wins(db, make_session, AppSettings(user_id=user_id))
        get_or_create_settings(db, user_id)
        db.commit()
    with make_session() as db:
        assert db.query(StepsLog).filter_by(user_id=user_id).one().steps == 4321


def test_other_integrity_errors_are_not_hidden(make_session):
    with make_session() as db, pytest.raises(IntegrityError):
        get_or_create_user_row(db, StreakState, user_id=999)   # no such user
