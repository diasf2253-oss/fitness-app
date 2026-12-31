"""Sync: deletions, late uploads, one bad row, same names, untouched settings.

Each test plays two devices of one person (or two people) against the server.
Rows are built as a phone sends them; `iso(m)` is m minutes from now.
"""
from datetime import datetime, timedelta

from app.models import AppSettings, Exercise, Tombstone, User
from tests.conftest import TestingSession, _make_user, sign_in

T = datetime.utcnow().replace(microsecond=0)


def iso(minutes):
    return (T + timedelta(minutes=minutes)).isoformat()


def push(c, **tables):
    r = c.post("/api/sync/push", json={"tables": tables})
    assert r.status_code == 200, r.text
    return r.json()


def pull(c, since=None):
    return c.get("/api/sync/pull", params={"since": since} if since else {}).json()


def exercise(uuid="e1", name="Zercher", m=-60, **more):
    return {"uuid": uuid, "name": name, "is_custom": True, "updated_at": iso(m), **more}


def routine(uuid="r1", m=-60):
    return {"uuid": uuid, "name": "Push", "source": "manual", "created_at": iso(-60), "updated_at": iso(m)}


def routine_exercise(uuid, m=-60, position=0):
    return {"uuid": uuid, "routine_uuid": "r1", "exercise_uuid": "e1", "position": position, "target_sets": 3,
            "target_rep_low": 8, "target_rep_high": 12, "rest_seconds": None, "updated_at": iso(m)}


def workout(m=-60):
    return {
        "session": [{"uuid": "s1", "name": "Push", "started_at": iso(-60), "updated_at": iso(m)}],
        "session_exercise": [{"uuid": "se1", "session_uuid": "s1", "exercise_uuid": "e1", "position": 0,
                              "updated_at": iso(m)}],
        "set": [{"uuid": "x1", "session_exercise_uuid": "se1", "set_number": 1, "weight_kg": 80, "reps": 5,
                 "is_warmup": False, "is_completed": True, "updated_at": iso(m)}],
    }


def tomb(table, uuid):
    return {"table_name": table, "uuid": uuid, "deleted_at": iso(0)}


def test_a_workout_deleted_on_the_phone_is_gone_everywhere_and_stays_gone(auth_client):
    push(auth_client, exercise=[exercise()], **workout())
    since = pull(auth_client)["server_time"]
    push(auth_client, tombstone=[tomb("session", "s1")])

    assert auth_client.get("/api/sessions").json() == []
    # its parts too, and another device is told about each of them
    told = {(t["table_name"], t["uuid"]) for t in pull(auth_client, since)["tables"]["tombstone"]}
    assert told == {("session", "s1"), ("session_exercise", "se1"), ("set", "x1")}

    # a phone that hadn't heard yet edits it later: the deletion wins
    r = push(auth_client, **workout(m=30))
    assert r["counts"]["session"]["skipped_deleted"] == 1
    assert r["counts"]["set"]["skipped_deleted"] == 1
    assert r["rejected"] == []
    assert "session" not in pull(auth_client)["tables"]


def test_a_deletion_made_on_the_server_reaches_the_phone(auth_client):
    push(auth_client, exercise=[exercise()], **workout())
    since = pull(auth_client)["server_time"]
    sid = auth_client.get("/api/sessions").json()[0]["id"]
    assert auth_client.delete(f"/api/sessions/{sid}").status_code == 204
    assert {t["uuid"] for t in pull(auth_client, since)["tables"]["tombstone"]} == {"s1", "se1", "x1"}


def test_new_child_of_a_deleted_parent_is_dropped_not_kept_forever(auth_client):
    push(auth_client, exercise=[exercise()], **workout())
    push(auth_client, tombstone=[tomb("session_exercise", "se1")])
    late = {**workout(m=5)["set"][0], "uuid": "x2"}
    r = push(auth_client, set=[late])
    assert r["counts"]["set"]["skipped_deleted"] == 1 and r["rejected"] == []


def test_saving_a_routine_keeps_the_rows_that_stay(auth_client):
    push(auth_client, exercise=[exercise(), exercise("e2", "Jefferson")], routine=[routine()],
         routine_exercise=[routine_exercise("re1"), {**routine_exercise("re2", position=1), "exercise_uuid": "e2"}])
    r = auth_client.get("/api/routines").json()[0]
    keep = r["exercises"][0]
    since = pull(auth_client)["server_time"]
    body = {"exercises": [{"exercise_id": keep["exercise_id"], "position": 0, "target_rep_low": 5}]}
    assert auth_client.put(f"/api/routines/{r['id']}", json=body).status_code == 200
    t = pull(auth_client, since)["tables"]
    assert [(x["uuid"], x["target_rep_low"]) for x in t["routine_exercise"]] == [("re1", 5)]
    assert [x["uuid"] for x in t["tombstone"]] == ["re2"]


def test_a_tracker_deleted_and_made_again_keeps_its_new_entries(auth_client):
    def tracker(uuid, m):
        return {"uuid": uuid, "name": "Mood", "kind": "scale", "position": 0, "is_archived": False,
                "created_at": iso(m), "updated_at": iso(m)}

    def log(uuid, parent, day, m):
        return {"uuid": uuid, "tracker_uuid": parent, "date": day, "value_num": 3, "updated_at": iso(m)}

    push(auth_client, tracker=[tracker("t1", -60)], tracker_log=[log("l1", "t1", "2026-12-01", -60)])
    push(auth_client, tombstone=[tomb("tracker_log", "l1"), tomb("tracker", "t1")],
         tracker=[tracker("t2", 0)], tracker_log=[log("l2", "t2", "2026-12-02", 0)])
    r = push(auth_client, tracker_log=[log("l3", "t2", "2026-12-03", 2)])
    assert r["counts"]["tracker_log"]["inserted"] == 1
    t = pull(auth_client)["tables"]
    assert [x["uuid"] for x in t["tracker"]] == ["t2"]
    assert {x["uuid"] for x in t["tracker_log"]} == {"l2", "l3"}


def test_a_tracker_merged_by_name_tells_the_phone_its_new_uuid(auth_client):
    row = {"name": "Mood", "kind": "scale", "position": 0, "is_archived": False, "created_at": iso(-9)}
    push(auth_client, tracker=[{**row, "uuid": "t1", "updated_at": iso(-9)}])
    # newer and older copies alike
    assert push(auth_client, tracker=[{**row, "uuid": "t2", "updated_at": iso(-5)}])["renamed"] == {"tracker": {"t2": "t1"}}
    assert push(auth_client, tracker=[{**row, "uuid": "t3", "updated_at": iso(-50)}])["renamed"] == {"tracker": {"t3": "t1"}}
    # an entry under a uuid the server doesn't know: the phone must keep it
    r = push(auth_client, tracker_log=[{"uuid": "l9", "tracker_uuid": "t9", "date": "2026-12-03", "value_num": 1,
                                        "updated_at": iso(0)}])
    assert r["rejected"] == [{"table": "tracker_log", "key": "l9", "reason": "missing_parent", "parent": "t9"}]


def test_a_change_uploaded_late_still_reaches_the_other_device(auth_client):
    since = pull(auth_client)["server_time"]
    push(auth_client, weight_log=[{"date": "2026-12-20", "weight_kg": 80, "source": "manual", "updated_at": iso(-600)}])
    assert [w["date"] for w in pull(auth_client, since)["tables"]["weight_log"]] == ["2026-12-20"]


def test_a_device_sending_an_older_copy_gets_the_newer_one_back(auth_client):
    push(auth_client, exercise=[exercise(m=0, notes="new")])
    since = pull(auth_client)["server_time"]
    push(auth_client, exercise=[exercise(m=-30, notes="old")])
    got = pull(auth_client, since)["tables"]["exercise"]
    assert [(e["uuid"], e["notes"], e["updated_at"]) for e in got] == [("e1", "new", iso(0))]


def test_two_people_can_use_the_same_exercise_name(client):
    _make_user("a@x.com")
    _make_user("b@x.com")
    sign_in(client, "a@x.com")
    push(client, exercise=[exercise("ea")])
    sign_in(client, "b@x.com")
    r = push(client, exercise=[exercise("eb")])
    assert r["counts"]["exercise"]["inserted"] == 1 and r["rejected"] == []
    assert [e["uuid"] for e in pull(client)["tables"]["exercise"]] == ["eb"]
    # and through the normal form
    assert client.post("/api/exercises", json={"name": "Zercher"}).status_code == 409   # their own
    sign_in(client, "a@x.com")
    assert client.post("/api/exercises", json={"name": "Jefferson"}).status_code == 201


def test_nobody_can_delete_another_persons_or_a_shared_row(client):
    _make_user("a@x.com")
    _make_user("b@x.com")
    with TestingSession() as db:
        db.add(Exercise(uuid="shared", name="Bench"))
        db.commit()
    sign_in(client, "a@x.com")
    push(client, exercise=[exercise("ea")], **{k: [{**v[0], **({"exercise_uuid": "ea"} if k == "session_exercise" else {})}]
                                               for k, v in workout().items()})
    sign_in(client, "b@x.com")
    push(client, tombstone=[tomb("session", "s1"), tomb("exercise", "ea"), tomb("exercise", "shared"),
                            tomb("settings", "x"), tomb("nonsense", "y"), {"table_name": "session"}])
    assert "shared" in {e["uuid"] for e in pull(client)["tables"]["exercise"]}
    sign_in(client, "a@x.com")
    t = pull(client)["tables"]
    assert [s["uuid"] for s in t["session"]] == ["s1"]
    assert {e["uuid"] for e in t["exercise"]} == {"ea", "shared"}
    assert "tombstone" not in t


def test_one_bad_row_does_not_stop_the_rest(client):
    _make_user("a@x.com")
    _make_user("b@x.com")
    sign_in(client, "a@x.com")
    push(client, routine=[routine("taken")])
    sign_in(client, "b@x.com")
    r = push(
        client,
        exercise=[exercise()],
        routine=[routine("taken"), routine("r1")],           # uuid in use by someone else
        weight_log=[{"date": "not a date", "weight_kg": 1, "source": "manual", "updated_at": iso(0)},
                    {"date": "2026-12-20", "weight_kg": 80, "source": "manual", "updated_at": iso(0)}],
    )
    assert {(x["table"], x["key"], x["reason"]) for x in r["rejected"]} == {
        ("routine", "taken", "refused"), ("weight_log", "not a date", "refused")}
    assert r["counts"]["routine"]["failed"] == 1 and r["counts"]["routine"]["inserted"] == 1
    t = pull(client)["tables"]
    assert [x["uuid"] for x in t["routine"]] == ["r1"]
    assert [x["date"] for x in t["weight_log"]] == ["2026-12-20"]


def test_apple_health_does_not_make_older_settings_win(auth_client):
    """The Shortcut runs while the phone holds a settings change it hasn't sent."""
    push(auth_client, settings=[{"height_cm": 180, "calorie_target": 2300, "meal_log": {}, "updated_at": iso(-60)}])
    before = pull(auth_client)["tables"]["settings"][0]
    with TestingSession() as db:
        token = db.get(User, auth_client.test_user_id).ingest_token
    r = auth_client.post("/api/ingest/health/shortcut", headers={"Authorization": f"Bearer {token}"},
                         json={"steps": [{"date": "2026-12-28", "value": 5000}]})
    assert r.status_code == 200, r.text
    with TestingSession() as db:
        row = db.query(AppSettings).filter(AppSettings.user_id == auth_client.test_user_id).one()
        assert row.health_last_ingest is not None
        assert row.updated_at.isoformat() == before["updated_at"]
    mine = {**before, "calorie_target": 2100, "updated_at": iso(-10)}
    assert push(auth_client, settings=[mine])["counts"]["settings"]["updated"] == 1


def test_deleting_an_exercise_in_use_hides_it_and_making_it_again_brings_it_back(auth_client):
    push(auth_client, exercise=[exercise(), exercise("e2", "Unused")], routine=[routine()],
         routine_exercise=[routine_exercise("re1")])
    ids = {e["name"]: e["id"] for e in auth_client.get("/api/exercises").json()}
    assert auth_client.delete(f"/api/exercises/{ids['Zercher']}").status_code == 204
    assert auth_client.delete(f"/api/exercises/{ids['Unused']}").status_code == 204
    assert auth_client.get("/api/exercises").json() == []
    assert auth_client.get("/api/routines").json()[0]["exercises"][0]["exercise"]["name"] == "Zercher"
    with TestingSession() as db:
        assert [t.uuid for t in db.query(Tombstone).all()] == ["e2"]
    back = auth_client.post("/api/exercises", json={"name": "Zercher"})
    assert back.status_code == 201 and back.json()["uuid"] == "e1"


def test_a_phone_deleting_an_exercise_used_elsewhere_only_hides_it(auth_client):
    push(auth_client, exercise=[exercise()], routine=[routine()], routine_exercise=[routine_exercise("re1")])
    since = pull(auth_client)["server_time"]
    push(auth_client, tombstone=[tomb("exercise", "e1")])
    got = pull(auth_client, since)["tables"]
    assert [(e["uuid"], e["is_archived"]) for e in got["exercise"]] == [("e1", True)]
    assert "tombstone" not in got


def test_the_generator_skips_a_deleted_exercise(auth_client):
    """A used exercise that was deleted is only hidden, and must stay out of new plans."""
    from app.models import Exercise
    from app.routers.generator import _exercises_by_group
    uid = auth_client.test_user_id
    with TestingSession() as db:
        db.add_all([
            Exercise(name="My press", user_id=uid, primary_muscle_group="Chest", is_custom=True),
            Exercise(name="Old press", user_id=uid, primary_muscle_group="Chest", is_custom=True, is_archived=True),
        ])
        db.commit()
        names = {e.name for e in _exercises_by_group(db, uid)["Chest"]}
        assert "My press" in names and "Old press" not in names
