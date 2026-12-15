"""Add eval_runs and eval_results tables

Revision ID: 0009_add_eval_run_tables
Revises: 0008_add_eval_config_table
Create Date: 2026-12-07 00:00:00.000000

Schema introduced
-----------------
eval_runs
    id                 UUID PK
    org_id             UUID FK → organizations.id     CASCADE  NOT NULL  indexed
    project_id         UUID FK → projects.id          CASCADE  NOT NULL  indexed
    env_id             UUID FK → environments.id      CASCADE  NOT NULL
    api_key_id         UUID FK → api_keys.id          CASCADE  NOT NULL
    dataset_version_id UUID FK → dataset_versions.id  CASCADE  NOT NULL
    eval_config_id     UUID FK → eval_configs.id      CASCADE  NOT NULL
    feature            VARCHAR(200) NOT NULL
    prompt_version     VARCHAR(100) NULL
    model              VARCHAR(100) NOT NULL
    status             VARCHAR(32)  NOT NULL  server_default 'running'  indexed
    row_count          INTEGER NOT NULL
    error_count        INTEGER NOT NULL  server_default 0
    aggregate_score    DOUBLE PRECISION NULL
    total_cost_usd     NUMERIC(12, 6) NULL
    total_latency_ms   INTEGER NULL
    created_at         TIMESTAMPTZ NOT NULL  server_default now()
    completed_at       TIMESTAMPTZ NULL
    INDEX (org_id, project_id, created_at DESC)
    INDEX (status)

eval_results
    id                 UUID PK
    run_id             UUID FK → eval_runs.id  CASCADE  NOT NULL  indexed
    row_index          INTEGER NOT NULL
    input              TEXT NOT NULL
    expected           TEXT NOT NULL
    actual             TEXT NULL
    scores             JSONB NOT NULL  server_default '[]'
    row_score          DOUBLE PRECISION NULL
    cost_usd           NUMERIC(12, 6) NULL
    latency_ms         INTEGER NULL
    error              TEXT NULL
    created_at         TIMESTAMPTZ NOT NULL  server_default now()
    UNIQUE (run_id, row_index)
"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "0009_add_eval_run_tables"
down_revision: Union[str, None] = "0008_add_eval_config_table"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ------------------------------------------------------------------
    # eval_runs
    # ------------------------------------------------------------------
    op.create_table(
        "eval_runs",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "org_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "env_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("environments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "api_key_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("api_keys.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "dataset_version_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("dataset_versions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "eval_config_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("eval_configs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("feature", sa.String(200), nullable=False),
        sa.Column("prompt_version", sa.String(100), nullable=True),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column(
            "status",
            sa.String(32),
            nullable=False,
            server_default="running",
        ),
        sa.Column("row_count", sa.Integer, nullable=False),
        sa.Column(
            "error_count",
            sa.Integer,
            nullable=False,
            server_default="0",
        ),
        sa.Column("aggregate_score", sa.Float, nullable=True),
        sa.Column("total_cost_usd", sa.Numeric(12, 6), nullable=True),
        sa.Column("total_latency_ms", sa.Integer, nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_eval_runs_org_id", "eval_runs", ["org_id"])
    op.create_index("ix_eval_runs_project_id", "eval_runs", ["project_id"])
    op.create_index(
        "ix_eval_runs_org_project_created_at",
        "eval_runs",
        ["org_id", "project_id", sa.text("created_at DESC")],
    )
    op.create_index("ix_eval_runs_status", "eval_runs", ["status"])

    # ------------------------------------------------------------------
    # eval_results
    # ------------------------------------------------------------------
    op.create_table(
        "eval_results",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "run_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("eval_runs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("row_index", sa.Integer, nullable=False),
        sa.Column("input", sa.Text, nullable=False),
        sa.Column("expected", sa.Text, nullable=False),
        sa.Column("actual", sa.Text, nullable=True),
        sa.Column(
            "scores",
            postgresql.JSONB(astext_type=sa.Text()).with_variant(sa.JSON, "sqlite"),
            nullable=False,
            server_default="[]",
        ),
        sa.Column("row_score", sa.Float, nullable=True),
        sa.Column("cost_usd", sa.Numeric(12, 6), nullable=True),
        sa.Column("latency_ms", sa.Integer, nullable=True),
        sa.Column("error", sa.Text, nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "run_id",
            "row_index",
            name="uq_eval_results_run_row_index",
        ),
    )
    op.create_index("ix_eval_results_run_id", "eval_results", ["run_id"])


def downgrade() -> None:
    op.drop_index("ix_eval_results_run_id", table_name="eval_results")
    op.drop_table("eval_results")

    op.drop_index("ix_eval_runs_status", table_name="eval_runs")
    op.drop_index("ix_eval_runs_org_project_created_at", table_name="eval_runs")
    op.drop_index("ix_eval_runs_project_id", table_name="eval_runs")
    op.drop_index("ix_eval_runs_org_id", table_name="eval_runs")
    op.drop_table("eval_runs")
