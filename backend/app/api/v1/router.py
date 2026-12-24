from fastapi import APIRouter

from app.api.v1.admin import router as admin_router
from app.api.v1.auth import router as auth_router
from app.api.v1.datasets import router as datasets_router
from app.api.v1.eval_compare import router as eval_compare_router
from app.api.v1.eval_configs import router as eval_configs_router
from app.api.v1.eval_runs import router as eval_runs_router
from app.api.v1.health import router as health_router
from app.api.v1.keys import router as keys_router
from app.api.v1.pricing import router as pricing_router
from app.api.v1.projects import router as projects_router
from app.api.v1.traces import router as traces_router

api_v1_router = APIRouter()

# Health endpoints (/v1/health, /v1/health/ready) and domain routers
api_v1_router.include_router(health_router)
api_v1_router.include_router(auth_router, prefix="/auth", tags=["auth"])
api_v1_router.include_router(projects_router, prefix="/projects", tags=["projects"])
api_v1_router.include_router(keys_router, prefix="/keys", tags=["api-keys"])
api_v1_router.include_router(pricing_router, prefix="/pricing", tags=["pricing"])
api_v1_router.include_router(traces_router, prefix="/traces", tags=["traces"])
api_v1_router.include_router(datasets_router, prefix="/datasets", tags=["datasets"])
api_v1_router.include_router(eval_configs_router, prefix="/eval-configs", tags=["eval-configs"])
api_v1_router.include_router(eval_runs_router, prefix="/evals/runs", tags=["eval-runs"])
api_v1_router.include_router(eval_compare_router, prefix="/evals/compare", tags=["eval-compare"])
# DEV-ONLY: Admin router for smoke testing RBAC
api_v1_router.include_router(admin_router, prefix="/admin", tags=["admin"])

