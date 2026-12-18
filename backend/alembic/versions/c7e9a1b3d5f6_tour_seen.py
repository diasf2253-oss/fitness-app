"""tour_seen: has the account seen the "how the app works" tour

Revision ID: c7e9a1b3d5f6
Revises: b5d7f9a1c3e4
Create Date: 2026-12-18

Why: after the new-account intro, a short spotlight tour points at the main
areas of the app once. This remembers it on the account (not the device), so
it never shows again on a new phone.

Nullable on purpose: NULL means "never offered" — every existing account —
and the app treats it as seen, so current users are never ambushed. The intro
sets it to False; finishing or skipping the tour sets it to True. A column on
an existing table (RLS already on), so no RLS step is needed.
"""
from alembic import op
import sqlalchemy as sa

revision = "c7e9a1b3d5f6"
down_revision = "b5d7f9a1c3e4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.add_column(sa.Column("tour_seen", sa.Boolean(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.drop_column("tour_seen")
