"""exercise pictures + category (RepDB library)

Revision ID: c7e9a1b3d5f8
Revises: b4d6f8a0c2e5
Create Date: 2026-12-23

Why: the shared exercise library grows from 42 to ~700 exercises
(app.cli.import_exercises). Two additive, nullable columns on `exercise`:

  media_slug — RepDB id; locates the drawings and how-to steps the frontend
               build downloads into /exercise-media/
  category   — strength | olympic | stretching | cardio | plyometrics

NULL = no picture / unknown, which is what custom exercises have. No new
table, so there is nothing to add to the Data API lock.
"""
import sqlalchemy as sa
from alembic import op

revision = "c7e9a1b3d5f8"
down_revision = "b4d6f8a0c2e5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("exercise") as batch:
        batch.add_column(sa.Column("media_slug", sa.String(length=100), nullable=True))
        batch.add_column(sa.Column("category", sa.String(length=20), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("exercise") as batch:
        batch.drop_column("category")
        batch.drop_column("media_slug")
