"""diet planner phases 2-4: custom foods, saved meals, prices, currency,
dietary preferences, disliked foods, meal tracking switch and meal log

Revision ID: b8d0f2a4c6e9
Revises: a4c6e8f0b2d4
Create Date: 2026-12-18

Why: the rest of the diet planner (notes/specs/DIET_PLANNER.md). Like
diet_plan, each is a value on the settings row (validated by schemas.py), so it
syncs between devices and works offline with no new sync tables.

  custom_foods    — [CustomFood] the user's own ingredients
  saved_meals     — [SavedMeal]  meals saved to drop into any slot
  food_prices     — {food key: {price, per: kg | l | unit}}
  currency        — GBP | EUR | BRL | USD; NULL = from the language
  dietary_prefs   — ["vegetarian", ...] (asked in the intro)
  disliked_foods  — [food key] the generator never picks
  plan_tracking   — ticked meals feed the day's nutrition; NULL = on
  meal_log        — {date: {template_id, eaten, items}} the last ~2 months of
                    ticked meals and off-plan food

All nullable, so every existing account is unchanged. Columns on an existing
table (RLS already on), so no RLS step is needed.
"""
from alembic import op
import sqlalchemy as sa

revision = "b8d0f2a4c6e9"
down_revision = "a4c6e8f0b2d4"
branch_labels = None
depends_on = None

JSON_COLUMNS = ("custom_foods", "saved_meals", "food_prices", "dietary_prefs", "disliked_foods", "meal_log")


def upgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        for name in JSON_COLUMNS:
            batch.add_column(sa.Column(name, sa.JSON(), nullable=True))
        batch.add_column(sa.Column("currency", sa.String(length=3), nullable=True))
        batch.add_column(sa.Column("plan_tracking", sa.Boolean(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("settings") as batch:
        for name in (*JSON_COLUMNS, "currency", "plan_tracking"):
            batch.drop_column(name)
