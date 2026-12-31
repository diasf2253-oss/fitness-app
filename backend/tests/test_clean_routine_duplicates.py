from datetime import datetime, timedelta

from app.cli.clean_routine_duplicates import clean, find_duplicates
from app.models import Exercise, Routine, RoutineExercise, Tombstone
from tests.conftest import TestingSession

SAVED = datetime(2026, 12, 1, 10)


def test_only_older_copies_go_and_devices_hear_about_it(auth_client):
    uid = auth_client.test_user_id
    with TestingSession() as db:
        bench, row = Exercise(name="Bench"), Exercise(name="Row")
        push, pull = Routine(user_id=uid, name="Push"), Routine(user_id=uid, name="Pull")
        db.add_all([bench, row, push, pull])
        db.flush()

        def add(routine, exercise, uuid, at):
            db.add(RoutineExercise(user_id=uid, routine_id=routine.id, exercise_id=exercise.id, position=0,
                                   uuid=uuid, updated_at=at, synced_at=SAVED))
        add(push, bench, "older", SAVED)
        add(push, bench, "old", SAVED + timedelta(days=1))
        add(push, bench, "new", SAVED + timedelta(days=2))
        # listed twice on purpose: saved in one go
        add(pull, row, "twice-1", SAVED)
        add(pull, row, "twice-2", SAVED + timedelta(seconds=1))
        # the same exercise in another routine isn't a copy
        add(pull, bench, "other", SAVED)
        db.commit()

        assert find_duplicates(db, user_id=uid + 1) == []
        assert clean(db) == 2
        assert {r.uuid for r in db.query(RoutineExercise)} == {"new", "twice-1", "twice-2", "other"}
        assert {t.uuid for t in db.query(Tombstone)} == {"older", "old"}
        kept = db.query(RoutineExercise).filter_by(uuid="new").one()
        assert kept.updated_at == SAVED + timedelta(days=2) and kept.synced_at > SAVED
        assert clean(db) == 0
