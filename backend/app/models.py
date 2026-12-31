"""
SQLAlchemy ORM models.

All date columns and foreign keys are indexed for query performance.
JSON columns (secondary_muscles) use SQLAlchemy's JSON type, which stores
as TEXT in SQLite and as jsonb in Postgres — no code change needed.

Sync (multi-device): entity tables carry a `uuid` (globally unique identity —
integer PKs are device-local and collide across devices) and `updated_at`
(last-write-wins merge). Date-keyed health tables merge on `date`, so they
carry `updated_at` only. See app/services/sync.py.

Multi-user: every data table below carries a `user_id` FK to `users.id`,
scoping it to its owner. Two exceptions: `Exercise.user_id` is nullable —
NULL means the shared/global seeded library, set only for a user's own
custom exercises — and `TrackerLog`, which has no `user_id` column at all
because it is always reached through `tracker_id` (`Tracker.user_id`
already scopes it; see routers/trackers.py's `_get_tracker`). `AppSettings`
and `StreakState` used to be hardcoded `id=1` singleton rows; `user_id` is
now their actual primary key, so "one row per user" is structurally
enforced rather than a convention.
"""
import secrets
from datetime import date, datetime
from typing import Optional
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


def _new_uuid() -> str:
    return str(uuid4())


def _new_ingest_token() -> str:
    return secrets.token_urlsafe(32)


class UpdatedAtMixin:
    """`updated_at`: when the person made the change (their device's clock); it
    decides who wins a merge. `synced_at`: when this server stored it; it decides
    what a device still has to fetch. They differ when a phone was offline: a
    change made at 9:00 can arrive at 12:00, after another device already
    fetched everything up to 11:00. `synced_at` never leaves the server."""
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )
    synced_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )


class SyncMixin(UpdatedAtMixin):
    """Global identity + merge timestamps for tables that sync across devices."""
    uuid: Mapped[str] = mapped_column(
        String(36), default=_new_uuid, unique=True, index=True, nullable=False
    )


# ---------------------------------------------------------------------------
# Auth / multi-user (Phase 1-2 friends beta)
# ---------------------------------------------------------------------------

class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    # The Supabase Auth user id (the access token's `sub`) this account signs
    # in as. NULL until the person's first sign-in through Supabase, when
    # app/core/auth.py links it by verified email. See app/core/auth.py.
    supabase_uid: Mapped[Optional[str]] = mapped_column(
        String(36), unique=True, index=True, nullable=True
    )
    # Legacy: argon2 hashes from before Supabase Auth. Nothing reads them any
    # more (passwords live in Supabase); kept until a cleanup migration drops
    # this column together with must_change_password and auth_session.
    password_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # 'admin' | 'user'
    role: Mapped[str] = mapped_column(String(20), default="user", nullable=False)
    # 'pending' | 'active' | 'disabled'
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)  # legacy, unused
    # Bearer credential for the Apple Health Shortcut/HAE pushes — separate
    # from the Supabase sign-in, since a Shortcut can't run one.
    ingest_token: Mapped[str] = mapped_column(
        String(64), default=_new_ingest_token, unique=True, index=True, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    # Despite the name, "last seen": refreshed (hourly) by require_auth.
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    @property
    def login_linked(self) -> bool:
        """Whether this account has signed in through Supabase yet."""
        return self.supabase_uid is not None


class InviteCode(Base):
    __tablename__ = "invite_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    label: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    max_uses: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    uses: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)


class AuthSession(Base):
    """Legacy: a browser session from the old cookie login. Unused since the
    switch to Supabase Auth; the table stays until the cleanup migration.
    Table name `auth_session`, not `session` — that name is taken by the
    workout Session model/table below."""
    __tablename__ = "auth_session"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    # The opaque cookie value (secrets.token_urlsafe) — never a JWT, so it
    # can be looked up and deleted server-side (logout, temp-password reset).
    session_id: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, index=True)
    last_seen_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


# ---------------------------------------------------------------------------
# Workout domain
# ---------------------------------------------------------------------------

class Exercise(SyncMixin, Base):
    __tablename__ = "exercise"
    # Names are unique per person, and within the shared library. (The library
    # needs its own index: a database never treats two NULL owners as equal.)
    __table_args__ = (
        UniqueConstraint("user_id", "name", name="uq_exercise_user_name"),
        Index("uq_exercise_shared_name", "name", unique=True,
              sqlite_where=text("user_id IS NULL"), postgresql_where=text("user_id IS NULL")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    # NULL = shared/global seeded library; set only on a user's own custom
    # exercise.
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    primary_muscle: Mapped[Optional[str]] = mapped_column(String(100))
    # Canonical muscle-group taxonomy (muscles.MUSCLE_GROUPS) — drives the
    # Ranks body map. Auto-tagged from the name; the legacy free-text
    # primary_muscle is kept as the fallback hint.
    primary_muscle_group: Mapped[Optional[str]] = mapped_column(String(20), index=True)
    # Stored as a JSON array of strings, e.g. ["hamstrings", "glutes"]
    secondary_muscles: Mapped[Optional[list]] = mapped_column(JSON, default=list)
    equipment: Mapped[Optional[str]] = mapped_column(String(100))
    is_custom: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text)
    # RepDB id: locates the how-to steps under the frontend's
    # /exercise-media/. NULL = no picture (every custom exercise).
    media_slug: Mapped[Optional[str]] = mapped_column(String(100))
    # strength | olympic | stretching | cardio | plyometrics; NULL = unknown
    category: Mapped[Optional[str]] = mapped_column(String(20))
    # "Deleted" by its owner while workouts or routines still use it: hidden
    # from the library, but its name and history stay.
    is_archived: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=false(), nullable=False
    )

    # Relationships (back-populated for convenience)
    routine_exercises: Mapped[list["RoutineExercise"]] = relationship(
        back_populates="exercise"
    )
    session_exercises: Mapped[list["SessionExercise"]] = relationship(
        back_populates="exercise"
    )


class Split(SyncMixin, Base):
    """A training split (Push/Pull/Legs, Bro Split, …) — a named group of
    routines. Routines with split_id NULL are simply ungrouped; deleting a
    split never deletes its routines (see routers/splits.py)."""
    __tablename__ = "split"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )


class Routine(SyncMixin, Base):
    __tablename__ = "routine"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # Which split this routine belongs to; NULL = ungrouped.
    split_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("split.id", ondelete="SET NULL"), index=True, nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(Text)
    # 'manual' | 'generated' — the workout generator replaces only 'generated'
    # routines on apply, leaving hand-made ones untouched.
    source: Mapped[str] = mapped_column(String(20), default="manual", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )

    exercises: Mapped[list["RoutineExercise"]] = relationship(
        back_populates="routine", cascade="all, delete-orphan",
        order_by="RoutineExercise.position"
    )
    sessions: Mapped[list["Session"]] = relationship(back_populates="routine")
    # Next-session notes for this training day (distinct from the `notes` text
    # column above, which is the routine's own description).
    routine_notes: Mapped[list["RoutineNote"]] = relationship(
        back_populates="routine", cascade="all, delete-orphan",
        order_by="RoutineNote.created_at",
    )


class RoutineExercise(SyncMixin, Base):
    __tablename__ = "routine_exercise"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    routine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("routine.id", ondelete="CASCADE"), index=True
    )
    exercise_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("exercise.id"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    target_sets: Mapped[int] = mapped_column(Integer, default=3)
    target_rep_low: Mapped[int] = mapped_column(Integer, default=8)
    target_rep_high: Mapped[int] = mapped_column(Integer, default=12)
    # NULL = the person's own default rest (settings.default_rest_seconds)
    rest_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Target Reps In Reserve — how many reps to leave in the tank (0 = train to
    # failure). Optional programming guidance; null when not set.
    target_rir: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # The per-set plan the routine editor writes:
    #   [{"weight_kg": 100.0, "reps": 5, "rir": 2}, ...] — one entry per set,
    # any field nullable. Shown as grey placeholders in the workout; never
    # logged as lifted until the user types or ticks. JSON rather than a child
    # table so it syncs with the row (sync serializes every column).
    # target_sets is kept in step with len(planned_sets) for the generator,
    # the coach and the workout's "4 x 4-6" badge.
    planned_sets: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)

    routine: Mapped["Routine"] = relationship(back_populates="exercises")
    exercise: Mapped["Exercise"] = relationship(back_populates="routine_exercises")


class Session(SyncMixin, Base):
    """A single workout session (one gym visit)."""
    __tablename__ = "session"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # Nullable: an ad-hoc workout has no routine template
    routine_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("routine.id"), index=True, nullable=True
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False, index=True
    )
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text)

    routine: Mapped[Optional["Routine"]] = relationship(back_populates="sessions")
    exercises: Mapped[list["SessionExercise"]] = relationship(
        back_populates="session", cascade="all, delete-orphan",
        order_by="SessionExercise.position"
    )
    # Next-session notes surfaced at the start of this session (from the routine).
    next_session_notes: Mapped[list["RoutineNote"]] = relationship(
        "RoutineNote",
        primaryjoin="Session.id == foreign(RoutineNote.surfaced_in_session_id)",
        viewonly=True,
        order_by="RoutineNote.created_at",
    )


class SessionExercise(SyncMixin, Base):
    """An exercise slot within a live session."""
    __tablename__ = "session_exercise"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    session_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("session.id", ondelete="CASCADE"), index=True
    )
    exercise_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("exercise.id"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    session: Mapped["Session"] = relationship(back_populates="exercises")
    exercise: Mapped["Exercise"] = relationship(back_populates="session_exercises")
    sets: Mapped[list["Set"]] = relationship(
        back_populates="session_exercise", cascade="all, delete-orphan",
        order_by="Set.set_number"
    )


class Set(SyncMixin, Base):
    """One set within a session exercise (e.g. 3rd set of bench press)."""
    __tablename__ = "set"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    session_exercise_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("session_exercise.id", ondelete="CASCADE"), index=True
    )
    set_number: Mapped[int] = mapped_column(Integer, nullable=False)
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    reps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # RPE (Rate of Perceived Exertion) 1-10, optional. Superseded in the UI by
    # rir below (RPE ~= 10 - RIR); kept so existing logged data still reads back.
    rpe: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # RIR (Reps In Reserve) — reps left in the tank on this set, 0 = to failure.
    rir: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    is_warmup: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    session_exercise: Mapped["SessionExercise"] = relationship(back_populates="sets")


class RoutineNote(SyncMixin, Base):
    """A one-shot 'next session' note for a training day (routine). Written
    during/after a session; surfaces once at the next session of that routine
    and then auto-archives — still visible in history, never resurfaced again.
    (Persistent per-exercise cues live on Exercise.notes, not here.)"""
    __tablename__ = "routine_note"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    routine_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("routine.id", ondelete="CASCADE"), index=True, nullable=False
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )
    # Informational session references (no FK, so deleting a session is safe).
    # Device-local integer ids — excluded from sync (see app/services/sync.py).
    created_in_session_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    surfaced_in_session_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    # Pending while NULL; set when consumed at the next session of the routine.
    archived_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    routine: Mapped["Routine"] = relationship(back_populates="routine_notes")


# ---------------------------------------------------------------------------
# Plan items (Phase 8) — trackable day/study/workout plan, AI- or hand-drafted.
# Many rows per date (unlike the one-per-date health logs). A time-blocked
# to-do the user checks off; the AI Coach proposes them, the user approves.
# ---------------------------------------------------------------------------

class PlanItem(SyncMixin, Base):
    __tablename__ = "plan_item"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    # Optional time block, stored as zero-padded "HH:MM" so it sorts lexically
    start_time: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    end_time: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    # 'workout' | 'study' | 'task' | 'meal' | 'other'
    category: Mapped[str] = mapped_column(String(20), default="task", nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_done: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # 'coach' | 'manual'
    source: Mapped[str] = mapped_column(String(50), default="manual", nullable=False)


# ---------------------------------------------------------------------------
# Health & nutrition (one row per user per date; upsert on re-import)
# ---------------------------------------------------------------------------

class WeightLog(UpdatedAtMixin, Base):
    __tablename__ = "weight_log"
    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_weight_log_user_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False)
    # 'apple_health' | 'manual'
    source: Mapped[str] = mapped_column(String(50), default="manual")


class StepsLog(UpdatedAtMixin, Base):
    __tablename__ = "steps_log"
    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_steps_log_user_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    steps: Mapped[int] = mapped_column(Integer, nullable=False)
    source: Mapped[str] = mapped_column(String(50), default="manual")


class SleepLog(UpdatedAtMixin, Base):
    __tablename__ = "sleep_log"
    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_sleep_log_user_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    asleep_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    in_bed_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    deep_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    rem_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    core_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    source: Mapped[str] = mapped_column(String(50), default="manual")


class NutritionDay(UpdatedAtMixin, Base):
    __tablename__ = "nutrition_day"
    __table_args__ = (UniqueConstraint("user_id", "date", name="uq_nutrition_day_user_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    calories: Mapped[float] = mapped_column(Float, nullable=False)
    # NULL = unknown (a food logged with calories only), which is not zero
    protein_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    carbs_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    fat_g: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Micronutrients as {"fiber_g": 31.2, "sodium_mg": 2300, ...} — canonical
    # keys carry their unit suffix so the UI never has to guess units.
    micros: Mapped[Optional[dict]] = mapped_column(JSON, default=dict)
    # 'apple_health' | 'manual' (nutrition syncs in via Apple Health)
    source: Mapped[str] = mapped_column(String(50), default="manual")


class Tombstone(Base):
    """"This row was deleted": sync sends rows, not absences, so a deletion needs
    a row of its own or the deleted thing comes back from another device.
    Written automatically whenever a synced row is deleted (services/sync.py)."""
    __tablename__ = "tombstone"
    __table_args__ = (UniqueConstraint("user_id", "uuid", name="uq_tombstone_user_uuid"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    table_name: Mapped[str] = mapped_column(String(40), nullable=False)
    uuid: Mapped[str] = mapped_column(String(64), nullable=False)
    deleted_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    synced_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )


class FoodEntry(SyncMixin, Base):
    """The food diary: one food eaten on one day (services/diet/diary.py).
    `nutrients` is a copy of the food's values per 100 g, keys with their unit
    ({"kcal": 389, "iron_mg": 4.7}); a missing key means unknown, not zero."""
    __tablename__ = "food_entry"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    meal: Mapped[str] = mapped_column(String(20), nullable=False)   # breakfast | lunch | dinner | snack
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    grams: Mapped[float] = mapped_column(Float, nullable=False)
    # library | custom | usda | bls | taco | off (Open Food Facts) | quick
    # (just numbers) | typed (a day total entered before the diary was used)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    source_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    nutrients: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    # Kept as a marker so the delete reaches the user's other devices
    deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


# ---------------------------------------------------------------------------
# Trackers (Phase 6) — the generic "track anything" system.
# A tracker is anything with a name and a kind; one log per day each.
#   habit  → done/not-done (value_num 0|1), streaks
#   scale  → 1–5 rating (e.g. the seeded Mood)
#   number → any quantity with a unit (reading minutes, caffeine, …)
#   text   → free text (e.g. the seeded Journal)
# ---------------------------------------------------------------------------

class Tracker(SyncMixin, Base):
    __tablename__ = "tracker"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    # 'habit' | 'scale' | 'number' | 'text'
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    # Display unit for kind='number' (e.g. 'min', 'mg', 'pages')
    unit: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Archived trackers keep their history but leave the daily check-in
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )

    logs: Mapped[list["TrackerLog"]] = relationship(
        back_populates="tracker", cascade="all, delete-orphan"
    )


class TrackerLog(SyncMixin, Base):
    """One tracker entry per day (upsert by tracker+date). No `user_id` of
    its own — always reached through `tracker_id`, and `Tracker.user_id`
    already scopes it (see routers/trackers.py's `_get_tracker`)."""
    __tablename__ = "tracker_log"
    __table_args__ = (UniqueConstraint("tracker_id", "date", name="uq_tracker_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    tracker_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("tracker.id", ondelete="CASCADE"), index=True
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    value_num: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    value_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    tracker: Mapped["Tracker"] = relationship(back_populates="logs")


# ---------------------------------------------------------------------------
# App settings (one row per user; user_id is the primary key)
# ---------------------------------------------------------------------------

class AppSettings(UpdatedAtMixin, Base):
    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    # unique (not the PK) — a plain autoincrement id avoids a fragile
    # PK-swap migration across SQLite/Postgres, while still structurally
    # enforcing one settings row per user.
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    # The adaptive calorie anchor — nudged ±a step each completed week by the
    # weight trend (see app.services.diet.calorie_adapt). Never recomputed from scratch.
    calorie_target: Mapped[int] = mapped_column(Integer, default=2300)
    # Legacy: protein is now protein_g_per_kg × trend weight. This column is a
    # mirror for older app versions and the fallback while there's no weigh-in.
    protein_target_g: Mapped[int] = mapped_column(Integer, default=180)
    # Protein ratio, 1.8…2.2 g per kg of trend weight, steps of 0.1.
    protein_g_per_kg: Mapped[float] = mapped_column(Float, default=2.0, nullable=False)
    fat_max_g: Mapped[int] = mapped_column(Integer, default=100)
    # 'metric' | 'imperial'
    unit_system: Mapped[str] = mapped_column(String(20), default="metric")
    # 'male' | 'female' — scales the Ranks strength references
    sex: Mapped[str] = mapped_column(String(10), default="male")
    # Rank-ladder overrides (standards / female multiplier / agg); null ⇒ defaults
    rank_config: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # When the last successful Apple Health ingest ran (push or backfill)
    health_last_ingest: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    # ---- Profile (drives the RDA targets and the onboarding wizard) ----
    age: Mapped[int] = mapped_column(Integer, default=19, nullable=False)
    # Standing height in cm — optional, set from Settings > Profile
    height_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # First-run onboarding: the wizard flips this after the profile questions.
    # Existing installs are backfilled to True by the migration.
    onboarded: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Intro answers (nullable: accounts onboarded before the intro have none).
    # intro_reason: lose_fat | build_muscle | get_stronger | get_healthier | exploring
    intro_reason: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    # new | lt1 | 1to3 | 3plus — "3plus" unlocks −1.0 kg/week and 7 training days
    training_experience: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    training_days_per_week: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # The "how the app works" tour after the intro. NULL = never offered (every
    # account that predates the tour) and counts as seen; the intro sets False,
    # finishing or skipping the tour sets True.
    tour_seen: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    # Interface language: 'en' | 'pt-BR' | 'de'. NULL = never chosen ⇒ English.
    language: Mapped[Optional[str]] = mapped_column(String(8), nullable=True)
    # Areas switched on, e.g. ["health", "diet"]. NULL = all three; never empty.
    # Off only hides an area, its data stays. Twin: frontend/src/areas/areas.js.
    enabled_areas: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    # Diet planner: {mode, meals_per_day, meal_names, based_on_kcal, templates}
    # (schemas.DietPlan). NULL = never answered "follow a diet?".
    diet_plan: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # Diet planner phases 2-4 (all validated in schemas.py; NULL = none / default)
    custom_foods: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    saved_meals: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    food_prices: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # GBP | EUR | BRL | USD; NULL = from the language (meal_plan.currency_for)
    currency: Mapped[Optional[str]] = mapped_column(String(3), nullable=True)
    dietary_prefs: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    disliked_foods: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    # Ticked meals feed the day's nutrition (as a manual entry); NULL = on
    plan_tracking: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    # {iso date: {template_id, eaten: [meal], items: [item]}}, last MEAL_LOG_DAYS days.
    # Written only by PUT /api/diet/log/{date}, never by PUT /api/settings.
    meal_log: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)

    # ---- Adaptive calorie engine (anchored weekly-trend step model) ----
    # Signed weekly bodyweight goal in % of bodyweight: negative = cut, 0 =
    # maintain, positive = bulk (the Diet goal slider). Range −1.0…+1.0 in
    # 0.25 steps; −1.0 only with training_experience == "3plus". The engine's
    # kg/week = goal_pct_per_week / 100 × trend weight (services/diet/goal_targets.py).
    goal_pct_per_week: Mapped[float] = mapped_column(Float, default=-0.5, nullable=False)
    # Legacy kg/week goal: a mirror of the derived value for older app
    # versions, no longer read as a choice. Drop in a later cleanup migration.
    goal_kg_per_week: Mapped[float] = mapped_column(Float, default=-0.5, nullable=False)
    # How far the target moves in one adaptation, and the dead-band around the
    # target rate inside which the target holds.
    adapt_step_kcal: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    adapt_tolerance_kg: Mapped[float] = mapped_column(Float, default=0.15, nullable=False)
    # Hard floor; ceiling is estimated maintenance unless overridden here.
    calorie_floor: Mapped[int] = mapped_column(Integer, default=1800, nullable=False)
    calorie_ceiling: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Monday of the ISO week the target was last adapted (once-per-week guard).
    last_adapted_week: Mapped[Optional[date]] = mapped_column(Date, nullable=True)

    # ---- Training ----
    # {muscle: [low, high]} weekly volume-target overrides; null ⇒ defaults in
    # app.services.training.muscles. Read by the sets-per-week analytics and the generator.
    volume_targets: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # {exercise_uuid: "Hammer Strength"} — which brand of machine/cable/smith
    # this user trains on. Lives here, not on Exercise, because seeded exercises
    # are the SHARED library (user_id IS NULL): a brand written there would leak
    # to every other user. Keyed by uuid (stable across devices), not by the
    # device-local integer id.
    exercise_brands: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    # Allowed rest days between workouts before the training streak breaks.
    streak_rest_gap: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Default rest-timer duration (seconds) for exercises with no routine rest.
    default_rest_seconds: Mapped[int] = mapped_column(Integer, default=120, nullable=False)

    # ---- Legacy (retired from-scratch TDEE fields; kept nullable, unused) ----
    goal_rate_kg_per_week: Mapped[float] = mapped_column(Float, default=-0.25, nullable=False)
    expenditure_kcal: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    calorie_target_set_at: Mapped[Optional[date]] = mapped_column(Date, nullable=True)


class StreakState(UpdatedAtMixin, Base):
    """Persisted training-streak snapshot, one row per user. Recomputed from
    logged workouts on read, so it is NOT synced across devices — each device
    derives it locally. Structured so a future points/gamification layer can
    hook on (e.g. a `points` column) without reshaping the computation."""
    __tablename__ = "streak_state"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    current_streak: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    longest_streak: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_workout_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)


class PushSubscription(Base):
    """One browser/phone that agreed to receive push notifications (rest
    alerts). `endpoint` is the push service URL the browser hands us
    (Apple's, Google's…); `p256dh`/`auth` are the keys that encrypt each
    message so only that device can read it. Device-local by nature — not
    synced. A user can have several (phone + laptop)."""
    __tablename__ = "push_subscription"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    endpoint: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    p256dh: Mapped[str] = mapped_column(String(255), nullable=False)
    auth: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)


class RestAlert(Base):
    """The one pending "rest over" push for a user. Starting a new rest
    replaces it and skipping deletes it; the QStash callback only sends when
    its `ends_at` still matches, so a replaced or skipped rest never fires.
    `title`/`body` are the (already translated) words the phone sent."""
    __tablename__ = "rest_alert"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    ends_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)   # naive UTC
    qstash_message_id: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    body: Mapped[str] = mapped_column(String(240), nullable=False, default="")


class Activity(SyncMixin, Base):
    """A logged sport/training session that isn't barbell work — football,
    judo, padel, etc. Tracked for context; in the adaptive engine the calories
    are already captured by the weight trend, so the burn estimate here is
    informational (METs × duration × bodyweight)."""
    __tablename__ = "activity"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    type: Mapped[str] = mapped_column(String(40), nullable=False)
    duration_min: Mapped[int] = mapped_column(Integer, nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(String(50), default="manual")
