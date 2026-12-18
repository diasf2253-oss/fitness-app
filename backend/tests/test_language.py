"""The interface-language setting (settings.language).

NULL = never chosen, which the app shows as English. Allowed: en | pt-BR | de.
Twin rules: frontend/src/local/settingsRules.js (+ frontend/src/i18n).
"""
from datetime import datetime, timedelta, timezone

import pytest

from tests.conftest import _make_user, sign_in


def put(client, **body):
    return client.put("/api/settings", json=body)


def later():
    return (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()


class TestLanguageSetting:
    def test_existing_accounts_have_no_choice(self, auth_client):
        assert auth_client.get("/api/settings").json()["language"] is None

    @pytest.mark.parametrize("lang", ["en", "pt-BR", "de"])
    def test_saves_each_language(self, auth_client, lang):
        assert put(auth_client, language=lang).json()["language"] == lang
        assert auth_client.get("/api/settings").json()["language"] == lang

    @pytest.mark.parametrize("bad", ["fr", "pt", "PT-BR", "", "english"])
    def test_refuses_unknown_languages(self, auth_client, bad):
        assert put(auth_client, language=bad).status_code == 422
        assert auth_client.get("/api/settings").json()["language"] is None

    def test_scoped_per_user(self, auth_client):
        put(auth_client, language="de")
        _make_user("friend@example.com")
        sign_in(auth_client, "friend@example.com")
        assert auth_client.get("/api/settings").json()["language"] is None


class TestLanguageSync:
    def test_syncs_between_devices(self, auth_client):
        r = auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "language": "pt-BR", "updated_at": later(),
        }]}})
        assert r.status_code == 200, r.text
        assert auth_client.get("/api/settings").json()["language"] == "pt-BR"

    def test_unknown_language_from_sync_falls_back_to_english(self, auth_client):
        r = auth_client.post("/api/sync/push", json={"tables": {"settings": [{
            "language": "fr", "updated_at": later(),
        }]}})
        assert r.status_code == 200, r.text
        assert auth_client.get("/api/settings").json()["language"] is None
