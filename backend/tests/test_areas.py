"""enabled_areas — which of Health / Training / Diet an account has on."""
from datetime import datetime, timedelta, timezone

import pytest


def put(client, **body):
    return client.put("/api/settings", json=body)


def test_unset_means_all_areas(auth_client):
    assert auth_client.get("/api/settings").json()["enabled_areas"] is None


def test_round_trip_and_partial_saves_keep_it(auth_client):
    assert put(auth_client, enabled_areas=["training", "diet"]).json()["enabled_areas"] == ["training", "diet"]
    assert put(auth_client, tour_seen=True).json()["enabled_areas"] == ["training", "diet"]


@pytest.mark.parametrize("bad", [[], ["sleep"], ["diet", "diet"]])
def test_refuses_none_unknown_or_repeated(auth_client, bad):
    assert put(auth_client, enabled_areas=bad).status_code == 422


def _push(client, areas):
    later = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
    r = client.post("/api/sync/push", json={"tables": {"settings": [{"enabled_areas": areas, "updated_at": later}]}})
    assert r.status_code == 200, r.text
    return client.get("/api/settings").json()["enabled_areas"]


def test_syncs_between_devices(auth_client):
    assert _push(auth_client, ["diet"]) == ["diet"]


@pytest.mark.parametrize("bad", [[], ["sleep"], "diet", [["diet"]]])
def test_malformed_sync_falls_back_to_all(auth_client, bad):
    assert _push(auth_client, bad) is None
