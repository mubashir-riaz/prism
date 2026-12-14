"""demo_eval_run.py — Phase 6 end-to-end evaluation pipeline demo script.

Runs a 5-row sentiment evaluation using the seeded resources from earlier phases:
  - Org/Project/Env/APIKey from ``scripts/seed_data.py``
  - Latest ``DatasetVersion`` of ``sentiment-golden`` from ``scripts/seed_dataset.py``
  - ``default`` ``EvalConfig`` from ``scripts/seed_eval_config.py``

Usage (from backend/ directory):
    python -m scripts.demo_eval_run
or from repository root:
    python backend/scripts/demo_eval_run.py

Exits non-zero if the finished run has ``status == "failed"`` so CI can catch
full-run failures.
"""

from __future__ import annotations

import asyncio
from pathlib import Path
import sys

# ---------------------------------------------------------------------------
# Ensure backend/ is on sys.path and load backend/.env before importing app.*
# ---------------------------------------------------------------------------
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from dotenv import load_dotenv

load_dotenv(backend_dir / ".env")

from sqlalchemy import select

from app.core.config import settings
from app.db.session import async_session_factory
from app.models.api_key import APIKey
from app.models.dataset import Dataset
from app.models.dataset_version import DatasetVersion
from app.models.enums import EnvironmentName
from app.models.environment import Environment
from app.models.eval_config import EvalConfig
from app.models.eval_result import EvalResult
from app.models.organization import Organization
from app.models.project import Project
from app.schemas.eval_run import EvalRunIn
from app.services.eval_run_service import start_eval_run


# ---------------------------------------------------------------------------
# Seeded resource constants
# ---------------------------------------------------------------------------

ORG_SLUG = "acme"
PROJECT_SLUG = "demo"
API_KEY_NAME = "default-dev"
DATASET_NAME = "sentiment-golden"
CONFIG_NAME = "default"
MODEL_NAME = (
    settings.GEMINI_DEFAULT_MODEL
    if settings.LLM_PROVIDER == "gemini"
    else settings.LLM_DEFAULT_MODEL
)
FEATURE_NAME = "sentiment"
MAX_ROWS = 5
_PREVIEW_TRUNCATE_LEN = 80


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _truncate(text: str | None, limit: int = _PREVIEW_TRUNCATE_LEN) -> str:
    if text is None:
        return "<None>"
    single_line = " ".join(text.split())
    if len(single_line) <= limit:
        return single_line
    return single_line[: limit - 3] + "..."


def _fail(msg: str) -> None:
    print(f"[error] {msg}", file=sys.stderr)
    sys.exit(1)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


async def main() -> None:
    print(f"\n{'=' * 60}")
    print("  Prism — Phase 6 Eval Run Demo")
    print(f"{'=' * 60}\n")

    async with async_session_factory() as db:
        # 1. Seeded org
        org = (
            await db.execute(select(Organization).where(Organization.slug == ORG_SLUG))
        ).scalars().first()
        if org is None:
            _fail(
                f"Organization '{ORG_SLUG}' not found. "
                "Run 'python -m scripts.seed_data' first."
            )

        # 2. Seeded project
        project = (
            await db.execute(
                select(Project).where(
                    Project.organization_id == org.id,
                    Project.slug == PROJECT_SLUG,
                )
            )
        ).scalars().first()
        if project is None:
            _fail(
                f"Project '{PROJECT_SLUG}' not found. "
                "Run 'python -m scripts.seed_data' first."
            )

        # 3. Seeded dev environment
        dev_env = (
            await db.execute(
                select(Environment).where(
                    Environment.project_id == project.id,
                    Environment.name == EnvironmentName.DEV,
                )
            )
        ).scalars().first()
        if dev_env is None:
            _fail(
                f"Dev environment not found for project '{PROJECT_SLUG}'. "
                "Run 'python -m scripts.seed_data' first."
            )

        # 4. Seeded API key
        api_key = (
            await db.execute(
                select(APIKey).where(
                    APIKey.project_id == project.id,
                    APIKey.environment_id == dev_env.id,
                    APIKey.name == API_KEY_NAME,
                    APIKey.is_active.is_(True),
                )
            )
        ).scalars().first()
        if api_key is None:
            api_key = (
                await db.execute(
                    select(APIKey).where(
                        APIKey.project_id == project.id,
                        APIKey.environment_id == dev_env.id,
                        APIKey.is_active.is_(True),
                    )
                )
            ).scalars().first()
        if api_key is None:
            _fail(
                f"Active API key not found for project '{PROJECT_SLUG}'. "
                "Run 'python -m scripts.seed_data' first."
            )

        # 5. Latest DatasetVersion of sentiment-golden
        dataset = (
            await db.execute(
                select(Dataset).where(
                    Dataset.org_id == org.id,
                    Dataset.project_id == project.id,
                    Dataset.name == DATASET_NAME,
                )
            )
        ).scalars().first()
        if dataset is None:
            _fail(
                f"Dataset '{DATASET_NAME}' not found. "
                "Run 'python -m scripts.seed_dataset' first."
            )

        latest_version = (
            await db.execute(
                select(DatasetVersion)
                .where(DatasetVersion.dataset_id == dataset.id)
                .order_by(DatasetVersion.version_number.desc())
                .limit(1)
            )
        ).scalars().first()
        if latest_version is None:
            _fail(
                f"No versions found for dataset '{DATASET_NAME}'. "
                "Run 'python -m scripts.seed_dataset' first."
            )

        # 6. Default EvalConfig
        eval_config = (
            await db.execute(
                select(EvalConfig).where(
                    EvalConfig.org_id == org.id,
                    EvalConfig.project_id == project.id,
                    EvalConfig.name == CONFIG_NAME,
                )
            )
        ).scalars().first()
        if eval_config is None:
            _fail(
                f"EvalConfig '{CONFIG_NAME}' not found. "
                "Run 'python -m scripts.seed_eval_config' first."
            )

        print(
            f"  Dataset : {dataset.name} v{latest_version.version_number} "
            f"({latest_version.row_count} rows)"
        )
        print(f"  Config  : {eval_config.name} ({len(eval_config.evaluators)} evaluators)")
        print(f"  Model   : {MODEL_NAME} | Feature: {FEATURE_NAME} | max_rows={MAX_ROWS}\n")
        print("[demo] Starting eval run...\n")

        run = await start_eval_run(
            db,
            org_id=org.id,
            project_id=project.id,
            env_id=dev_env.id,
            api_key_id=api_key.id,
            payload=EvalRunIn(
                dataset_version_id=latest_version.id,
                eval_config_id=eval_config.id,
                feature=FEATURE_NAME,
                model=MODEL_NAME,
                max_rows=MAX_ROWS,
            ),
        )

        preview_rows = list(
            (
                await db.execute(
                    select(EvalResult)
                    .where(EvalResult.run_id == run.id)
                    .order_by(EvalResult.row_index.asc())
                    .limit(3)
                )
            )
            .scalars()
            .all()
        )

    # Print run summary
    print(f"{'-' * 60}")
    print(f"  run_id           : {run.id}")
    print(f"  status           : {run.status}")
    print(f"  row_count        : {run.row_count}")
    print(f"  error_count      : {run.error_count}")
    print(
        f"  aggregate_score  : "
        f"{f'{run.aggregate_score:.4f}' if run.aggregate_score is not None else 'None'}"
    )
    print(f"  total_cost_usd   : {run.total_cost_usd}")
    print(
        f"  total_latency_ms : "
        f"{f'{run.total_latency_ms} ms' if run.total_latency_ms is not None else 'None'}"
    )
    print(f"{'-' * 60}\n")

    # Print first 3 rows
    print("First 3 results:")
    for res in preview_rows:
        print(f"  [Row {res.row_index}] row_score={res.row_score}")
        print(f"    input    : {_truncate(res.input)}")
        print(f"    expected : {res.expected}")
        print(f"    actual   : {_truncate(res.actual)}")
        if res.error:
            print(f"    error    : {res.error}")
    print()

    if run.status == "failed":
        print("[error] Eval run finished with status='failed'.", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
