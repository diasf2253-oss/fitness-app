"""The person's own calendar day.

Moments (a workout's start) are stored in UTC, without a time zone. Which *day*
they belong to depends on where the person is: 22:00 in São Paulo is already
tomorrow in UTC. The app sends its time zone with every request (X-Timezone);
these helpers turn moments into days with it. Without the header (scripts, the
Apple Health Shortcut) days are cut as stored, and "today" is the server's.
Twin: localDay / todayIso in frontend/src/local/api/util.js.
"""
from contextvars import ContextVar
from datetime import date, datetime, time, timezone
from typing import Optional
from zoneinfo import ZoneInfo

_zone: ContextVar[Optional[ZoneInfo]] = ContextVar("person_time_zone", default=None)


def _parse(name: str) -> Optional[ZoneInfo]:
    if not name or len(name) > 64:
        return None
    try:
        return ZoneInfo(name)
    except (KeyError, ValueError, OSError):   # unknown, or not a zone name at all
        return None


class TimeZoneMiddleware:
    """Remembers the request's X-Timezone while it is being answered."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        name = dict(scope["headers"]).get(b"x-timezone", b"").decode("latin-1")
        token = _zone.set(_parse(name))
        try:
            await self.app(scope, receive, send)
        finally:
            _zone.reset(token)


def local_day(moment: datetime) -> date:
    zone = _zone.get()
    if zone is None:
        return moment.date()
    return moment.replace(tzinfo=timezone.utc).astimezone(zone).date()


def local_today() -> date:
    zone = _zone.get()
    return date.today() if zone is None else datetime.now(zone).date()


def day_start(day: date) -> datetime:
    """The stored (UTC) moment at which the person's `day` begins."""
    midnight = datetime.combine(day, time.min)
    zone = _zone.get()
    if zone is None:
        return midnight
    return midnight.replace(tzinfo=zone).astimezone(timezone.utc).replace(tzinfo=None)
