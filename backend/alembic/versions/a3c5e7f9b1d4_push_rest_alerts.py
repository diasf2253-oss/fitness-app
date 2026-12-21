"""push subscriptions + pending rest alert (rest-over notifications)

Revision ID: a3c5e7f9b1d4
Revises: f6a8c0e2b4d7
Create Date: 2026-12-21

Why: a locked iPhone runs no web-page code, so the rest timer can't alert by
itself. The server now sends a Web Push when a rest ends (Upstash QStash
calls back at the right second). Two new tables:

  push_subscription — one row per device that allowed notifications
  rest_alert        — the single pending rest-over push per user

Additive only. Both are new tables, so per the Data API lock (migration
e1f3a5c7b9d2) each gets Row Level Security on Postgres — no policies, so no
rows for anyone but the table owner (the backend).
"""
import sqlalchemy as sa
from alembic import op

revision = "a3c5e7f9b1d4"
down_revision = "f6a8c0e2b4d7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "push_subscription",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("endpoint", sa.Text(), nullable=False, unique=True),
        sa.Column("p256dh", sa.String(length=255), nullable=False),
        sa.Column("auth", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_push_subscription_id", "push_subscription", ["id"])
    op.create_index("ix_push_subscription_user_id", "push_subscription", ["user_id"])

    op.create_table(
        "rest_alert",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ends_at", sa.DateTime(), nullable=False),
        sa.Column("qstash_message_id", sa.String(length=255), nullable=True),
        sa.Column("title", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("body", sa.String(length=240), nullable=False, server_default=""),
    )
    op.create_index("ix_rest_alert_id", "rest_alert", ["id"])
    op.create_index("ix_rest_alert_user_id", "rest_alert", ["user_id"], unique=True)

    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TABLE push_subscription ENABLE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE rest_alert ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_index("ix_rest_alert_user_id", table_name="rest_alert")
    op.drop_index("ix_rest_alert_id", table_name="rest_alert")
    op.drop_table("rest_alert")
    op.drop_index("ix_push_subscription_user_id", table_name="push_subscription")
    op.drop_index("ix_push_subscription_id", table_name="push_subscription")
    op.drop_table("push_subscription")
