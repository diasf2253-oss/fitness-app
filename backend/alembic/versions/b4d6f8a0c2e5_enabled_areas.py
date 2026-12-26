"""enabled_areas: which of the three areas (health, training, diet) are on

Revision ID: b4d6f8a0c2e5
Revises: a3c5e7f9b1d4
Create Date: 2026-12-26

Why: the app is split into three areas, and a person can switch off the ones
they don't use. The choice lives on the account, so it follows them to a new
phone. Switching an area off only hides it; no data is touched.

Nullable on purpose: NULL means "all three", which is what every existing
account gets. A column on an existing table (RLS already on), so no RLS step.
"""
from alembic import op
import sqlalchemy as sa

revision = "b4d6f8a0c2e5"
down_revision = "a3c5e7f9b1d4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.add_column(sa.Column("enabled_areas", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.drop_column("enabled_areas")
