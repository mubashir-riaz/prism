import React, { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  Coins,
  Database,
  DollarSign,
  GitCompare,
  KeyRound,
  Play,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import { Alert, Badge, PageHeader, Spinner } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type { DatasetOut, EvalConfigOut, EvalRunOut, ModelPricingOut, TraceOut } from '../types/api';
import { formatCost, formatDateTime, formatLatency, formatScore } from '../utils/format';

export const OverviewPage: React.FC = () => {
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { user, apiKey, backendHealthy, dbReady, syncDiscoveredIds } = useWorkspace();

  const [traces, setTraces] = useState<TraceOut[]>([]);
  const [datasets, setDatasets] = useState<DatasetOut[]>([]);
  const [configs, setConfigs] = useState<EvalConfigOut[]>([]);
  const [runs, setRuns] = useState<EvalRunOut[]>([]);
  const [pricing, setPricing] = useState<ModelPricingOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pricingPromise = api.listPricing().catch(() => [] as ModelPricingOut[]);

      if (!apiKey) {
        const p = await pricingPromise;
        setPricing(p);
        setTraces([]);
        setDatasets([]);
        setConfigs([]);
        setRuns([]);
        return;
      }

      const [p, t, d, c, r] = await Promise.all([
        pricingPromise,
        api.listTraces({ limit: 25 }),
        api.listDatasets(),
        api.listEvalConfigs(),
        api.listEvalRuns({ limit: 10 }),
      ]);
      setPricing(p);
      setTraces(t.items);
      setDatasets(d);
      setConfigs(c);
      setRuns(r);

      if (t.items.length > 0) {
        syncDiscoveredIds({
          projectId: t.items[0].project_id,
          environmentId: t.items[0].environment_id,
        });
      } else if (d.length > 0) {
        syncDiscoveredIds({ projectId: d[0].project_id });
      } else if (c.length > 0) {
        syncDiscoveredIds({ projectId: c[0].project_id });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [apiKey, syncDiscoveredIds]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totalTokens = traces.reduce((acc, t) => acc + (t.total_tokens || 0), 0);
  const totalCost = traces.reduce((acc, t) => acc + (t.cost_usd ? Number(t.cost_usd) : 0), 0);
  const latencies = traces.map((t) => t.latency_ms).filter((v): v is number => v !== null);
  const avgLatency = latencies.length
    ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
    : null;
  const latestRun = runs[0] ?? null;

  const setupComplete = Boolean(user && apiKey);

  return (
    <div className="space-y-7">
      <PageHeader
        title={user ? `Welcome back, ${user.full_name || user.email.split('@')[0]}` : 'Overview'}
        description="Monitor LLM prompts, costs, and latency — then test and compare models before shipping changes."
        actions={
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="prism-btn-secondary"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {/* Guided Getting Started Stepper */}
      {!setupComplete && (
        <div className="prism-card overflow-hidden border-indigo-200/80 bg-gradient-to-br from-indigo-50/80 via-white to-white p-6 dark:border-indigo-500/30 dark:from-indigo-500/10 dark:via-[#111827] dark:to-[#111827]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Quick Setup</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Complete these two steps to unlock every feature in Prism.
              </p>
            </div>
            <Badge variant="purple">{(user ? 1 : 0) + (apiKey ? 1 : 0)} of 2 complete</Badge>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Link
              to="/login"
              className={`flex items-center justify-between gap-3 rounded-xl border p-4 transition ${
                user
                  ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                  : 'border-slate-200 bg-white hover:border-indigo-300 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-indigo-500/50'
              }`}
            >
              <div className="flex items-start gap-3">
                {user ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    1. Sign in to your account
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {user ? `Signed in as ${user.email}` : 'Manage API keys and access controls'}
                  </p>
                </div>
              </div>
              {!user && <ArrowRight className="h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-400" />}
            </Link>

            <button
              type="button"
              onClick={openSettings}
              className={`flex items-center justify-between gap-3 rounded-xl border p-4 text-left transition ${
                apiKey
                  ? 'border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                  : 'border-slate-200 bg-white hover:border-indigo-300 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-indigo-500/50'
              }`}
            >
              <div className="flex items-start gap-3">
                {apiKey ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    2. Connect a Project API Key
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {apiKey ? 'API key active' : 'Unlocks Traces, Datasets, Eval Runs & Compare'}
                  </p>
                </div>
              </div>
              {!apiKey && <KeyRound className="h-4 w-4 shrink-0 text-indigo-500 dark:text-indigo-400" />}
            </button>
          </div>
        </div>
      )}

      {error && (
        <Alert type="error" title="Could not load workspace metrics">
          {error}
        </Alert>
      )}

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="prism-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Recent Traces
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Activity className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-[var(--font-display)] text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
            {apiKey ? traces.length : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {apiKey ? `${totalTokens.toLocaleString()} total tokens` : 'Connect API key to inspect'}
          </p>
        </div>

        <div className="prism-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tracked Spend
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <Coins className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {apiKey ? formatCost(totalCost) : '—'}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            <Clock className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            Avg latency: {apiKey ? formatLatency(avgLatency) : '—'}
          </p>
        </div>

        <div className="prism-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Datasets &amp; Configs
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400">
              <Database className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-[var(--font-display)] text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
            {apiKey ? `${datasets.length} / ${configs.length}` : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {pricing.length} priced models available
          </p>
        </div>

        <div className="prism-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Latest Eval Score
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400">
              <Play className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 font-[var(--font-display)] text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
            {latestRun ? formatScore(latestRun.aggregate_score) : '—'}
          </p>
          <p className="mt-1.5 truncate text-xs text-slate-500 dark:text-slate-400">
            {latestRun
              ? `${latestRun.model} · ${runs.length} total run(s)`
              : apiKey
                ? 'Run your first evaluation'
                : 'Connect API key to view'}
          </p>
        </div>
      </div>

      {/* Workflow Shortcuts */}
      <div>
        <h2 className="mb-3 text-xs font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
          Core Workflows
        </h2>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              to: '/traces',
              title: 'Explore Traces',
              desc: 'Inspect prompts, completions, latency & costs',
              icon: Activity,
              color: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400',
            },
            {
              to: '/datasets',
              title: 'Manage Datasets',
              desc: 'Upload versioned JSONL golden test suites',
              icon: Database,
              color: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400',
            },
            {
              to: '/eval-configs',
              title: 'Build Graders',
              desc: 'Combine heuristics & LLM-as-judge rubrics',
              icon: Sliders,
              color: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400',
            },
            {
              to: '/compare',
              title: 'Compare Models',
              desc: 'Detect score, cost & latency regressions',
              icon: GitCompare,
              color: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400',
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.to}
                to={card.to}
                className="prism-card group flex flex-col justify-between p-4.5 transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md dark:hover:border-indigo-500/40"
              >
                <div>
                  <div
                    className={`mb-3 inline-flex h-9 w-9 items-center justify-center rounded-xl ${card.color}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 group-hover:text-indigo-700 dark:text-white dark:group-hover:text-indigo-400">
                      {card.title}
                    </h3>
                    <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500 dark:text-slate-600 dark:group-hover:text-indigo-400" />
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {card.desc}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {loading && <Spinner label="Loading workspace overview…" />}

      {/* Recent Activity Lists */}
      {!loading && apiKey && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Recent Traces */}
          <div className="prism-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Recent Traces</h2>
              <Link
                to="/traces"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                View all →
              </Link>
            </div>
            {traces.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No traces logged yet. Head to Traces to ingest one.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {traces.slice(0, 5).map((t) => (
                  <Link
                    key={t.id}
                    to="/traces"
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-50/90 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge variant="purple">{t.feature}</Badge>
                        <span className="truncate font-mono text-xs font-medium text-slate-700 dark:text-slate-300">
                          {t.model}
                        </span>
                      </div>
                      <p className="mt-1.5 truncate text-sm text-slate-600 dark:text-slate-400">
                        {t.prompt}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatCost(t.cost_usd)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                        {t.total_tokens} tok · {formatLatency(t.latency_ms)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Recent Eval Runs */}
          <div className="prism-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Recent Evaluation Runs
              </h2>
              <Link
                to="/eval-runs"
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                View all →
              </Link>
            </div>
            {runs.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No evaluation runs yet. Run an evaluation to see scores here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {runs.slice(0, 5).map((r) => (
                  <Link
                    key={r.id}
                    to={`/eval-runs/${r.id}`}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-50/90 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge
                          dot
                          variant={
                            r.status === 'completed'
                              ? 'success'
                              : r.status === 'failed'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {r.status}
                        </Badge>
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {r.feature}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{r.model}</span> · {r.row_count} rows (
                        {r.error_count} err) · {formatDateTime(r.created_at)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-[var(--font-display)] text-base font-bold text-slate-900 dark:text-white">
                        {formatScore(r.aggregate_score)}
                      </p>
                      <p className="font-mono text-xs text-slate-400 dark:text-slate-500">
                        {formatCost(r.total_cost_usd)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* System Status Bar */}
      <div className="prism-card flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-5">
          <span className="inline-flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${backendHealthy ? 'bg-emerald-500' : 'bg-rose-500'}`}
            />
            API Liveness:{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {backendHealthy ? 'Healthy' : backendHealthy === false ? 'Offline' : 'Checking…'}
            </strong>
          </span>
          <span className="inline-flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${dbReady ? 'bg-emerald-500' : 'bg-rose-500'}`}
            />
            PostgreSQL:{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {dbReady ? 'Connected' : dbReady === false ? 'Unavailable' : 'Checking…'}
            </strong>
          </span>
        </div>
        <Link
          to="/pricing"
          className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
        >
          <DollarSign className="h-3.5 w-3.5" />
          Browse {pricing.length} model rates →
        </Link>
      </div>
    </div>
  );
};
