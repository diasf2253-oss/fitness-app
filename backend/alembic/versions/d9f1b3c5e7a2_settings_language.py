"""language: the account's interface language

Revision ID: d9f1b3c5e7a2
Revises: c7e9a1b3d5f6
Create Date: 2026-12-18

Why: the app can be used in English, Brazilian Portuguese or German. The choice
is kept on the account (not the device) so every phone and laptop matches.

Nullable on purpose: NULL means "never chosen", which the app shows as English,
so every existing account looks exactly as before. Values: 'en' | 'pt-BR' | 'de'.
A column on an existing table (RLS already on), so no RLS step is needed.
"""
from alembic import op
import sqlalchemy as sa

revision = "d9f1b3c5e7a2"
down_revision = "c7e9a1b3d5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.add_column(sa.Column("language", sa.String(length=8), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        batch.drop_column("language")
