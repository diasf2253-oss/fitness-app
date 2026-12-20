"""New-account intro: the starting-target formula, the 3+ years gates, the
1,600 kcal minimum, and the sync safety net.

The formula cases are mirrored in frontend/src/local/startingTarget.test.js —
the two suites must give identical numbers.
"""
from datetime import datetime, timedelta, timezone

import pytest

from app.services.diet.starting_target import starting_target


# ---------------------------------------------------------------------------
# Formula (pure)
# ---------------------------------------------------------------------------

class TestStartingTarget:
    def test_worked_example(self):
        # BMR 1,805 × 1.55 − 550 = 2,247.75 → 2,250; protein 2 × 80 = 160
        assert starting_target("male", 25, 180, 80, 4, -0.5) == {"calories": 2250, "protein_g": 160}

    def test_floor_small_female_aggressive_cut(self):
        # BMR 1,157.75 × 1.2 − 1,100 ≈ 289 → raised to the 1,600 minimum
        assert starting_target("female", 30, 155, 50, 0, -1.0) == {"calories": 1600, "protein_g": 100}

    def test_not_sure_days_means_four(self):
        assert starting_target("male", 25, 180, 80, None, -0.5) == starting_target("male", 25, 180, 80, 4, -0.5)

    def test_bulk_and_activity_bands(self):
        # 1,805 × 1.725 + 0.25 × 1,100 = 3,388.6 → 3,390; protein 160
        assert starting_target("male", 25, 180, 80, 6, 0.25) == {"calories": 3390, "protein_g": 160}
        # female, maintain, 2 days: 600 + 1,031.25 − 200 − 161 = 1,270.25
        #   × 1.375 = 1,746.6 → 1,750; protein 120
        assert starting_target("female", 40, 165, 60, 2, 0) == {"calories": 1750, "protein_g": 120}

    def test_protein_rounds_half_up(self):
        assert starting_target("male", 25, 180, 82.25, 4, 0)["protein_g"] == 165  # 164.5 → 165


# ---------------------------------------------------------------------------
# Settings rules (API)
# ---------------------------------------------------------------------------

def put(client, **body):
    return client.put("/api/settings", json=body)


class TestSettingsRules:
    def test_new_fields_round_trip(self, auth_client):
        r = put(auth_client, intro_reason="build_muscle", training_experience="1to3",
                training_days_per_week=4)
        assert r.status_code == 200, r.text
        s = auth_client.get("/api/settings").json()
        assert s["intro_reason"] == "build_muscle"
        assert s["training_experience"] == "1to3"
        assert s["training_days_per_week"] == 4

    def test_unknown_enum_values_rejected(self, auth_client):
        assert put(auth_client, training_experience="decade").status_code == 422
        assert put(auth_client, intro_reason="fame").status_code == 422
        assert put(auth_client, training_days_per_week=8).status_code == 422

    def test_fast_cut_needs_three_plus_years(self, auth_client):
        assert put(auth_client, goal_pct_per_week=-1.0).status_code == 422
        r = put(auth_client, training_experience="1to3", goal_pct_per_week=-1.0)
        assert r.status_code == 422 and r.json()["code"] == "goal_needs_veteran"
        # −0.75 % is the fastest cut open to everyone
        assert put(auth_client, training_experience="1to3", goal_pct_per_week=-0.75).status_code == 200
        assert put(auth_client, training_experience="3plus", goal_pct_per_week=-1.0).status_code == 200
        assert auth_client.get("/api/settings").json()["goal_pct_per_week"] == -1.0

    def test_bulk_up_to_one_percent_is_open_to_everyone(self, auth_client):
        assert put(auth_client, training_experience="new", goal_pct_per_week=1.0).status_code == 200

    def test_goal_range_and_steps(self, auth_client):
        put(auth_client, training_experience="3plus")
        assert put(auth_client, goal_pct_per_week=-1.25).status_code == 422
        assert put(auth_client, goal_pct_per_week=1.25).status_code == 422
        assert put(auth_client, goal_pct_per_week=-0.3).status_code == 422   # not a 0.25 step
        assert put(auth_client, goal_pct_per_week=-0.5).status_code == 200

    def test_rule_checks_stored_experience_on_partial_save(self, auth_client):
        put(auth_client, training_experience="3plus")
        # Only the goal is sent; the stored 3plus unlocks it.
        assert put(auth_client, goal_pct_per_week=-1.0).status_code == 200
        # Lowering experience while the fast cut is still set is refused.
        assert put(auth_client, training_experience="1to3").status_code == 422
        # Lowering both together is fine.
        assert put(auth_client, training_experience="1to3", goal_pct_per_week=-0.75).status_code == 200

    def test_seven_days_needs_three_plus_years(self, auth_client):
        assert put(auth_client, training_days_per_week=7).status_code == 422
        assert put(auth_client, training_experience="new", training_days_per_week=7).status_code == 422
        assert put(auth_client, training_experience="3plus", training_days_per_week=7).status_code == 200
        assert put(auth_client, training_days_per_week=6, training_experience="lt1").status_code == 200

    @pytest.mark.parametrize("field", ["calorie_target", "calorie_floor"])
    def test_calories_never_below_1600_on_any_save(self, auth_client, field):
        assert put(auth_client, **{field: 1599}).status_code == 422
        assert put(auth_client, **{field: 1600}).status_code == 200

    def test_intro_finish_payload(self, auth_client):
        """The one PUT the intro sends at the end."""
        r = put(auth_client, sex="female", age=30, height_cm=165, intro_reason="lose_fat",
                training_experience="3plus", training_days_per_week=7, goal_pct_per_week=-1.0,
                calorie_target=1600, protein_g_per_kg=2.0, calorie_floor=1600,
                streak_rest_gap=1, tour_seen=False, onboarded=True)
        assert r.status_code == 200, r.text
        assert r.json()["onboarded"] is True
        assert r.json()["tour_seen"] is False


# ---------------------------------------------------------------------------
# The "how the app works" tour flag
# ---------------------------------------------------------------------------

class TestTourSeen:
    def test_existing_accounts_have_no_answer(self, auth_client):
        """NULL = predates the tour; the app treats it as seen."""
        assert auth_client.get("/api/settings").json()["tour_seen"] is None

    def test_intro_then_tour_round_trip(self, auth_client):
        assert put(auth_client, tour_seen=False).json()["tour_seen"] is False
        assert put(auth_client, tour_seen=True).json()["tour_seen"] is True
        assert auth_client.get("/api/settings").json()["tour_seen"] is True

    def test_syncs_between_devices(self, auth_client):
        later = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        r = auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "tour_seen": True, "updated_at": later,
        }]}})
        assert r.status_code == 200, r.text
        assert auth_client.get("/api/settings").json()["tour_seen"] is True


# ---------------------------------------------------------------------------
# Sync safety net — a bad combination arriving by sync is pulled into range
# ---------------------------------------------------------------------------

class TestSyncClamp:
    def test_clamps_locked_choices_for_non_veterans(self, auth_client):
        later = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        r = auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "training_experience": "lt1", "goal_pct_per_week": -1.0,
            "training_days_per_week": 7, "updated_at": later,
        }]}})
        assert r.status_code == 200, r.text
        s = auth_client.get("/api/settings").json()
        assert s["goal_pct_per_week"] == -0.75
        assert s["training_days_per_week"] == 6

    def test_clamped_row_comes_back_newer_than_the_device_copy(self, auth_client):
        """Otherwise the device's next pull sees an equal timestamp and keeps
        its unclamped value — server and phone disagree forever."""
        pushed_at = datetime.now(timezone.utc) + timedelta(minutes=5)
        auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "training_experience": "lt1", "goal_pct_per_week": -1.0,
            "updated_at": pushed_at.isoformat(),
        }]}})
        row = auth_client.get("/api/sync/pull").json()["tables"]["settings"][0]
        assert row["goal_pct_per_week"] == -0.75
        pulled_at = datetime.fromisoformat(row["updated_at"]).replace(tzinfo=timezone.utc)
        assert pulled_at > pushed_at

    def test_veteran_choices_survive_sync(self, auth_client):
        later = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "training_experience": "3plus", "goal_pct_per_week": -1.0,
            "training_days_per_week": 7, "updated_at": later,
        }]}})
        s = auth_client.get("/api/settings").json()
        assert s["goal_pct_per_week"] == -1.0
        assert s["training_days_per_week"] == 7
