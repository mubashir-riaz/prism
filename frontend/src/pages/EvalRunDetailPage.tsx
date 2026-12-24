import React, { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, GitCompare } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import { Alert, ApiKeyGate, Badge, CopyButton, Spinner } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type { EvalRunDetail } from '../types/api';
import { formatCost, formatDateTime, formatLatency, formatScore, shortId } from '../utils/format';

export const EvalRunDetailPage: React.FC = () => {
  const { runId } = useParams<{ runId: string }>();
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { apiKey } = useWorkspace();

  const [detail, setDetail] = useState<EvalRunDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowFilter, setRowFilter] = useState<'all' | 'errors'>('all');

  useEffect(() => {
    if (!apiKey || !runId) return;
    setLoading(true);
    setError(null);
    api
      .getEvalRun(runId)
      .then(setDetail)
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Failed to load eval run details.');
      })
      .finally(() => setLoading(false));
  }, [apiKey, runId]);

  if (!apiKey) {
    return <ApiKeyGate title="Connect your API Key to view Run Detail" onConfigure={openSettings} />;
  }

  const visibleRows = detail
    ? rowFilter === 'errors'
      ? detail.results_preview.filter((r) => Boolean(r.error))
      : detail.results_preview
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Link to="/eval-runs" className="prism-btn-secondary py-2 text-xs">
            <ArrowLeft className="h-4 w-4" />
            All Runs
          </Link>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Evaluation Run Detail
            </h1>
            {runId && (
              <div className="mt-0.5 flex items-center gap-2">
                <code className="text-xs text-slate-500 dark:text-slate-400">{runId}</code>
                <CopyButton value={runId} />
              </div>
            )}
          </div>
        </div>

        {detail && (
          <Link to={`/compare?run_a=${detail.id}`} className="prism-btn-primary">
            <GitCompare className="h-4 w-4" />
            Compare Against Another Run
          </Link>
        )}
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {loading && <Spinner label="Loading evaluation run results…" />}

      {detail && (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="prism-card p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Status</p>
              <div className="mt-2">
                <Badge
                  dot
                  variant={
                    detail.status === 'completed'
                      ? 'success'
                      : detail.status === 'failed'
                        ? 'danger'
                        : 'warning'
                  }
                >
                  {detail.status}
                </Badge>
              </div>
            </div>
            <div className="prism-card p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Aggregate Score
              </p>
              <p className="mt-1.5 font-[var(--font-display)] text-2xl font-bold text-indigo-700 tabular-nums dark:text-indigo-400">
                {formatScore(detail.aggregate_score)}
              </p>
            </div>
            <div className="prism-card p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Rows / Errors</p>
              <p className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                {detail.row_count}{' '}
                <span
                  className={
                    detail.error_count > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-400 dark:text-slate-500'
                  }
                >
                  / {detail.error_count}
                </span>
              </p>
            </div>
            <div className="prism-card p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Cost</p>
              <p className="mt-1.5 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-white">
                {formatCost(detail.total_cost_usd)}
              </p>
            </div>
            <div className="prism-card p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Latency
              </p>
              <p className="mt-1.5 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-white">
                {formatLatency(detail.total_latency_ms)}
              </p>
            </div>
            <div className="prism-card p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Model</p>
              <p className="mt-1.5 truncate font-mono text-xs font-bold text-slate-900 dark:text-white">
                {detail.model}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-400 dark:text-slate-500">
                {detail.feature} {detail.prompt_version ? `· ${detail.prompt_version}` : ''}
              </p>
            </div>
          </div>

          <div className="prism-card flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3.5 text-xs text-slate-600 dark:text-slate-400">
            <span>
              Created:{' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {formatDateTime(detail.created_at)}
              </strong>
            </span>
            <span>
              Completed:{' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {formatDateTime(detail.completed_at)}
              </strong>
            </span>
            <span>
              Dataset Version: <code>{shortId(detail.dataset_version_id, 12)}</code>
            </span>
            <span>
              Eval Config: <code>{shortId(detail.eval_config_id, 12)}</code>
            </span>
          </div>

          {detail.results_truncated && (
            <Alert type="info">
              Showing the first {detail.results_preview.length} rows of {detail.row_count} total
              evaluated rows.
            </Alert>
          )}

          {/* Per-Row Results */}
          <div className="prism-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/70">
              <h2 className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-300">
                Per-Row Evaluation Results ({visibleRows.length})
              </h2>
              <div className="flex rounded-xl bg-slate-200/70 p-0.5 text-xs font-semibold dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setRowFilter('all')}
                  className={`rounded-lg px-3 py-1 transition ${
                    rowFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All ({detail.results_preview.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRowFilter('errors')}
                  className={`rounded-lg px-3 py-1 transition ${
                    rowFilter === 'errors'
                      ? 'bg-white text-rose-700 shadow-2xs dark:bg-slate-700 dark:text-rose-400'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Errors ({detail.error_count})
                </button>
              </div>
            </div>

            {visibleRows.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No rows match this filter.
              </p>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {visibleRows.map((row) => (
                  <div key={row.row_index} className="space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Badge variant="default">Row #{row.row_index + 1}</Badge>
                        {row.error ? (
                          <Badge dot variant="danger">
                            Error
                          </Badge>
                        ) : (
                          <Badge
                            dot
                            variant={
                              (row.row_score ?? 0) >= 0.8
                                ? 'success'
                                : (row.row_score ?? 0) >= 0.5
                                  ? 'warning'
                                  : 'danger'
                            }
                          >
                            Score: {formatScore(row.row_score)}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-3 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        <span>{formatCost(row.cost_usd)}</span>
                        <span>·</span>
                        <span>{formatLatency(row.latency_ms)}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/70">
                        <p className="mb-1.5 text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                          Input
                        </p>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                          {row.input}
                        </p>
                      </div>
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                        <p className="mb-1.5 text-[11px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-400">
                          Expected
                        </p>
                        <p className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-emerald-950 dark:text-emerald-200">
                          {row.expected}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
                        <p className="mb-1.5 text-[11px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                          Actual Output
                        </p>
                        {row.error ? (
                          <p className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-rose-700 dark:text-rose-400">
                            {row.error}
                          </p>
                        ) : (
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                            {row.actual ?? '—'}
                          </p>
                        )}
                      </div>
                    </div>

                    {row.scores.length > 0 && (
                      <div className="flex flex-wrap gap-2.5">
                        {row.scores.map((s, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/70"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                {s.name}
                              </span>
                              <Badge
                                variant={
                                  s.value >= 0.8
                                    ? 'success'
                                    : s.value >= 0.5
                                      ? 'warning'
                                      : 'danger'
                                }
                              >
                                {s.value.toFixed(2)}
                              </Badge>
                            </div>
                            {s.rationale && (
                              <p className="mt-1.5 max-w-xl leading-relaxed text-slate-600 dark:text-slate-400">
                                {s.rationale}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
