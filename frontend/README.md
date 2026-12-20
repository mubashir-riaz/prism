# Prism Frontend

React + TypeScript + Vite + Tailwind CSS dashboard for the **Prism AI Observability & Evaluation Platform**.

## Quick Start

1. Start the Prism backend on `http://localhost:8000` (see root `docker-compose.yml` or run `uvicorn app.main:app --reload` in `backend/`).
2. Install dependencies & run the dev server:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite automatically proxies `/v1/*` and `/health*` to `http://localhost:8000` (configurable via `VITE_API_TARGET`).

## Authentication Notes

Prism uses two authentication mechanisms:
- **Bearer JWT** (`Sign In` page): used for `/v1/auth/me`, `/v1/keys/*`, `/v1/admin/ping`, and `GET /v1/traces/{id}`.
- **X-API-Key** (`Workspace` button in the topbar/sidebar): used for `/v1/traces` (list & ingest), `/v1/datasets/*`, `/v1/eval-configs/*`, `/v1/evals/runs/*`, and `/v1/evals/compare`.
- **Public**: `/health`, `/health/ready`, and `/v1/pricing` work without credentials.

If you ran `python -m scripts.seed_data`, click **Fill Dev Seed** on `/login` (`owner@acme.test` / `password` / `acme`) and paste the generated `prism_dev_...` API key into **Workspace Settings**.
