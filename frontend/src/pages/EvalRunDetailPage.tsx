import React, { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, GitCompare } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import { Alert, ApiKeyGate, Badge, CopyButton, Spinner } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type { EvalRunDetail } from '../types/api';
import { formatCost, formatDateTime, formatLatency, formatScore } from '../utils/format';

export const EvalRunDetailPage: React.FC = () => {
  const { runId } = useParams<{ runId: string }>();
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { apiKey } = useWorkspace();

  const [detail, setDetail] = useState<EvalRunDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    return <ApiKeyGate title="Configure X-API-Key to view run details" onConfigure={openSettings} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/eval-runs"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </Link>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Evaluation Run Detail</h1>
            {runId && (
              <div className="mt-0.5 flex items-center gap-2">
                <code className="text-xs text-slate-500">{runId}</code>
                <CopyButton value={runId} />
              </div>
            )}
          </div>
        </div>

        {detail && (
          <Link
            to={`/compare?run_a=${detail.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <GitCompare className="h-3.5 w-3.5" />
            Compare Against Another Run
          </Link>
        )}
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {loading && <Spinner label="Loading evaluation run results…" />}

      {detail && (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Status</p>
              <div className="mt-1.5">
                <Badge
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
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Aggregate Score</p>
              <p className="mt-1 text-xl font-bold text-indigo-700">
                {formatScore(detail.aggregate_score)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Rows / Errors</p>
              <p className="mt-1 font-mono text-base font-bold text-slate-900">
                {detail.row_count}{' '}
                <span className={detail.error_count > 0 ? 'text-rose-600' : 'text-slate-400'}>
                  / {detail.error_count}
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Total Cost</p>
              <p className="mt-1 font-mono text-base font-bold text-slate-900">
                {formatCost(detail.total_cost_usd)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Total Latency</p>
              <p className="mt-1 font-mono text-base font-bold text-slate-900">
                {formatLatency(detail.total_latency_ms)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-slate-500">Model</p>
              <p className="mt-1 truncate font-mono text-xs font-bold text-slate-900">
                {detail.model}
              </p>
              <p className="text-[11px] text-slate-400">
                {detail.feature} {detail.prompt_version ? `· ${detail.prompt_version}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <span>
              Created: <strong>{formatDateTime(detail.created_at)}</strong>
            </span>
            <span>
              Completed: <strong>{formatDateTime(detail.completed_at)}</strong>
            </span>
            <span>
              Dataset Version: <code>{detail.dataset_version_id}</code>
            </span>
            <span>
              Eval Config: <code>{detail.eval_config_id}</code>
            </span>
          </div>

          {detail.results_truncated && (
            <Alert type="info">
              Showing the first {detail.results_preview.length} rows of {detail.row_count} total
              evaluated rows.
            </Alert>
          )}

          {/* Per-row results */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-200 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
              Per-Row Evaluation Results ({detail.results_preview.length})
            </div>
            <div className="divide-y divide-slate-200">
              {detail.results_preview.map((row) => (
                <div key={row.row_index} className="space-y-3 p-5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="default">Row #{row.row_index + 1}</Badge>
                      {row.error ? (
                        <Badge variant="danger">Error</Badge>
                      ) : (
                        <Badge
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
                    <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500">
                      <span>{formatCost(row.cost_usd)}</span>
                      <span>{formatLatency(row.latency_ms)}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Input
                      </p>
                      <p className="whitespace-pre-wrap text-slate-800">{row.input}</p>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                        Expected
                      </p>
                      <p className="whitespace-pre-wrap font-mono text-emerald-950">
                        {row.expected}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3">
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        Actual Output
                      </p>
                      {row.error ? (
                        <p className="whitespace-pre-wrap font-mono text-rose-700">{row.error}</p>
                      ) : (
                        <p className="whitespace-pre-wrap text-slate-900">{row.actual ?? '—'}</p>
                      )}
                    </div>
                  </div>

                  {row.scores.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {row.scores.map((s, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-800">{s.name}</span>
                            <Badge variant={s.value >= 0.8 ? 'success' : s.value >= 0.5 ? 'warning' : 'danger'}>
                              {s.value.toFixed(2)}
                            </Badge>
                          </div>
                          {s.rationale && (
                            <p className="mt-1 max-w-lg text-[11px] text-slate-600">{s.rationale}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
