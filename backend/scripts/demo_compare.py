"""demo_compare.py — Phase 8 end-to-end regression detection demo script.

Runs two 5-row sentiment evaluations against the seeded ``sentiment-golden``
dataset using the ``with-judge`` EvalConfig (upserted if missing):
  - Run A (prompt-v1): mocked ``run_and_log`` returns exact expected outputs
  - Run B (prompt-v2): mocked ``run_and_log`` returns degraded outputs
    (``"I'm not sure, but: " + expected[:1]``)

Then calls ``compare_runs`` and prints the structured diff and regression
verdict. Exits non-zero if ``regression`` is not ``True``.

Usage (from backend/ directory):
    python -m scripts.demo_compare
or from repository root:
    python backend/scripts/demo_compare.py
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
from app.integrations.llm.base import LLMResponse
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
from app.services import eval_config_service, eval_run_service
from app.services.eval_compare_service import compare_runs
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


def _fmt_float(val: float | None, suffix: str = "") -> str:
    if val is None:
        return "None"
    return f"{val:.4f}{suffix}"


def _fmt_pct(val: float | None) -> str:
    if val is None:
        return "None"
    return f"{val:+.2f}%"


async def main() -> None:
    print(f"\n{'=' * 68}")
    print("  Prism — Phase 8 Regression Detection Demo")
    print(f"{'=' * 68}\n")

    # Initialize persistent judge_cache (app lifespan doesn't run in scripts).
    init_judge_cache(async_session_factory)

    orig_run_and_log = eval_run_service.run_and_log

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

            rows = list(latest_version.rows)[:MAX_ROWS]

            # --- Run A (baseline): exact expected outputs ---
            async def _mock_run_a(*args, **kwargs) -> LLMResponse:
                idx = kwargs["metadata"]["row_index"]
                expected = rows[idx]["expected"]
                return LLMResponse(
                    output=expected,
                    model=MODEL_NAME,
                    prompt_tokens=15,
                    completion_tokens=4,
                    total_tokens=19,
                    latency_ms=100,
                )

            eval_run_service.run_and_log = _mock_run_a  # type: ignore[assignment]
            print("[demo] Executing Run A (prompt-v1 — baseline)...")
            run_a = await start_eval_run(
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
                    prompt_version="prompt-v1",
                    max_rows=MAX_ROWS,
                ),
            )

            # --- Run B (candidate): degraded outputs ---
            async def _mock_run_b(*args, **kwargs) -> LLMResponse:
                idx = kwargs["metadata"]["row_index"]
                expected = rows[idx]["expected"]
                return LLMResponse(
                    output=f"I'm not sure, but: {expected[:1]}",
                    model=MODEL_NAME,
                    prompt_tokens=15,
                    completion_tokens=12,
                    total_tokens=27,
                    latency_ms=130,
                )

            eval_run_service.run_and_log = _mock_run_b  # type: ignore[assignment]
            print("[demo] Executing Run B (prompt-v2 — degraded)...")
            run_b = await start_eval_run(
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
                    prompt_version="prompt-v2",
                    max_rows=MAX_ROWS,
                ),
            )

            comparison = await compare_runs(
                db,
                org_id=org.id,
                run_a_id=run_a.id,
                run_b_id=run_b.id,
            )
    finally:
        eval_run_service.run_and_log = orig_run_and_log  # type: ignore[assignment]

    # Print structured comparison report
    print(f"\n{'-' * 68}")
    print(f"  run_a_id          : {comparison.run_a.run_id} ({comparison.run_a.prompt_version})")
    print(f"  run_b_id          : {comparison.run_b.run_id} ({comparison.run_b.prompt_version})")
    print(
        f"  aggregate         : {_fmt_float(comparison.aggregate.run_a)} -> "
        f"{_fmt_float(comparison.aggregate.run_b)} "
        f"(delta={_fmt_float(comparison.aggregate.delta)}, "
        f"delta_pct={_fmt_pct(comparison.aggregate.delta_pct)})"
    )
    print(f"  regression        : {comparison.regression}")
    print(f"  regression_reasons: {comparison.regression_reasons}")
    print(
        f"  cost              : {comparison.cost.run_a} -> {comparison.cost.run_b} "
        f"(delta={comparison.cost.delta}, delta_pct={_fmt_pct(comparison.cost.delta_pct)})"
    )
    print(
        f"  latency (ms)      : {comparison.latency.run_a} -> {comparison.latency.run_b} "
        f"(delta={comparison.latency.delta}, delta_pct={_fmt_pct(comparison.latency.delta_pct)})"
    )
    print(f"  error_count_delta : {comparison.error_count_delta}")
    print(f"  warnings          : {comparison.warnings}")
    print(f"{'-' * 68}")

    print("\n  Per-Evaluator Breakdown:")
    print(f"  {'Evaluator':<20} {'Run A':>10} {'Run B':>10} {'Delta':>10} {'Delta %':>10}")
    print(f"  {'-' * 64}")
    for ev in comparison.per_evaluator:
        print(
            f"  {ev.name:<20} "
            f"{_fmt_float(ev.run_a):>10} "
            f"{_fmt_float(ev.run_b):>10} "
            f"{_fmt_float(ev.delta):>10} "
            f"{_fmt_pct(ev.delta_pct):>10}"
        )
    print()

    if comparison.regression is not True:
        print(
            "[error] Expected regression=True for degraded Run B, got False.",
            file=sys.stderr,
        )
        sys.exit(1)


if __name__ == "__main__":
    asyncio.run(main())
