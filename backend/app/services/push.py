"""Rest-over push notifications.

The problem: a web app on a locked iPhone runs no code, so the rest timer
can't alert you itself. The fix has three hops:

  1. Finish a set → the phone calls POST /api/push/rest with the rest length.
     We store the pending alert (`RestAlert`) and ask Upstash QStash — a
     hosted "call me back later" service — to POST /api/push/rest-done at the
     exact second the rest ends (`Upstash-Not-Before`). Vercel can't wake
     itself up, which is why the waiting is outsourced.
  2. QStash calls back. We check the signature (only QStash holds the signing
     keys) and that the alert is still the current one — a skipped or
     replaced rest has changed or deleted the row, so it quietly does nothing.
  3. We send a Web Push (signed with our VAPID key) to every device the user
     subscribed. Apple/Google deliver it; the service worker shows it.

The network hops (`_qstash_publish`, `_qstash_cancel`, `_send_webpush`) are
small module-level functions so tests can swap them out.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
from datetime import datetime, timedelta, timezone

import httpx
import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session as DBSession

from app.core.config import settings
from app.models import PushSubscription, RestAlert

logger = logging.getLogger(__name__)

CALLBACK_PATH = "/api/push/rest-done"
MAX_REST_SECONDS = 60 * 60          # an hour; anything longer is a mistake
PUSH_TTL_SECONDS = 120              # a rest alert older than 2 min is useless


class PushError(Exception):
    """A push/QStash call failed in a way worth reporting."""


class BadSignature(Exception):
    """The rest-done callback didn't come from QStash."""


def callback_url() -> str:
    return f"{settings.push_base_url}{CALLBACK_PATH}"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)


# ---------------------------------------------------------------------------
# Subscriptions
# ---------------------------------------------------------------------------

def save_subscription(db: DBSession, user_id: int, endpoint: str, p256dh: str, auth: str) -> PushSubscription:
    """Store (or refresh) a device's subscription. The endpoint identifies the
    device; if it was registered under another account (shared phone, account
    switch), it moves to this one — a device notifies whoever is signed in."""
    sub = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == endpoint))
    if sub is None:
        sub = PushSubscription(user_id=user_id, endpoint=endpoint, p256dh=p256dh, auth=auth)
        db.add(sub)
    else:
        sub.user_id, sub.p256dh, sub.auth = user_id, p256dh, auth
    db.commit()
    return sub


def delete_subscription(db: DBSession, user_id: int, endpoint: str) -> bool:
    sub = db.scalar(select(PushSubscription).where(
        PushSubscription.endpoint == endpoint, PushSubscription.user_id == user_id))
    if sub is None:
        return False
    db.delete(sub)
    db.commit()
    return True


def has_subscription(db: DBSession, user_id: int) -> bool:
    return db.scalar(select(PushSubscription.id).where(PushSubscription.user_id == user_id).limit(1)) is not None


# ---------------------------------------------------------------------------
# QStash (the "call me back at second X" service)
# ---------------------------------------------------------------------------

def _qstash_headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {settings.qstash_token}"}


def _qstash_publish(destination: str, payload: dict, not_before: int) -> str:
    """Ask QStash to POST `payload` to `destination` at unix time `not_before`.
    Returns QStash's message id (used to cancel it)."""
    headers = {
        **_qstash_headers(),
        "Content-Type": "application/json",
        "Upstash-Not-Before": str(not_before),
        "Upstash-Retries": "1",
    }
    if settings.vercel_protection_bypass:
        headers["Upstash-Forward-x-vercel-protection-bypass"] = settings.vercel_protection_bypass
    resp = httpx.post(f"{settings.qstash_url}/v2/publish/{destination}",
                      content=json.dumps(payload), headers=headers, timeout=10)
    if resp.status_code >= 300:
        hint = ""
        if resp.status_code == 401:
            # QStash's EU and US regions are separate: a token only works at
            # its own region's URL. (The read-only token can't publish either.)
            hint = " — QSTASH_TOKEN rejected; it must be the full token of the same region as QSTASH_URL"
        raise PushError(f"QStash publish failed: {resp.status_code} from {settings.qstash_url}{hint}")
    return resp.json().get("messageId", "")


def _qstash_cancel(message_id: str) -> None:
    resp = httpx.delete(f"{settings.qstash_url}/v2/messages/{message_id}",
                        headers=_qstash_headers(), timeout=10)
    # 404 = already delivered or gone — nothing left to cancel.
    if resp.status_code >= 300 and resp.status_code != 404:
        raise PushError(f"QStash cancel failed: {resp.status_code}")


def _cancel_quietly(message_id: str | None) -> None:
    """Cancelling only saves QStash quota — the ends_at check is what really
    stops a stale alert — so a failed cancel is logged, never raised."""
    if not message_id:
        return
    try:
        _qstash_cancel(message_id)
    except Exception as exc:  # noqa: BLE001 — best-effort by design
        logger.warning("Could not cancel QStash message %s: %s", message_id, exc)


def _b64url_nopad(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def verify_qstash_signature(signature: str | None, raw_body: bytes) -> None:
    """Raise BadSignature unless `signature` is a valid QStash JWT for this
    exact body and our callback URL. QStash signs with its current key and,
    during key rotation, the next one — so either is accepted."""
    if not signature:
        raise BadSignature("missing signature")
    body_hash = _b64url_nopad(hashlib.sha256(raw_body).digest())
    keys = [k for k in (settings.qstash_current_signing_key, settings.qstash_next_signing_key) if k]
    for key in keys:
        try:
            claims = jwt.decode(
                signature, key, algorithms=["HS256"], issuer="Upstash",
                options={"require": ["exp", "nbf", "iss", "sub", "body"], "verify_aud": False},
                leeway=5,
            )
        except jwt.PyJWTError:
            continue
        if claims.get("sub") != callback_url():
            raise BadSignature("signed for another URL")
        if str(claims.get("body", "")).rstrip("=") != body_hash:
            raise BadSignature("body does not match signature")
        return
    raise BadSignature("invalid signature")


# ---------------------------------------------------------------------------
# Rest alerts
# ---------------------------------------------------------------------------

def schedule_rest_alert(db: DBSession, user_id: int, seconds: int, title: str, body: str,
                        now: datetime | None = None) -> RestAlert | None:
    """Replace the user's pending alert with one firing `seconds` from now.
    Returns None (and schedules nothing) when the user has no subscribed
    device — no point spending a QStash message on it."""
    _clear_alert(db, user_id)
    if not has_subscription(db, user_id):
        db.commit()
        return None
    ends_at = (now or _utcnow()) + timedelta(seconds=seconds)
    alert = RestAlert(user_id=user_id, ends_at=ends_at, title=title, body=body)
    db.add(alert)
    db.flush()
    payload = {"user_id": user_id, "ends_at": ends_at.isoformat()}
    not_before = int(ends_at.replace(tzinfo=timezone.utc).timestamp())
    try:
        alert.qstash_message_id = _qstash_publish(callback_url(), payload, not_before)
    except Exception:
        db.rollback()
        raise
    db.commit()
    return alert


def cancel_rest_alert(db: DBSession, user_id: int) -> None:
    _clear_alert(db, user_id)
    db.commit()


def _clear_alert(db: DBSession, user_id: int) -> None:
    old = db.scalar(select(RestAlert).where(RestAlert.user_id == user_id))
    if old is not None:
        _cancel_quietly(old.qstash_message_id)
        db.delete(old)
        db.flush()


def _send_webpush(sub: PushSubscription, data: str) -> int:
    """Send one encrypted push. Returns the push service's HTTP status."""
    from pywebpush import WebPushException, webpush  # heavy import; only when sending

    try:
        resp = webpush(
            subscription_info={"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            data=data,
            vapid_private_key=settings.vapid_private_key,
            vapid_claims={"sub": settings.vapid_subject},
            ttl=PUSH_TTL_SECONDS,
            headers={"Urgency": "high", "Topic": "rest"},
            timeout=10,
        )
        return resp.status_code
    except WebPushException as exc:
        return exc.response.status_code if exc.response is not None else 0


def send_rest_done(db: DBSession, user_id: int, ends_at_iso: str) -> int:
    """QStash says a rest ended. Push it to the user's devices if that rest is
    still the current one. Returns how many devices accepted the push."""
    try:
        ends_at = datetime.fromisoformat(ends_at_iso)
    except (TypeError, ValueError):
        return 0
    alert = db.scalar(select(RestAlert).where(RestAlert.user_id == user_id))
    if alert is None or alert.ends_at != ends_at:
        return 0   # skipped or replaced since — stay quiet
    data = json.dumps({"type": "rest-done", "title": alert.title, "body": alert.body})
    db.delete(alert)

    sent = 0
    subs = db.scalars(select(PushSubscription).where(PushSubscription.user_id == user_id)).all()
    for sub in subs:
        status = _send_webpush(sub, data)
        if status in (404, 410):          # the device unsubscribed / app removed
            db.delete(sub)
        elif 200 <= status < 300:
            sent += 1
        else:
            logger.warning("Push to a device failed with status %s", status)
    db.commit()
    return sent
