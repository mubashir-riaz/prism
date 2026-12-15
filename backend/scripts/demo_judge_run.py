"""demo_judge_run.py — Phase 7 end-to-end LLM-as-judge & cache demo script.

Runs the same 5-row sentiment eval twice with a ``with-judge`` EvalConfig
(``exact_match`` weight 0.3 + ``judge`` weight 0.7) and instruments
``JudgeEvaluator`` to count judge LLM calls on each run.

Usage (from backend/ directory):
    python -m scripts.demo_judge_run
or from repository root:
    python backend/scripts/demo_judge_run.py

Exits non-zero if ``aggregate_score`` is None on either run or if Run 2 makes
any judge LLM calls (verifying cache reuse).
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
from app.core.judge_cache import init_judge_cache
from app.db.session import async_session_factory
from app.evaluation.judge.evaluator import JudgeEvaluator
from app.models.api_key import APIKey
from app.models.dataset import Dataset
from app.models.dataset_version import DatasetVersion
from app.models.enums import EnvironmentName
from app.models.environment import Environment
from app.models.eval_config import EvalConfig
from app.models.organization import Organization
from app.models.project import Project
from app.schemas.eval_config import EvaluatorSpec
from app.schemas.eval_run import EvalRunIn
from app.services import eval_config_service
from app.services.eval_run_service import start_eval_run


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

ORG_SLUG = "acme"
PROJECT_SLUG = "demo"
API_KEY_NAME = "default-dev"
DATASET_NAME = "sentiment-golden"
CONFIG_NAME = "with-judge"
FEATURE_NAME = "sentiment"
MODEL_NAME = (
    settings.GEMINI_DEFAULT_MODEL
    if settings.LLM_PROVIDER == "gemini"
    else settings.LLM_DEFAULT_MODEL
)
MAX_ROWS = 5

WITH_JUDGE_EVALUATORS = [
    {"name": "exact_match", "weight": 0.3},
    {"name": "judge", "weight": 0.7},
]


def _fail(msg: str) -> None:
    print(f"[error] {msg}", file=sys.stderr)
    sys.exit(1)


async def main() -> None:
    print(f"\n{'=' * 60}")
    print("  Prism — Phase 7 LLM-as-Judge Demo")
    print(f"{'=' * 60}\n")

    # Initialize persistent judge_cache (app lifespan doesn't run in scripts).
    init_judge_cache(async_session_factory)

    judge_llm_calls = 0
    orig_get_provider = JudgeEvaluator._get_provider

    def _instrumented_get_provider(self: JudgeEvaluator):
        provider = orig_get_provider(self)
        if not getattr(provider, "_judge_call_counted", False):
            orig_complete = provider.complete

            async def _counted_complete(*args, **kwargs):
                nonlocal judge_llm_calls
                judge_llm_calls += 1
                return await orig_complete(*args, **kwargs)

            provider.complete = _counted_complete  # type: ignore[method-assign]
            provider._judge_call_counted = True  # type: ignore[attr-defined]
        return provider

    JudgeEvaluator._get_provider = _instrumented_get_provider  # type: ignore[method-assign]

    try:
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

            # 4. Seeded active API key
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

            # 5. Latest DatasetVersion from sentiment-golden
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

            # 6. Upsert EvalConfig named "with-judge"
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
                eval_config = await eval_config_service.create_eval_config(
                    db,
                    org_id=org.id,
                    project_id=project.id,
                    name=CONFIG_NAME,
                    evaluators=[
                        EvaluatorSpec(**spec) for spec in WITH_JUDGE_EVALUATORS
                    ],
                )
            else:
                eval_config.evaluators = [
                    EvaluatorSpec(**spec).model_dump()
                    for spec in WITH_JUDGE_EVALUATORS
                ]
                await db.commit()
                await db.refresh(eval_config)

            payload = EvalRunIn(
                dataset_version_id=latest_version.id,
                eval_config_id=eval_config.id,
                feature=FEATURE_NAME,
                model=MODEL_NAME,
                max_rows=MAX_ROWS,
            )

            # --- Run 1 (populates judge_cache) ---
            judge_llm_calls = 0
            run1 = await start_eval_run(
                db,
                org_id=org.id,
                project_id=project.id,
                env_id=dev_env.id,
                api_key_id=api_key.id,
                payload=payload,
            )
            run1_judge_calls = judge_llm_calls

            # --- Run 2 (expects 0 judge LLM calls via cache hits) ---
            judge_llm_calls = 0
            run2 = await start_eval_run(
                db,
                org_id=org.id,
                project_id=project.id,
                env_id=dev_env.id,
                api_key_id=api_key.id,
                payload=payload,
            )
            run2_judge_calls = judge_llm_calls
    finally:
        JudgeEvaluator._get_provider = orig_get_provider  # type: ignore[method-assign]

    # Print results for both runs
    for label, run, calls in [
        ("Run 1", run1, run1_judge_calls),
        ("Run 2", run2, run2_judge_calls),
    ]:
        score_str = (
            f"{run.aggregate_score:.4f}" if run.aggregate_score is not None else "None"
        )
        print(f"{label}:")
        print(f"  run_id          : {run.id}")
        print(f"  status          : {run.status}")
        print(f"  aggregate_score : {score_str}")
        print(f"  judge LLM calls : {calls}\n")

    if (
        run1.aggregate_score is None
        or run2.aggregate_score is None
        or run2_judge_calls != 0
    ):
        print(
            "[error] Verification failed: aggregate_score was None or "
            f"Run 2 made {run2_judge_calls} judge LLM calls (expected 0).",
            file=sys.stderr,
        )
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
