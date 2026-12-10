"""Add judge_cache table

Revision ID: 0010_add_judge_cache_table
Revises: 0009_add_eval_run_tables
Create Date: 2026-12-10 00:00:00.000000

Schema introduced
-----------------
judge_cache
    id            UUID PK
    cache_key     VARCHAR(64) NOT NULL UNIQUE indexed
    model         VARCHAR(100) NOT NULL
    rubric_hash   VARCHAR(16) NOT NULL
    score         NUMERIC(4, 3) NOT NULL
    rationale     TEXT NOT NULL
    raw_response  TEXT NULL
    created_at    TIMESTAMPTZ NOT NULL server_default now() indexed
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "0010_add_judge_cache_table"
down_revision: Union[str, None] = "0009_add_eval_run_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "judge_cache",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("cache_key", sa.String(64), nullable=False),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column("rubric_hash", sa.String(16), nullable=False),
        sa.Column("score", sa.Numeric(4, 3), nullable=False),
        sa.Column("rationale", sa.Text, nullable=False),
        sa.Column("raw_response", sa.Text, nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_judge_cache_cache_key",
        "judge_cache",
        ["cache_key"],
        unique=True,
    )
    op.create_index("ix_judge_cache_created_at", "judge_cache", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_judge_cache_created_at", table_name="judge_cache")
    op.drop_index("ix_judge_cache_cache_key", table_name="judge_cache")
    op.drop_table("judge_cache")
