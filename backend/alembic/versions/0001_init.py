"""init

Revision ID: 0001_init
Revises:
Create Date: 2026-09-30 20:25:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "0001_init"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Alembic default version_num is VARCHAR(32); our revision IDs exceed that.
    # Widen before the first stamp so longer IDs (e.g. 0006_replace_org_created_at_index) fit.
    op.execute("ALTER TABLE alembic_version ALTER COLUMN version_num TYPE VARCHAR(64)")


def downgrade() -> None:
    pass
