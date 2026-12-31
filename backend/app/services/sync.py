"""
Multi-device sync engine (Phase 9), scoped per authenticated user (Phase
1-2 friends beta).

Devices are peers, each with a full local copy of one user's data (laptop:
this backend + SQLite/Postgres; phone: the PWA's IndexedDB). Sync is a
stateless pull/push over the same tables, scoped to whichever user's
session cookie authenticated the request:

  - Entity rows are identified by `uuid` (integer PKs are device-local);
    foreign keys travel as parent uuids and are re-resolved on import.
  - Date-keyed health rows merge on `date`; settings is a per-user singleton
    (one row per user, matched on `user_id`).
  - Merge is last-write-wins by `updated_at`, except health tables also
    respect source precedence (a manual correction is never buried by a
    synced value) via routers.health.write_blocked.
  - A pull asks for rows by `synced_at`, the moment this server stored them,
    so a change made offline and uploaded late still reaches other devices.
  - Deletions travel as `tombstone` rows ({uuid, table_name, deleted_at}).
    A deletion always wins over an edit. On this side they are written by
    themselves whenever a synced row is deleted (see `_record_deletion`).
    (Food diary entries keep their own `deleted` flag instead.)
  - One row the database refuses never fails the push: it is reported in
    `rejected`, and the device keeps it to send again.
  - Incoming `updated_at` is preserved verbatim, so applying a sync does
    not make rows look newly-edited and echo back on the next exchange.
  - `user_id` never travels in the sync payload (excluded on read, ignored
    on write) — every row is scoped to and forced onto the authenticated
    caller server-side. `Exercise` is the one table with an owner-optional
    column: NULL rows are the shared global library, visible to and
    read-only-ish for everyone; a user's own custom exercises carry their
    `user_id` and sync only to their own devices. Every FK parent lookup
    (e.g. a TrackerLog's tracker_id) is scoped the same way its own table
    would be, even for child tables — like TrackerLog — that carry no
    user_id column of their own, so a row can never attach to another
    user's parent even if a client somehow sent that uuid.

Known v1 limits (deliberate, weekly sync within one user's devices):
  - Clock skew between devices shifts last-write-wins fairness.
  - Rows created independently on both devices before their first sync
    get distinct uuids; the same thing under two uuids (exercise.name,
    tracker name+kind, tracker_log tracker+date) falls back to a natural-key
    match, keeping the uuid stored here. `renamed` tells the device, so it
    moves its own rows onto that uuid.
"""
import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import event, or_, select
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session as DBSession
from sqlalchemy.orm.attributes import flag_modified

from app.models import (
    Activity,
    AppSettings,
    Exercise,
    FoodEntry,
    NutritionDay,
    PlanItem,
    Routine,
    RoutineExercise,
    RoutineNote,
    Session,
    SessionExercise,
    SleepLog,
    Split,
    StepsLog,
    Tombstone,
    Tracker,
    TrackerLog,
    WeightLog,
)
from app.models import (
    Set as SetModel,
)

logger = logging.getLogger(__name__)

_MAX_WARNINGS = 20

# Tables whose rows carry a health `source` and must respect its precedence
_SOURCE_PRECEDENCE_MODELS = (WeightLog, StepsLog, SleepLog, NutritionDay)


@dataclass(frozen=True)
class TableSpec:
    model: type
    key: str                                   # 'uuid' | 'date' | 'singleton'
    # local FK column -> (payload field carrying the parent uuid, parent model)
    fks: dict = field(default_factory=dict)
    # fallback identity when uuid lookup misses (pre-first-sync collisions)
    natural_key: tuple = ()
    # columns never serialized/applied (device-local facts)
    exclude: tuple = ()


# Parents before children: FK resolution on import walks this order.
SYNC_TABLES: dict[str, TableSpec] = {
    "exercise": TableSpec(Exercise, "uuid", natural_key=("name",)),
    "split": TableSpec(Split, "uuid"),
    "routine": TableSpec(
        Routine, "uuid", fks={"split_id": ("split_uuid", Split)},
    ),
    "routine_exercise": TableSpec(
        RoutineExercise, "uuid",
        fks={"routine_id": ("routine_uuid", Routine),
             "exercise_id": ("exercise_uuid", Exercise)},
    ),
    "session": TableSpec(
        Session, "uuid", fks={"routine_id": ("routine_uuid", Routine)},
    ),
    "session_exercise": TableSpec(
        SessionExercise, "uuid",
        fks={"session_id": ("session_uuid", Session),
             "exercise_id": ("exercise_uuid", Exercise)},
    ),
    "set": TableSpec(
        SetModel, "uuid",
        fks={"session_exercise_id": ("session_exercise_uuid", SessionExercise)},
    ),
    # Next-session notes: sync by uuid, FK to routine. The session references
    # are device-local integer ids, so they never travel (excluded); the
    # archived_at flag DOES sync, so a note is never resurfaced on another device.
    "routine_note": TableSpec(
        RoutineNote, "uuid",
        fks={"routine_id": ("routine_uuid", Routine)},
        exclude=("created_in_session_id", "surfaced_in_session_id"),
    ),
    "activity": TableSpec(Activity, "uuid"),
    "plan_item": TableSpec(PlanItem, "uuid"),
    "tracker": TableSpec(Tracker, "uuid", natural_key=("name", "kind")),
    "tracker_log": TableSpec(
        TrackerLog, "uuid",
        fks={"tracker_id": ("tracker_uuid", Tracker)},
        natural_key=("tracker_id", "date"),
    ),
    "weight_log": TableSpec(WeightLog, "date"),
    "steps_log": TableSpec(StepsLog, "date"),
    "sleep_log": TableSpec(SleepLog, "date"),
    "nutrition_day": TableSpec(NutritionDay, "date"),
    "food_entry": TableSpec(FoodEntry, "uuid"),
    "settings": TableSpec(AppSettings, "singleton", exclude=("health_last_ingest",)),
}


# Facts about this server's copy, never sent and never accepted
_LOCAL_COLUMNS = {"id", "user_id", "synced_at"}

# Tables whose rows can really be deleted, each with a uuid to remember.
_DELETABLE = {
    name: spec for name, spec in SYNC_TABLES.items()
    if spec.key == "uuid" and spec.model is not FoodEntry
}


def _record_deletion(table_name: str):
    def listener(_mapper, connection, row) -> None:
        user_id = getattr(row, "user_id", None)
        if isinstance(row, TrackerLog):   # scoped through its tracker
            user_id = connection.execute(
                select(Tracker.user_id).where(Tracker.id == row.tracker_id)).scalar()
        if user_id is None:   # a shared library exercise: nobody's to delete
            return
        t = Tombstone.__table__
        known = connection.execute(
            select(t.c.id).where(t.c.user_id == user_id, t.c.uuid == row.uuid)).first()
        if known is None:
            connection.execute(t.insert().values(user_id=user_id, table_name=table_name, uuid=row.uuid))
    return listener


# Every ORM delete, wherever it happens (a router, a cascade, a routine saved
# with fewer exercises), leaves its tombstone.
for _name, _spec in _DELETABLE.items():
    event.listen(_spec.model, "after_delete", _record_deletion(_name))


def keep_timestamp(row) -> None:
    """Save this row's pending change without making it look newly edited:
    `updated_at` decides who wins a merge, so only the person's own changes may
    move it. (An explicitly written column skips its automatic update.)"""
    row.updated_at   # load it, if expired
    flag_modified(row, "updated_at")


def _offer_again(row) -> None:
    """The device sent an older copy: make sure its next pull brings ours."""
    row.synced_at = datetime.utcnow()
    keep_timestamp(row)


def _owner_filter(query, model: type, user_id: int):
    """Scope a query to rows this user may touch. Exercise is the one
    owner-optional table: NULL (the shared global library) or their own.
    TrackerLog has no user_id column of its own — it is scoped through its
    parent Tracker (tracker_id -> Tracker.user_id), matching how the FK
    resolution owner-scopes it on push."""
    if model is Exercise:
        return query.filter(or_(model.user_id.is_(None), model.user_id == user_id))
    if model is TrackerLog:
        return query.join(Tracker, TrackerLog.tracker_id == Tracker.id).filter(
            Tracker.user_id == user_id
        )
    return query.filter(model.user_id == user_id)


def _columns(spec: TableSpec) -> list:
    return list(sa_inspect(spec.model).columns)


def _to_jsonable(value):
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _naive_utc(value: datetime) -> datetime:
    """Every datetime column holds UTC without a time zone."""
    return value if value.tzinfo is None else value.astimezone(timezone.utc).replace(tzinfo=None)


def _coerce(column, value):
    """Parse an incoming JSON value into the column's Python type."""
    if value is None or not isinstance(value, str):
        return value
    type_name = type(column.type).__name__
    if type_name == "DateTime":
        return _naive_utc(datetime.fromisoformat(value))
    if type_name == "Date":
        return date.fromisoformat(value)
    return value


def serialize_table(
    db: DBSession, name: str, user_id: int, since: Optional[datetime] = None
) -> list[dict]:
    """Rows of one table as sync payload dicts (FKs replaced by parent uuids).
    Scoped to `user_id` (plus the shared global exercise library)."""
    spec = SYNC_TABLES[name]
    query = _owner_filter(db.query(spec.model), spec.model, user_id)
    if since is not None:
        query = query.filter(spec.model.synced_at > since)
    rows = query.all()
    if not rows:
        return []

    # Prefetch id -> uuid per parent model (one query each, not per row)
    fk_uuid_maps = {
        local_col: dict(db.query(parent.id, parent.uuid).all())
        for local_col, (_field, parent) in spec.fks.items()
    }

    skip = set(spec.exclude) | _LOCAL_COLUMNS | set(spec.fks)
    out = []
    for row in rows:
        data = {
            c.name: _to_jsonable(getattr(row, c.name))
            for c in _columns(spec) if c.name not in skip
        }
        for local_col, (payload_field, _parent) in spec.fks.items():
            parent_id = getattr(row, local_col)
            data[payload_field] = fk_uuid_maps[local_col].get(parent_id)
        out.append(data)
    return out


def serialize_tombstones(db: DBSession, user_id: int, since: Optional[datetime] = None) -> list[dict]:
    query = db.query(Tombstone).filter(Tombstone.user_id == user_id)
    if since is not None:
        query = query.filter(Tombstone.synced_at > since)
    return [
        {"uuid": t.uuid, "table_name": t.table_name, "deleted_at": t.deleted_at.isoformat()}
        for t in query.all()
    ]


def _apply_tombstones(db: DBSession, rows: list[dict], user_id: int) -> dict[str, int]:
    c = {"received": len(rows), "deleted": 0, "ignored": 0}
    for data in rows:
        spec, uuid = _DELETABLE.get(data.get("table_name")), data.get("uuid")
        if spec is None or not uuid or len(uuid) > 64:
            c["ignored"] += 1
            continue
        query = _owner_filter(db.query(spec.model), spec.model, user_id).filter(spec.model.uuid == uuid)
        if spec.model is Exercise:   # never the shared library, whoever asks
            query = query.filter(Exercise.user_id == user_id)
        row = query.first()
        if row is not None and spec.model is Exercise and (row.routine_exercises or row.session_exercises):
            # Still used by something this device didn't know about: hide it
            row.is_archived = True
            c["ignored"] += 1
            continue
        if row is not None:
            db.delete(row)
            db.flush()
            c["deleted"] += 1
        if not db.query(Tombstone.id).filter(Tombstone.user_id == user_id, Tombstone.uuid == uuid).first():
            db.add(Tombstone(user_id=user_id, table_name=data["table_name"], uuid=uuid))
            db.flush()
    return c


def _find_existing(db: DBSession, spec: TableSpec, data: dict, resolved: dict, user_id: int):
    """Locate the local row this payload row refers to, or None. Always
    scoped to `user_id` (Exercise: or the shared global library) — a push
    can never match, and therefore never update, another user's row."""
    if spec.key == "singleton":
        return db.query(spec.model).filter(spec.model.user_id == user_id).first()
    if spec.key == "date":
        return (
            _owner_filter(db.query(spec.model), spec.model, user_id)
            .filter(spec.model.date == _coerce_date(data.get("date")))
            .first()
        )
    row = None
    if data.get("uuid"):
        row = (
            _owner_filter(db.query(spec.model), spec.model, user_id)
            .filter(spec.model.uuid == data["uuid"])
            .first()
        )
    if row is None and spec.natural_key:
        filters = []
        for col in spec.natural_key:
            value = resolved.get(col, data.get(col))
            value = _coerce(getattr(spec.model, col).expression, value)
            filters.append(getattr(spec.model, col) == value)
        query = db.query(spec.model).filter(*filters)
        # tracker_log's natural key already pins it to a specific (resolved)
        # tracker_id, itself owner-scoped by the FK resolution below — no
        # user_id column of its own to filter here. Every other natural-key
        # table has user_id directly.
        if hasattr(spec.model, "user_id"):
            query = _owner_filter(query, spec.model, user_id)
        if spec.model is Exercise:   # their own before a shared one of the same name
            query = query.order_by(Exercise.user_id.is_(None))
        row = query.first()
    return row


def _coerce_date(value):
    return date.fromisoformat(value) if isinstance(value, str) else value


def _parse_updated_at(data: dict) -> datetime:
    value = data.get("updated_at")
    if isinstance(value, str):
        value = _naive_utc(datetime.fromisoformat(value))
    return value or datetime.min


def apply_push(db: DBSession, tables: dict[str, list[dict]], user_id: int) -> dict:
    """
    Merge a device's pushed rows, all scoped to `user_id`. Returns a
    per-table report: {table: {received, inserted, updated, skipped_older,
    skipped_blocked, skipped_missing_parent, skipped_deleted, failed}}, capped
    warnings, `rejected` (rows the device must keep and send again) and
    `renamed` ({table: {sent uuid: uuid stored here}}).

    Nearly every push is clean, so it first runs straight through. If a row is
    refused, everything is undone and run again with a savepoint around each
    row (a small transaction inside the big one), so only that row is left out.
    Must be the first thing its transaction writes.
    """
    try:
        result = _merge(db, tables, user_id, careful=False)
        db.flush()
        return result
    except (SQLAlchemyError, ValueError, TypeError, KeyError, AttributeError):
        db.rollback()
        return _merge(db, tables, user_id, careful=True)


def _merge(db: DBSession, tables: dict[str, list[dict]], user_id: int, careful: bool) -> dict:
    from app.services.health.store import write_blocked
    from app.services.diet.diary import after_sync
    from app.services.user_settings import (
        LEGACY_DERIVED_FIELDS, clamp_settings, get_or_create_settings, mirror_legacy, trend_weight_for,
    )

    counts: dict[str, dict[str, int]] = {}
    warnings: list[str] = []
    # incoming uuid -> local row, for parents merged by natural key in this
    # same payload (children must resolve to the local row, not the uuid)
    remap: dict[str, object] = {}
    diary_rows: list[FoodEntry] = []
    total_days: set[date] = set()   # days whose nutrition total was pushed
    rejected: list[dict] = []
    renamed: dict[str, dict[str, str]] = {}

    def warn(msg: str) -> None:
        if len(warnings) < _MAX_WARNINGS:
            warnings.append(msg)

    # Deletions first: a tracker deleted and made again under the same name
    # must not be matched with the old one below.
    if tables.get("tombstone"):
        counts["tombstone"] = _apply_tombstones(db, tables["tombstone"], user_id)
    gone = {u for (u,) in db.query(Tombstone.uuid).filter(Tombstone.user_id == user_id)}

    for name, spec in SYNC_TABLES.items():  # parents before children
        rows = tables.get(name) or []
        c = counts[name] = {
            "received": len(rows), "inserted": 0, "updated": 0,
            "skipped_older": 0, "skipped_blocked": 0, "skipped_missing_parent": 0,
            "skipped_deleted": 0, "failed": 0,
        }
        columns = {col.name: col for col in _columns(spec)}

        def reject(data: dict, reason: str, table: str = name, key: str = spec.key, **extra) -> None:
            rejected.append({"table": table, "key": data.get(key), "reason": reason, **extra})

        def merge_row(data: dict) -> None:
            if spec.key == "uuid" and data.get("uuid") in gone:
                c["skipped_deleted"] += 1
                return

            # ---- Resolve FKs: parent uuid -> local integer id, scoped to
            # this user (or the global library, for exercise) so a child row
            # can never link to another user's parent. ----
            resolved: dict[str, int] = {}
            missing_parent = False
            for local_col, (payload_field, parent) in spec.fks.items():
                parent_uuid = data.get(payload_field)
                if parent_uuid is None:
                    if columns[local_col].nullable:
                        resolved[local_col] = None
                        continue
                    missing_parent = True
                    break
                parent_row = remap.get(parent_uuid) or (
                    _owner_filter(db.query(parent), parent, user_id)
                    .filter(parent.uuid == parent_uuid)
                    .first()
                )
                if parent_row is None:
                    if columns[local_col].nullable:
                        warn(f"{name}: parent {payload_field}={parent_uuid} not found, linked as none")
                        resolved[local_col] = None
                        continue
                    missing_parent = True
                    break
                resolved[local_col] = parent_row.id
            if missing_parent:
                if data.get(payload_field) in gone:   # deleted along with its parent
                    c["skipped_deleted"] += 1
                    return
                c["skipped_missing_parent"] += 1
                reject(data, "missing_parent", parent=data.get(payload_field))
                warn(f"{name}: row {data.get('uuid') or data.get('date')} skipped — parent not found")
                return

            existing = _find_existing(db, spec, data, resolved, user_id)
            # Merged by natural key: this side's uuid stays the row's identity.
            if existing is not None and spec.key == "uuid" and data.get("uuid") not in (None, existing.uuid):
                renamed.setdefault(name, {})[data["uuid"]] = existing.uuid

            # Even when the total itself is skipped below, the ticked meals it
            # came with (settings) may be news here
            if spec.model is NutritionDay and data.get("source") == "manual":
                total_days.add(_coerce(columns["date"], data["date"]))
            incoming_ts = _parse_updated_at(data)

            # ---- The shared exercise library is read-only to devices: link
            # this payload's children to it, but never let one user's edit
            # (or same-named custom exercise) rewrite it for everyone. ----
            if isinstance(existing, Exercise) and existing.user_id is None:
                c["skipped_blocked"] += 1
                if data.get("uuid"):
                    remap[data["uuid"]] = existing
                return

            # ---- Source precedence for health rows (manual is sacred) ----
            if isinstance(existing, _SOURCE_PRECEDENCE_MODELS) and write_blocked(
                existing, data.get("source", "")
            ):
                c["skipped_blocked"] += 1
                return

            if existing is not None and existing.updated_at is not None \
                    and incoming_ts <= existing.updated_at:
                c["skipped_older"] += 1
                if incoming_ts < existing.updated_at:
                    _offer_again(existing)
                # Still remap so this payload's children resolve to our row
                if spec.key == "uuid" and data.get("uuid"):
                    remap[data["uuid"]] = existing
                return

            # user_id never comes from the client — excluded on read, and
            # ignored here too even if a payload somehow carried one.
            skip = set(spec.exclude) | _LOCAL_COLUMNS | set(spec.fks)
            if spec.model is AppSettings:
                # kg/week and protein grams are derived now (from the % goal,
                # the g/kg ratio and the trend weight). An older app version
                # still pushes them with every settings save, usually stale:
                # ignore them, so they can never overwrite the ratios.
                skip |= set(LEGACY_DERIVED_FIELDS)
            field_values = {
                col_name: _coerce(col, data[col_name])
                for col_name, col in columns.items()
                if col_name in data and col_name not in skip
            }

            if existing is None:
                extra = {"user_id": user_id} if "user_id" in columns else {}
                row = spec.model(**field_values, **resolved, **extra)
                db.add(row)
                db.flush()  # assign id so children in this payload can link
                c["inserted"] += 1
            else:
                row = existing
                # Merged by natural key: keep the local uuid as this row's
                # stable identity here; children remap via the incoming uuid.
                if spec.key == "uuid" and existing.uuid != data.get("uuid"):
                    field_values.pop("uuid", None)
                    warn(f"{name}: '{data.get('uuid')}' merged by natural key into local row")
                # Ownership never changes on an update, regardless of payload.
                for col_name, value in {**field_values, **resolved}.items():
                    setattr(row, col_name, value)
                c["updated"] += 1

            if spec.model is FoodEntry:
                diary_rows.append(row)

            if spec.model is AppSettings:
                # A synced settings row can't be refused with a 422 like the
                # settings endpoint does, so pull bad combinations into range —
                # and stamp the fix as newer than the device's copy, or its next
                # pull would see an equal timestamp and keep the bad value.
                if clamp_settings(row):
                    row.updated_at = max(datetime.utcnow(), incoming_ts + timedelta(seconds=1))
                # Old app versions read these columns: keep them at today's values.
                mirror_legacy(row, trend_weight_for(db, user_id))

            if spec.key == "uuid" and data.get("uuid"):
                remap[data["uuid"]] = row

        for data in rows:
            if not careful:
                merge_row(data)
                continue
            before = dict(c)
            try:
                with db.begin_nested():
                    merge_row(data)
                    db.flush()
            except (SQLAlchemyError, ValueError, TypeError, KeyError, AttributeError) as e:
                logger.warning("Sync push: %s row refused: %s", name, type(e).__name__)
                c.clear()
                c.update(before)
                c["failed"] += 1
                reject(data, "refused")

    if diary_rows or total_days:
        db.flush()
        after_sync(db, get_or_create_settings(db, user_id), diary_rows, total_days)

    return {"counts": counts, "warnings": warnings, "rejected": rejected, "renamed": renamed}


def build_manifest(db: DBSession, user_id: int) -> dict:
    """Cheap 'anything new?' summary: row count + newest updated_at per
    table, scoped to `user_id` (plus the shared global exercise library)."""
    tables = {}
    for name, spec in SYNC_TABLES.items():
        count = _owner_filter(db.query(spec.model), spec.model, user_id).count()
        last = (
            _owner_filter(db.query(spec.model.updated_at), spec.model, user_id)
            .order_by(spec.model.updated_at.desc())
            .limit(1)
            .scalar()
        )
        tables[name] = {"rows": count, "last_updated": last}
    return tables
