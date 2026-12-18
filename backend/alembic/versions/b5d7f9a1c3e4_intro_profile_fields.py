"""intro questions: reason, training experience, training days

Revision ID: b5d7f9a1c3e4
Revises: e1f3a5c7b9d2
Create Date: 2026-12-18

Why: the new-account intro asks why someone is here, how long they've
trained and how many days a week. Experience gates the aggressive options
(−1.0 kg/week, 7 days); days set the starting calories and rest-day gap.

All three are nullable: existing accounts (already onboarded) simply have no
answer. Columns on an existing table, which already has Row Level Security on,
so no new RLS step is needed.
"""
from alembic import op
import sqlalchemy as sa

revision = "b5d7f9a1c3e4"
down_revision = "e1f3a5c7b9d2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.add_column(sa.Column("intro_reason", sa.String(20), nullable=True))
        batch.add_column(sa.Column("training_experience", sa.String(10), nullable=True))
        batch.add_column(sa.Column("training_days_per_week", sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.drop_column("training_days_per_week")
        batch.drop_column("training_experience")
        batch.drop_column("intro_reason")
