import React, { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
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
import { Alert, Badge, Spinner } from '../components/ui';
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Overview</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Real-time observability, golden datasets, and LLM evaluation pipelines.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Connection Setup Checklist Banner */}
      {(!apiKey || !user) && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-indigo-950">Connect your Prism workspace</p>
              <p className="text-xs text-indigo-800">
                Prism separates machine auth (<code>X-API-Key</code> for traces, datasets, evals)
                and human auth (<code>Bearer JWT</code> for user profile &amp; API key management).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!apiKey && (
                <button
                  type="button"
                  onClick={openSettings}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:bg-indigo-700"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Set X-API-Key
                </button>
              )}
              {!user && (
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3.5 py-2 text-xs font-medium text-indigo-900 hover:bg-indigo-50"
                >
                  Sign In (JWT)
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <Alert type="error" title="Could not load workspace metrics">
          {error}
        </Alert>
      )}

      {/* System + Workspace KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Recent Traces (max 25)</span>
            <Activity className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {apiKey ? traces.length : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {apiKey ? `${totalTokens.toLocaleString()} total tokens` : 'Set API key to inspect'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Tracked Cost &amp; Latency</span>
            <Coins className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {apiKey ? formatCost(totalCost) : '—'}
          </p>
          <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
            <Clock className="h-3 w-3" />
            Avg latency: {apiKey ? formatLatency(avgLatency) : '—'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Datasets &amp; Configs</span>
            <Database className="h-4 w-4 text-sky-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {apiKey ? `${datasets.length} / ${configs.length}` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {pricing.length} priced models in catalogue
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Latest Eval Score</span>
            <Play className="h-4 w-4 text-violet-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {latestRun ? formatScore(latestRun.aggregate_score) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {latestRun
              ? `${latestRun.model} · ${runs.length} run(s)`
              : apiKey
                ? 'No eval runs yet'
                : 'Set API key to view runs'}
          </p>
        </div>
      </div>

      {/* Quick Navigation Tiles */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            to: '/traces',
            title: 'Traces Explorer',
            desc: 'Filter, paginate, inspect prompts & ingest traces',
            icon: Activity,
          },
          {
            to: '/datasets',
            title: 'Golden Datasets',
            desc: 'Upload versioned JSONL sets with SHA-256 dedup',
            icon: Database,
          },
          {
            to: '/eval-configs',
            title: 'Evaluator Configs',
            desc: 'Combine heuristics & LLM-as-judge rubrics',
            icon: Sliders,
          },
          {
            to: '/compare',
            title: 'Compare & Regressions',
            desc: 'Side-by-side run diff with regression verdict',
            icon: GitCompare,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.to}
              to={card.to}
              className="group flex items-start justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-indigo-300 hover:shadow-xs"
            >
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 group-hover:text-indigo-700">
                  <Icon className="h-4 w-4 text-indigo-500" />
                  <span>{card.title}</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">{card.desc}</p>
              </div>
              <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-500" />
            </Link>
          );
        })}
      </div>

      {loading && <Spinner label="Loading workspace overview..." />}

      {/* Recent Activity Tables */}
      {!loading && apiKey && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Recent Traces */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Recent Traces</h2>
              <Link
                to="/traces"
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                View all →
              </Link>
            </div>
            {traces.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500">
                No traces ingested yet. Head to Traces to log your first trace.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {traces.slice(0, 6).map((t) => (
                  <div key={t.id} className="flex items-center justify-between px-5 py-3 text-xs">
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="purple">{t.feature}</Badge>
                        <span className="font-mono font-medium text-slate-800">{t.model}</span>
                      </div>
                      <p className="mt-1 truncate text-slate-500">{t.prompt}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono font-medium text-slate-900">
                        {formatCost(t.cost_usd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {t.total_tokens} tok · {formatLatency(t.latency_ms)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Eval Runs */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">Recent Evaluation Runs</h2>
              <Link
                to="/eval-runs"
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                View all →
              </Link>
            </div>
            {runs.length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-slate-500">
                No evaluation runs yet. Create a dataset + eval config and run an evaluation.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {runs.slice(0, 6).map((r) => (
                  <Link
                    key={r.id}
                    to={`/eval-runs/${r.id}`}
                    className="flex items-center justify-between px-5 py-3 text-xs transition hover:bg-slate-50"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <Badge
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
                        <span className="font-medium text-slate-900">{r.feature}</span>
                        <span className="font-mono text-slate-500">{r.model}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {r.row_count} rows ({r.error_count} err) · {formatDateTime(r.created_at)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-bold text-slate-900">
                        {formatScore(r.aggregate_score)}
                      </p>
                      <p className="text-[11px] text-slate-400">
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

      {/* System Health Footer Card */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            Liveness (<code>/health</code>):{' '}
            <strong className={backendHealthy ? 'text-emerald-700' : 'text-rose-600'}>
              {backendHealthy ? 'OK' : backendHealthy === false ? 'DOWN' : 'Checking'}
            </strong>
          </span>
          <span>
            Database Readiness (<code>/health/ready</code>):{' '}
            <strong className={dbReady ? 'text-emerald-700' : 'text-rose-600'}>
              {dbReady ? 'READY' : dbReady === false ? 'UNREADY' : 'Checking'}
            </strong>
          </span>
        </div>
        <Link
          to="/pricing"
          className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-700"
        >
          <DollarSign className="h-3.5 w-3.5" />
          View {pricing.length} Model Prices →
        </Link>
      </div>
    </div>
  );
};
