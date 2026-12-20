"""Coded API errors (app/core/errors.py): the English `detail` stays, and a
`code` + `params` ride along so the app can show the message in the user's
language. Twin: frontend/src/local/api/util.js (LocalApiError)."""


def test_not_found_carries_code_and_what(auth_client):
    r = auth_client.get("/api/routines/999999")
    assert r.status_code == 404
    body = r.json()
    assert body["detail"] == "Routine not found"
    assert body["code"] == "not_found"
    assert body["params"] == {"what": "routine"}


def test_two_word_thing_keeps_its_key(auth_client):
    r = auth_client.get("/api/sessions/999999")
    assert r.json()["params"] == {"what": "session"}


def test_settings_rule_has_code(auth_client):
    auth_client.put("/api/settings", json={"training_experience": "1to3"})
    r = auth_client.put("/api/settings", json={"goal_pct_per_week": -1.0})
    assert r.status_code == 422
    assert r.json()["code"] == "goal_needs_veteran"
    assert "3+ years" in r.json()["detail"]

    r = auth_client.put("/api/settings", json={"training_days_per_week": 7})
    assert r.json()["code"] == "days_needs_veteran"


def test_validation_error_keeps_detail_list_and_adds_invalid(auth_client):
    r = auth_client.put("/api/settings", json={"training_days_per_week": 9})
    assert r.status_code == 422
    body = r.json()
    assert isinstance(body["detail"], list)          # FastAPI's usual shape
    assert body["code"] == "invalid"
    assert body["params"] == {"fields": ["training_days_per_week"]}


def test_calorie_minimum_has_its_own_code(auth_client):
    for field in ("calorie_target", "calorie_floor"):
        r = auth_client.put("/api/settings", json={field: 1500})
        assert r.status_code == 422
        assert r.json()["code"] == "calorie_min"
        assert r.json()["params"] == {"min": 1600}


def test_split_needs_name(auth_client):
    r = auth_client.post("/api/splits", json={"name": "  "})
    assert r.status_code == 422
    assert r.json()["code"] == "name_required"



def test_duplicate_exercise_name(auth_client):
    body = {"name": "Zercher Squat", "primary_muscle": "quads", "equipment": "barbell", "is_custom": True}
    assert auth_client.post("/api/exercises", json=body).status_code in (200, 201)
    r = auth_client.post("/api/exercises", json=body)
    assert r.status_code == 409
    assert r.json()["code"] == "exercise_exists"
