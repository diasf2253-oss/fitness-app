"""sync: remember deletions, arrival times; per-person exercise names; unknown nutrients

Revision ID: e0a2c4d6f8b1
Revises: d8f0b2c4e6a1
Create Date: 2026-12-30

Why (audit of December 2026):
  * `tombstone`: a deletion on one device never reached the others.
  * `synced_at` on every synced table: when the *server* stored the row, so a
    change made offline and uploaded late is still fetched by other devices.
  * exercise names unique per person, not across everyone: two friends naming an
    exercise the same made the second one's sync fail for good.
  * exercise.is_archived: hide a deleted exercise that workouts still use.
  * nutrition_day protein/carbs/fat may be empty: unknown is not zero.
  * routine_exercise.rest_seconds may be empty = the person's default rest. No
    screen ever let anyone choose this for a hand-made routine; 120 was filled
    in for everybody, so those become empty. The generator's own times stay.
Nothing is deleted.
"""
from datetime import datetime

import sqlalchemy as sa
from alembic import op

revision = "e0a2c4d6f8b1"
down_revision = "d8f0b2c4e6a1"
branch_labels = None
depends_on = None

SYNCED = (
    "exercise", "split", "routine", "routine_exercise", "session", "session_exercise", "set",
    "routine_note", "activity", "plan_item", "tracker", "tracker_log", "weight_log", "steps_log",
    "sleep_log", "nutrition_day", "food_entry", "settings", "streak_state",
)
MACROS = ("protein_g", "carbs_g", "fat_g")
NAMING = {"uq": "uq_%(table_name)s_%(column_0_name)s"}   # SQLite: name the unnamed constraint


def _q(table: str) -> str:
    return op.get_bind().dialect.identifier_preparer.quote(table)


def upgrade() -> None:
    bind = op.get_bind()
    postgres = bind.dialect.name == "postgresql"
    now = datetime.utcnow()

    op.create_table(
        "tombstone",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("table_name", sa.String(length=40), nullable=False),
        sa.Column("uuid", sa.String(length=64), nullable=False),
        sa.Column("deleted_at", sa.DateTime(), nullable=False),
        sa.Column("synced_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("user_id", "uuid", name="uq_tombstone_user_uuid"),
    )
    op.create_index("ix_tombstone_id", "tombstone", ["id"])
    op.create_index("ix_tombstone_user_id", "tombstone", ["user_id"])
    if postgres:
        op.execute("ALTER TABLE tombstone ENABLE ROW LEVEL SECURITY")

    for table in SYNCED:
        op.add_column(table, sa.Column("synced_at", sa.DateTime(), nullable=True))
        # Existing rows: as if they had arrived when they were changed, so no
        # device fetches its whole history again.
        bind.execute(sa.text(f"UPDATE {_q(table)} SET synced_at = COALESCE(updated_at, :now)")
                     .bindparams(sa.bindparam("now", now, sa.DateTime())))
        with op.batch_alter_table(table) as batch:
            # The default is for the app version still running until the new one is
            # deployed: it doesn't know this column, and must be able to save.
            batch.alter_column("synced_at", existing_type=sa.DateTime(), nullable=False,
                               server_default=sa.func.now())

    op.add_column("exercise", sa.Column("is_archived", sa.Boolean(), nullable=False, server_default=sa.false()))
    old_name = next(
        (c["name"] for c in sa.inspect(bind).get_unique_constraints("exercise")
         if c["column_names"] == ["name"] and c["name"]), "uq_exercise_name")
    with op.batch_alter_table("exercise", naming_convention=NAMING) as batch:
        batch.drop_constraint(old_name, type_="unique")
        batch.create_unique_constraint("uq_exercise_user_name", ["user_id", "name"])
    op.create_index(
        "uq_exercise_shared_name", "exercise", ["name"], unique=True,
        sqlite_where=sa.text("user_id IS NULL"), postgresql_where=sa.text("user_id IS NULL"),
    )

    with op.batch_alter_table("nutrition_day") as batch:
        for col in MACROS:
            batch.alter_column(col, existing_type=sa.Float(), nullable=True)

    with op.batch_alter_table("routine_exercise") as batch:
        batch.alter_column("rest_seconds", existing_type=sa.Integer(), nullable=True)
    # Stamped as changed now, so phones fetch it.
    bind.execute(sa.text(
        "UPDATE routine_exercise SET rest_seconds = NULL, updated_at = :now, synced_at = :now "
        "WHERE rest_seconds = 120 AND routine_id IN (SELECT id FROM routine WHERE source <> 'generated')"
    ).bindparams(sa.bindparam("now", now, sa.DateTime())))


def downgrade() -> None:
    postgres = op.get_bind().dialect.name == "postgresql"
    op.execute("UPDATE routine_exercise SET rest_seconds = 120 WHERE rest_seconds IS NULL")
    with op.batch_alter_table("routine_exercise") as batch:
        batch.alter_column("rest_seconds", existing_type=sa.Integer(), nullable=False)
    for col in MACROS:
        op.execute(f"UPDATE nutrition_day SET {col} = 0 WHERE {col} IS NULL")
    with op.batch_alter_table("nutrition_day") as batch:
        for col in MACROS:
            batch.alter_column(col, existing_type=sa.Float(), nullable=False)
    # Fails, on purpose, if two people have by now used the same exercise name.
    op.drop_index("uq_exercise_shared_name", table_name="exercise")
    with op.batch_alter_table("exercise") as batch:
        batch.drop_constraint("uq_exercise_user_name", type_="unique")
        batch.create_unique_constraint("exercise_name_key" if postgres else "uq_exercise_name", ["name"])
        batch.drop_column("is_archived")
    for table in SYNCED:
        with op.batch_alter_table(table) as batch:
            batch.drop_column("synced_at")
    op.drop_table("tombstone")
