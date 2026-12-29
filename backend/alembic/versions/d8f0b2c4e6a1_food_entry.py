"""food diary: food_entry

Revision ID: d8f0b2c4e6a1
Revises: c7e9a1b3d5f8
Create Date: 2026-12-26

Why: the food diary keeps one row per food eaten (services/diet/diary.py). A
new table, nothing existing changes. Row Level Security is switched on, as for
every table, so Supabase's public Data API can't read it.
"""
import sqlalchemy as sa
from alembic import op

revision = "d8f0b2c4e6a1"
down_revision = "c7e9a1b3d5f8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "food_entry",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("uuid", sa.String(length=36), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("meal", sa.String(length=20), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("grams", sa.Float(), nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("source_id", sa.String(length=64), nullable=True),
        sa.Column("nutrients", sa.JSON(), nullable=False),
        sa.Column("deleted", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_food_entry_id", "food_entry", ["id"])
    op.create_index("ix_food_entry_uuid", "food_entry", ["uuid"], unique=True)
    op.create_index("ix_food_entry_user_id", "food_entry", ["user_id"])
    op.create_index("ix_food_entry_date", "food_entry", ["date"])
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE food_entry ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_table("food_entry")
