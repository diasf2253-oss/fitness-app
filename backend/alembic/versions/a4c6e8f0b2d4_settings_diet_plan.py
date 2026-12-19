"""diet_plan: the account's meal plan (diet planner, phase 1)

Revision ID: a4c6e8f0b2d4
Revises: d9f1b3c5e7a2
Create Date: 2026-12-18

Why: the Diet page can now hold a meal plan — "follow a diet?" mode, meals per
day, meal names and day templates with their foods. It's one JSON value on the
settings row (validated by schemas.DietPlan), so it syncs between devices and
works offline exactly like the rest of settings, with no new tables.

Nullable on purpose: NULL means "never answered the follow-a-diet question",
which shows that question on the Diet page; every existing account is unchanged.
A column on an existing table (RLS already on), so no RLS step is needed.
"""
from alembic import op
import sqlalchemy as sa

revision = "a4c6e8f0b2d4"
down_revision = "d9f1b3c5e7a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.add_column(sa.Column("diet_plan", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.drop_column("diet_plan")
