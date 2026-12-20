"""Weight goal as % of bodyweight a week, protein as g per kg of trend weight.

The pure maths is checked against tests/fixtures/goal_targets_cases.json —
the same file the phone's twin (frontend/src/local/goalTargets.test.js) runs,
so server and phone can't drift apart. Below that: the API (derived kg/week
and grams, the −1.0 % veteran rule, old clients still sending kg and grams),
the sync safety net, and the migration's backfill.
"""
import importlib.util
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.core.db import Base
from app.models import AppSettings, User, WeightLog
from app.services.diet import goal_targets as g
from app.services.report import goal_text
from app.services.user_settings import clamp_settings
from tests.conftest import TestingSession

HERE = Path(__file__).parent
CASES = json.loads((HERE / "fixtures" / "goal_targets_cases.json").read_text())
MIGRATION = HERE.parent / "alembic" / "versions" / "f6a8c0e2b4d7_percent_goal_and_protein_ratio.py"


def _load_migration():
    spec = importlib.util.spec_from_file_location("percent_goal_migration", MIGRATION)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ---------------------------------------------------------------------------
# Pure maths (shared cases)
# ---------------------------------------------------------------------------

class TestSharedCases:
    @pytest.mark.parametrize("c", CASES["goal_kg"])
    def test_pct_to_kg(self, c):
        assert g.goal_kg_per_week(c["pct"], c["trend"]) == c["kg"]

    @pytest.mark.parametrize("c", CASES["protein_grams"])
    def test_protein_grams(self, c):
        assert g.protein_grams(c["ratio"], c["trend"], c["fallback"]) == c["grams"]

    @pytest.mark.parametrize("c", CASES["pct_from_kg"])
    def test_pct_from_kg(self, c):
        assert g.pct_from_kg(c["kg"], c["trend"], c["veteran"]) == (c["pct"], c["clamped"])

    @pytest.mark.parametrize("c", CASES["ratio_from_grams"])
    def test_ratio_from_grams(self, c):
        assert g.ratio_from_grams(c["grams"], c["trend"]) == (c["ratio"], c["clamped"])

    @pytest.mark.parametrize("x,out", CASES["snap_pct"])
    def test_snap_pct(self, x, out):
        assert g.snap_pct(x) == out

    @pytest.mark.parametrize("x,out", CASES["snap_protein"])
    def test_snap_protein(self, x, out):
        assert g.snap_protein(x) == out

    @pytest.mark.parametrize("c", CASES["trend_weight"])
    def test_trend_weight(self, c):
        weights = {date.fromisoformat(k): v for k, v in c["weights"].items()}
        assert g.trend_weight(weights, date.fromisoformat(c["today"])) == c["trend"]

    def test_every_slider_stop_has_a_name(self):
        stops = [-1.0 + 0.25 * i for i in range(9)]
        assert sorted(g.GOAL_LEVELS) == stops


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

def weigh(user_id, *entries, source="manual"):
    db = TestingSession()
    for d, kg in entries:
        db.add(WeightLog(user_id=user_id, date=d, weight_kg=kg, source=source))
    db.commit()
    db.close()


def put(client, **body):
    return client.put("/api/settings", json=body)


class TestDerivedTargets:
    def test_kg_and_grams_follow_the_trend_weight(self, auth_client):
        today = date.today()
        weigh(auth_client.test_user_id, (today, 82.0))
        put(auth_client, goal_pct_per_week=-0.75, protein_g_per_kg=2.0)
        e = auth_client.get("/api/diet").json()["energy"]
        assert (e["weight_trend_kg"], e["goal_kg_per_week"], e["protein_target_g"]) == (82.0, -0.62, 164)
        s = auth_client.get("/api/settings").json()
        assert (s["goal_pct_per_week"], s["goal_kg_per_week"], s["protein_g_per_kg"], s["protein_target_g"]) \
            == (-0.75, -0.62, 2.0, 164)

    def test_a_weigh_in_moves_both(self, auth_client):
        """Two weigh-ins in a fresh week replace the old week's average."""
        uid = auth_client.test_user_id
        monday = date.today() - timedelta(days=date.today().weekday())
        weigh(uid, (monday - timedelta(days=7), 90.0))
        put(auth_client, goal_pct_per_week=-0.5, protein_g_per_kg=2.0)
        before = auth_client.get("/api/diet").json()["energy"]
        assert (before["goal_kg_per_week"], before["protein_target_g"]) == (-0.45, 180)
        weigh(uid, (monday, 80.0))
        after = auth_client.get("/api/diet").json()["energy"]
        assert (after["goal_kg_per_week"], after["protein_target_g"]) == (-0.4, 160)
        # the dashboard and the meal generator read the same grams
        assert auth_client.get("/api/dashboard").json()["targets"]["protein_target_g"] == 160

    def test_sample_and_estimated_weights_never_count(self, auth_client):
        weigh(auth_client.test_user_id, (date.today(), 50.0), source="sample")
        e = auth_client.get("/api/diet").json()["energy"]
        assert e["weight_trend_kg"] is None
        assert e["goal_kg_per_week"] == 0.0          # nothing real ⇒ no adjustment
        assert e["protein_target_g"] == 180          # the stored grams, as before

    def test_staging_counts_fictional_weigh_ins(self, auth_client, monkeypatch):
        """Staging only: labelled 'sample' weigh-ins drive the targets, so the
        feature can be seen on fictional data. 'estimated' never counts."""
        from app.core.config import settings as app_config
        monkeypatch.setattr(app_config, "app_env", "staging")
        weigh(auth_client.test_user_id, (date.today(), 80.0), source="sample")
        put(auth_client, goal_pct_per_week=-0.5, protein_g_per_kg=2.0)
        e = auth_client.get("/api/diet").json()["energy"]
        assert (e["weight_trend_kg"], e["goal_kg_per_week"], e["protein_target_g"]) == (80.0, -0.4, 160)

    def test_staging_never_counts_estimated_weigh_ins(self, auth_client, monkeypatch):
        from app.core.config import settings as app_config
        monkeypatch.setattr(app_config, "app_env", "staging")
        weigh(auth_client.test_user_id, (date.today(), 80.0), source="estimated")
        assert auth_client.get("/api/diet").json()["energy"]["weight_trend_kg"] is None

    def test_excluded_sources_per_environment(self):
        from app.services.health.store import DERIVED_SOURCES
        from app.services.user_settings import trend_excluded_sources
        assert trend_excluded_sources("production") == DERIVED_SOURCES
        assert trend_excluded_sources("staging") == ("estimated",)

    def test_protein_range(self, auth_client):
        assert put(auth_client, protein_g_per_kg=1.7).status_code == 422
        assert put(auth_client, protein_g_per_kg=2.3).status_code == 422
        assert put(auth_client, protein_g_per_kg=2.05).status_code == 422   # not a 0.1 step
        assert put(auth_client, protein_g_per_kg=1.8).status_code == 200
        assert put(auth_client, protein_g_per_kg=2.2).status_code == 200


class TestOldClients:
    def test_protein_grams_put_becomes_a_ratio(self, auth_client):
        weigh(auth_client.test_user_id, (date.today(), 80.0))
        r = put(auth_client, protein_target_g=168)
        assert r.status_code == 200, r.text
        assert (r.json()["protein_g_per_kg"], r.json()["protein_target_g"]) == (2.1, 168)

    def test_protein_grams_out_of_range_are_clamped_not_refused(self, auth_client):
        weigh(auth_client.test_user_id, (date.today(), 80.0))
        r = put(auth_client, protein_target_g=250)
        assert r.status_code == 200
        assert (r.json()["protein_g_per_kg"], r.json()["protein_target_g"]) == (2.2, 176)

    def test_protein_grams_with_no_weight_stay_as_the_fallback(self, auth_client):
        r = put(auth_client, protein_target_g=150)
        assert (r.json()["protein_g_per_kg"], r.json()["protein_target_g"]) == (2.0, 150)

    def test_kg_goal_put_becomes_a_percent(self, auth_client):
        weigh(auth_client.test_user_id, (date.today(), 80.0))
        r = put(auth_client, goal_kg_per_week=-0.4)
        assert (r.json()["goal_pct_per_week"], r.json()["goal_kg_per_week"]) == (-0.5, -0.4)

    def test_kg_goal_still_meets_the_veteran_rule(self, auth_client):
        weigh(auth_client.test_user_id, (date.today(), 80.0))
        put(auth_client, training_experience="1to3")
        r = put(auth_client, goal_kg_per_week=-0.8)        # −1.0 % at 80 kg
        assert r.status_code == 422 and r.json()["code"] == "goal_needs_veteran"

    def test_ratio_in_the_same_body_wins(self, auth_client):
        weigh(auth_client.test_user_id, (date.today(), 80.0))
        r = put(auth_client, protein_target_g=144, protein_g_per_kg=2.2, goal_kg_per_week=0.4, goal_pct_per_week=0.25)
        assert (r.json()["protein_g_per_kg"], r.json()["goal_pct_per_week"]) == (2.2, 0.25)

    def test_legacy_columns_are_mirrored_on_save(self, auth_client):
        weigh(auth_client.test_user_id, (date.today(), 80.0))
        put(auth_client, goal_pct_per_week=-0.25, protein_g_per_kg=1.9)
        row = auth_client.get("/api/sync/pull").json()["tables"]["settings"][0]
        assert (row["goal_kg_per_week"], row["protein_target_g"]) == (-0.2, 152)


class TestSync:
    def test_stale_kg_and_grams_from_an_old_app_are_ignored(self, auth_client):
        put(auth_client, goal_pct_per_week=-0.25, protein_g_per_kg=1.9)
        # naive UTC, like the phone's stamps (the row already exists here)
        later = (datetime.now(timezone.utc) + timedelta(minutes=5)).replace(tzinfo=None).isoformat()
        r = auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "goal_kg_per_week": -0.9, "protein_target_g": 250, "updated_at": later,
        }]}})
        assert r.status_code == 200, r.text
        s = auth_client.get("/api/settings").json()
        assert (s["goal_pct_per_week"], s["protein_g_per_kg"]) == (-0.25, 1.9)

    def test_new_app_ratios_sync(self, auth_client):
        later = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "goal_pct_per_week": 0.5, "protein_g_per_kg": 1.8, "updated_at": later,
        }]}})
        s = auth_client.get("/api/settings").json()
        assert (s["goal_pct_per_week"], s["protein_g_per_kg"]) == (0.5, 1.8)


class TestClampSettings:
    @pytest.mark.parametrize("pct,protein,exp,out", [
        (-0.3, 2.05, "1to3", (-0.25, 2.1)),       # onto the steps
        (-1.0, 1.5, "1to3", (-0.75, 1.8)),        # veteran rule + range
        (-1.0, 2.5, "3plus", (-1.0, 2.2)),
        (1.4, None, None, (1.0, 2.0)),            # range; missing ratio ⇒ default
        (None, 2.0, None, (-0.5, 2.0)),
    ])
    def test_snaps_and_clamps(self, pct, protein, exp, out):
        row = AppSettings(goal_pct_per_week=pct, protein_g_per_kg=protein, training_experience=exp)
        assert clamp_settings(row) is True
        assert (row.goal_pct_per_week, row.protein_g_per_kg) == out

    def test_valid_row_is_untouched(self):
        row = AppSettings(goal_pct_per_week=-0.75, protein_g_per_kg=2.0, training_experience="new")
        assert clamp_settings(row) is False


# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------

class TestReportText:
    def test_goal_text_shows_both(self):
        assert goal_text(-0.75, -0.62) == "−0.75 %/wk ≈ −0.62 kg/wk"
        assert goal_text(0.25, 0.2) == "+0.25 %/wk ≈ +0.2 kg/wk"
        assert goal_text(0.0, 0.0) == "maintain"


# ---------------------------------------------------------------------------
# Migration f6a8c0e2b4d7 — backfill
# ---------------------------------------------------------------------------

class TestMigration:
    @pytest.mark.parametrize("c", CASES["pct_from_kg"])
    def test_frozen_goal_maths_matches_the_app(self, c):
        assert _load_migration().pct_from_kg(c["kg"], c["trend"], c["veteran"]) == (c["pct"], c["clamped"])

    @pytest.mark.parametrize("c", CASES["ratio_from_grams"])
    def test_frozen_protein_maths_matches_the_app(self, c):
        assert _load_migration().ratio_from_grams(c["grams"], c["trend"]) == (c["ratio"], c["clamped"])

    def test_backfill(self):
        mig = _load_migration()
        engine = create_engine("sqlite://")
        Base.metadata.create_all(engine)
        Session = sessionmaker(bind=engine)
        db = Session()
        week = date(2026, 12, 14)  # a Monday
        people = [
            # email, experience, goal kg, protein g, weights
            ("a@x", "1to3", -0.5, 160, [(week, 80.2), (week + timedelta(days=2), 79.8)]),  # trend 80.0
            ("b@x", "3plus", -1.0, 180, [(week, 80.0)]),
            ("c@x", "lt1", -0.5, 120, [(week, 50.0)]),
            ("d@x", None, 0.25, 180, []),
            ("e@x", None, -0.5, 170, [(week, 70.0)]),
        ]
        for email, exp, kg, grams, weights in people:
            u = User(email=email, name=email, role="user", status="active")
            db.add(u)
            db.flush()
            db.add(AppSettings(user_id=u.id, goal_kg_per_week=kg, protein_target_g=grams, training_experience=exp))
            for d, w in weights:
                db.add(WeightLog(user_id=u.id, date=d, weight_kg=w, source="manual"))
            # an older, heavier week and a sample row must not count
            db.add(WeightLog(user_id=u.id, date=week - timedelta(days=21), weight_kg=99.0, source="sample"))
        db.commit()

        with engine.begin() as conn:
            stats = mig.backfill(conn)
            got = conn.execute(text(
                "SELECT u.email, s.goal_pct_per_week, s.protein_g_per_kg FROM settings s "
                "JOIN users u ON u.id = s.user_id ORDER BY u.email"
            )).fetchall()
        assert [tuple(r) for r in got] == [
            ("a@x", -0.5, 2.0),    # −0.625 %: a half step rounds up to −0.5
            ("b@x", -1.0, 2.2),    # −1.25 % ⇒ −1.0 · 2.25 g/kg ⇒ 2.2 (both clamped)
            ("c@x", -0.75, 2.2),   # −1.0 % but not a veteran ⇒ −0.75 · 2.4 ⇒ 2.2
            ("d@x", 0.25, 2.0),    # no weight: a bulk stays a bulk, protein 2.0
            ("e@x", -0.75, 2.2),   # −0.71 % ⇒ −0.75 · 2.43 ⇒ 2.2
        ]
        assert stats == {"rows": 5, "no_weight": 1, "goal_clamped": 2, "protein_clamped": 3}
