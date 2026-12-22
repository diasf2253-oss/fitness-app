"""Rest-over push notifications (services/push.py, routers/push.py).

QStash and the push services are faked: `_qstash_publish`, `_qstash_cancel`
and `_send_webpush` are swapped for recorders, and QStash's callback
signature is built here with the same HS256 JWT QStash uses.
"""
import base64
import hashlib
import json
import time
from datetime import datetime

import jwt
import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models import PushSubscription, RestAlert
from app.services import push as push_service
from tests.conftest import TestingSession, _make_user, sign_in

SIGNING_KEY = "sig_current_test_key"
NEXT_KEY = "sig_next_test_key"
BASE = "https://fitness.example.com"
SUB = {"endpoint": "https://web.push.apple.com/abc123", "keys": {"p256dh": "BPkey", "auth": "authkey"}}


@pytest.fixture
def push_on(monkeypatch):
    for name, value in {
        "vapid_public_key": "BPublicKey", "vapid_private_key": "private",
        "vapid_subject": "mailto:test@example.com", "qstash_token": "qtoken",
        "qstash_current_signing_key": SIGNING_KEY, "qstash_next_signing_key": NEXT_KEY,
        "public_base_url": BASE,
    }.items():
        monkeypatch.setattr(settings, name, value)

    calls = {"published": [], "cancelled": [], "pushed": [], "push_status": 201}

    def fake_publish(destination, payload, not_before):
        calls["published"].append((destination, payload, not_before))
        return f"msg_{len(calls['published'])}"

    def fake_send(sub, data):
        calls["pushed"].append((sub.endpoint, json.loads(data)))
        return calls["push_status"]

    monkeypatch.setattr(push_service, "_qstash_publish", fake_publish)
    monkeypatch.setattr(push_service, "_qstash_cancel", lambda mid: calls["cancelled"].append(mid))
    monkeypatch.setattr(push_service, "_send_webpush", fake_send)
    return calls


def qstash_signature(body: bytes, *, key=SIGNING_KEY, sub=BASE + "/api/push/rest-done", body_hash=None):
    now = int(time.time())
    digest = body_hash or base64.urlsafe_b64encode(hashlib.sha256(body).digest()).decode().rstrip("=")
    claims = {"iss": "Upstash", "sub": sub, "exp": now + 300, "nbf": now - 1, "iat": now,
              "jti": "jwt_1", "body": digest}
    return jwt.encode(claims, key, algorithm="HS256")


def callback(client, payload, **sig_kwargs):
    body = json.dumps(payload).encode()
    return client.post("/api/push/rest-done", content=body,
                       headers={"Upstash-Signature": qstash_signature(body, **sig_kwargs),
                                "Content-Type": "application/json"})


def pending_alert(user_id):
    db = TestingSession()
    try:
        return db.scalar(select(RestAlert).where(RestAlert.user_id == user_id))
    finally:
        db.close()


# --- not configured ---------------------------------------------------------

def test_everything_503s_without_config(auth_client):
    assert auth_client.get("/api/push/config").json() == {"enabled": False, "vapid_public_key": ""}
    assert auth_client.post("/api/push/subscribe", json=SUB).status_code == 503
    assert auth_client.post("/api/push/rest", json={"seconds": 90}).status_code == 503
    assert auth_client.post("/api/push/rest-done", content=b"{}").status_code == 503


def test_requires_sign_in(client, push_on):
    assert client.post("/api/push/subscribe", json=SUB).status_code == 401
    assert client.post("/api/push/rest", json={"seconds": 90}).status_code == 401


# --- subscriptions ----------------------------------------------------------

def test_config_gives_the_public_key(auth_client, push_on):
    assert auth_client.get("/api/push/config").json() == {"enabled": True, "vapid_public_key": "BPublicKey"}


def test_subscribe_is_idempotent_and_moves_between_accounts(auth_client, push_on):
    assert auth_client.post("/api/push/subscribe", json=SUB).status_code == 204
    assert auth_client.post("/api/push/subscribe", json=SUB).status_code == 204
    other_id = _make_user("other@example.com")
    sign_in(auth_client, "other@example.com")
    assert auth_client.post("/api/push/subscribe", json=SUB).status_code == 204
    db = TestingSession()
    rows = db.scalars(select(PushSubscription)).all()
    db.close()
    assert len(rows) == 1 and rows[0].user_id == other_id


def test_subscribe_rejects_non_https_endpoint(auth_client, push_on):
    bad = {**SUB, "endpoint": "http://169.254.169.254/latest"}
    assert auth_client.post("/api/push/subscribe", json=bad).status_code == 422


def test_unsubscribe_only_touches_own_device(auth_client, push_on):
    auth_client.post("/api/push/subscribe", json=SUB)
    _make_user("other@example.com")
    sign_in(auth_client, "other@example.com")
    auth_client.request("DELETE", "/api/push/subscribe", json={"endpoint": SUB["endpoint"]})
    db = TestingSession()
    assert db.scalar(select(PushSubscription)) is not None   # still the first user's
    db.close()


# --- scheduling -------------------------------------------------------------

def test_no_device_means_nothing_scheduled(auth_client, push_on):
    r = auth_client.post("/api/push/rest", json={"seconds": 90})
    assert r.json() == {"scheduled": False, "ends_at": None}
    assert push_on["published"] == []


def test_schedule_publishes_at_the_end_of_the_rest(auth_client, push_on):
    auth_client.post("/api/push/subscribe", json=SUB)
    before = int(time.time())
    r = auth_client.post("/api/push/rest", json={"seconds": 90, "title": "Rest over", "body": "Next set"})
    assert r.status_code == 200 and r.json()["scheduled"] is True
    destination, payload, not_before = push_on["published"][0]
    assert destination == BASE + "/api/push/rest-done"
    assert payload["user_id"] == auth_client.test_user_id
    assert before + 89 <= not_before <= int(time.time()) + 91
    assert pending_alert(auth_client.test_user_id).qstash_message_id == "msg_1"


def test_new_rest_replaces_the_old_one(auth_client, push_on):
    auth_client.post("/api/push/subscribe", json=SUB)
    auth_client.post("/api/push/rest", json={"seconds": 90})
    auth_client.post("/api/push/rest", json={"seconds": 60})
    assert push_on["cancelled"] == ["msg_1"]
    assert pending_alert(auth_client.test_user_id).qstash_message_id == "msg_2"


def test_skip_cancels(auth_client, push_on):
    auth_client.post("/api/push/subscribe", json=SUB)
    auth_client.post("/api/push/rest", json={"seconds": 90})
    assert auth_client.delete("/api/push/rest").status_code == 204
    assert push_on["cancelled"] == ["msg_1"]
    assert pending_alert(auth_client.test_user_id) is None


def test_qstash_failure_is_a_502_and_leaves_no_alert(auth_client, push_on, monkeypatch):
    def boom(*a):
        raise push_service.PushError("down")
    monkeypatch.setattr(push_service, "_qstash_publish", boom)
    auth_client.post("/api/push/subscribe", json=SUB)
    assert auth_client.post("/api/push/rest", json={"seconds": 90}).status_code == 502
    assert pending_alert(auth_client.test_user_id) is None


@pytest.mark.parametrize("seconds", [0, -5, 3601])
def test_rest_length_is_bounded(auth_client, push_on, seconds):
    assert auth_client.post("/api/push/rest", json={"seconds": seconds}).status_code == 422


# --- the QStash callback ----------------------------------------------------

def _scheduled(auth_client):
    auth_client.post("/api/push/subscribe", json=SUB)
    auth_client.post("/api/push/rest", json={"seconds": 90, "title": "Rest over", "body": "Next set"})
    return push_on_payload(auth_client)


def push_on_payload(auth_client):
    alert = pending_alert(auth_client.test_user_id)
    return {"user_id": auth_client.test_user_id, "ends_at": alert.ends_at.isoformat()}


def test_callback_sends_the_push_once(auth_client, push_on):
    payload = _scheduled(auth_client)
    r = callback(auth_client, payload)
    assert r.status_code == 200 and r.json() == {"sent": 1}
    assert push_on["pushed"] == [(SUB["endpoint"], {"type": "rest-done", "title": "Rest over", "body": "Next set"})]
    # A QStash retry of the same message must not push twice.
    assert callback(auth_client, payload).json() == {"sent": 0}


def test_callback_accepts_the_next_signing_key(auth_client, push_on):
    payload = _scheduled(auth_client)
    assert callback(auth_client, payload, key=NEXT_KEY).json() == {"sent": 1}


@pytest.mark.parametrize("sig_kwargs", [
    {"key": "wrong-key"},
    {"sub": "https://evil.example.com/api/push/rest-done"},
    {"body_hash": "not-the-body"},
])
def test_callback_rejects_bad_signatures(auth_client, push_on, sig_kwargs):
    payload = _scheduled(auth_client)
    assert callback(auth_client, payload, **sig_kwargs).status_code == 401
    assert push_on["pushed"] == []


def test_callback_without_signature_is_401(auth_client, push_on):
    r = auth_client.post("/api/push/rest-done", json={"user_id": 1, "ends_at": "2026-01-01T00:00:00"})
    assert r.status_code == 401


def test_skipped_rest_stays_quiet(auth_client, push_on):
    payload = _scheduled(auth_client)
    auth_client.delete("/api/push/rest")
    assert callback(auth_client, payload).json() == {"sent": 0}
    assert push_on["pushed"] == []


def test_replaced_rest_stays_quiet(auth_client, push_on):
    old = _scheduled(auth_client)
    old["ends_at"] = datetime(2020, 1, 1).isoformat()   # not the current alert's time
    assert callback(auth_client, old).json() == {"sent": 0}


def test_gone_device_is_forgotten(auth_client, push_on):
    payload = _scheduled(auth_client)
    push_on["push_status"] = 410
    assert callback(auth_client, payload).json() == {"sent": 0}
    db = TestingSession()
    assert db.scalar(select(PushSubscription)) is None
    db.close()


# --- where QStash calls back (PUBLIC_BASE_URL or Vercel's own values) -------

@pytest.mark.parametrize("env, expected", [
    # an explicit PUBLIC_BASE_URL always wins
    ({"public_base_url": "https://mine.example.com", "vercel_env": "production",
      "vercel_project_production_url": "prod.vercel.app"}, "https://mine.example.com"),
    # production → the project's production domain, not this deployment's URL
    ({"vercel_env": "production", "vercel_project_production_url": "prod.vercel.app",
      "vercel_url": "fitness-abc123.vercel.app"}, "https://prod.vercel.app"),
    # preview → the branch's stable alias
    ({"vercel_env": "preview", "vercel_branch_url": "fitness-git-feat-x.vercel.app",
      "vercel_url": "fitness-abc123.vercel.app"}, "https://fitness-git-feat-x.vercel.app"),
    # preview with no branch alias → this deployment's address
    ({"vercel_env": "preview", "vercel_url": "fitness-abc123.vercel.app"}, "https://fitness-abc123.vercel.app"),
    # laptop: nothing set → empty (push stays off)
    ({}, ""),
])
def test_push_base_url(monkeypatch, env, expected):
    for name in ("public_base_url", "vercel_env", "vercel_project_production_url",
                 "vercel_branch_url", "vercel_url"):
        monkeypatch.setattr(settings, name, env.get(name, ""))
    assert settings.push_base_url == expected


def test_push_turns_on_from_vercel_values_alone(push_on, monkeypatch):
    monkeypatch.setattr(settings, "public_base_url", "")
    monkeypatch.setattr(settings, "vercel_env", "preview")
    monkeypatch.setattr(settings, "vercel_branch_url", "fitness-git-feat-x.vercel.app")
    assert settings.push_enabled
    assert push_service.callback_url() == "https://fitness-git-feat-x.vercel.app/api/push/rest-done"
    monkeypatch.setattr(settings, "vercel_branch_url", "")
    assert not settings.push_enabled


# --- misconfiguration should be forgiven or explained -----------------------

@pytest.mark.parametrize("pasted", [
    "abc123==", "  abc123==\n", '"abc123=="', "'abc123=='",
    "QSTASH_TOKEN=abc123==", 'QSTASH_TOKEN="abc123=="',
])
def test_pasted_env_values_are_cleaned(pasted):
    from app.core.config import Settings
    assert Settings(qstash_token=pasted).qstash_token == "abc123=="


def test_rejected_qstash_token_explains_itself(monkeypatch):
    import httpx
    monkeypatch.setattr(settings, "qstash_url", "https://qstash.upstash.io")
    monkeypatch.setattr(settings, "qstash_token", "secret-token")
    monkeypatch.setattr(push_service.httpx, "post", lambda *a, **k: httpx.Response(401))
    with pytest.raises(push_service.PushError) as err:
        push_service._qstash_publish(BASE + "/api/push/rest-done", {}, 0)
    assert "same region" in str(err.value) and "https://qstash.upstash.io" in str(err.value)
    assert "secret-token" not in str(err.value)
