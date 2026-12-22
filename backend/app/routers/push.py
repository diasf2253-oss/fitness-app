"""Push notifications — the rest-over alert (see services/push.py for the
whole flow).

GET    /api/push/config      — is push set up here + the VAPID public key
POST   /api/push/subscribe   — save this device's push subscription
DELETE /api/push/subscribe   — forget it
POST   /api/push/rest        — a rest started: alert me in N seconds
DELETE /api/push/rest        — rest skipped/over: don't alert
POST   /api/push/rest-done   — QStash's callback (no user token; QStash signature)

Everything but /config answers 503 when push isn't configured, like the
Coach does without an API key.
"""
import json
import logging

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from sqlalchemy.orm import Session as DBSession
from starlette.concurrency import run_in_threadpool

from app.core.auth import require_auth
from app.core.config import settings
from app.core.db import get_db
from app.models import User
from app.schemas import (
    PushConfigOut,
    PushSubscriptionIn,
    PushUnsubscribeIn,
    RestAlertIn,
    RestAlertOut,
)
from app.services import push as push_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/push", tags=["push"])


def require_push() -> None:
    if not settings.push_enabled:
        raise HTTPException(status_code=503, detail="push_not_configured")


@router.get("/config", response_model=PushConfigOut)
def push_config(current_user: User = Depends(require_auth)):
    if not settings.push_enabled:
        return PushConfigOut(enabled=False)
    return PushConfigOut(enabled=True, vapid_public_key=settings.vapid_public_key)


@router.post("/subscribe", status_code=204, dependencies=[Depends(require_push)])
def subscribe(payload: PushSubscriptionIn, db: DBSession = Depends(get_db),
              current_user: User = Depends(require_auth)):
    push_service.save_subscription(db, current_user.id, payload.endpoint,
                                   payload.keys.p256dh, payload.keys.auth)
    return Response(status_code=204)


@router.delete("/subscribe", status_code=204, dependencies=[Depends(require_push)])
def unsubscribe(payload: PushUnsubscribeIn, db: DBSession = Depends(get_db),
                current_user: User = Depends(require_auth)):
    push_service.delete_subscription(db, current_user.id, payload.endpoint)
    return Response(status_code=204)


@router.post("/rest", response_model=RestAlertOut, dependencies=[Depends(require_push)])
def schedule_rest(payload: RestAlertIn, db: DBSession = Depends(get_db),
                  current_user: User = Depends(require_auth)):
    try:
        alert = push_service.schedule_rest_alert(
            db, current_user.id, payload.seconds, payload.title, payload.body)
    except push_service.PushError as exc:
        logger.warning("Rest alert not scheduled: %s", exc)
        raise HTTPException(status_code=502, detail="push_schedule_failed") from exc
    if alert is None:
        return RestAlertOut(scheduled=False)
    return RestAlertOut(scheduled=True, ends_at=alert.ends_at)


@router.delete("/rest", status_code=204, dependencies=[Depends(require_push)])
def cancel_rest(db: DBSession = Depends(get_db), current_user: User = Depends(require_auth)):
    push_service.cancel_rest_alert(db, current_user.id)
    return Response(status_code=204)


@router.post("/rest-done", dependencies=[Depends(require_push)])
async def rest_done(request: Request, db: DBSession = Depends(get_db),
                    upstash_signature: str | None = Header(default=None)):
    raw = await request.body()
    try:
        push_service.verify_qstash_signature(upstash_signature, raw)
    except push_service.BadSignature as exc:
        raise HTTPException(status_code=401, detail="bad_signature") from exc
    try:
        data = json.loads(raw)
        user_id = int(data["user_id"])
        ends_at = str(data["ends_at"])
    except (ValueError, KeyError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="bad_payload") from exc
    # The DB + push calls are blocking; keep them off the event loop.
    sent = await run_in_threadpool(push_service.send_rest_done, db, user_id, ends_at)
    # 200 even when nothing was sent (a skipped rest): QStash must not retry.
    return {"sent": sent}
