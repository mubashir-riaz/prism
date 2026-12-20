import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  GitCompare,
  ShieldAlert,
} from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import { Alert, ApiKeyGate, Badge, EmptyState, Spinner } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type { CompareOut, EvalRunOut } from '../types/api';
import {
  formatCost,
  formatDateTime,
  formatLatency,
  formatScore,
  formatSignedDelta,
  formatSignedPct,
  shortId,
} from '../utils/format';

export const ComparePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { apiKey } = useWorkspace();

  const [runs, setRuns] = useState<EvalRunOut[]>([]);
  const [runA, setRunA] = useState(searchParams.get('run_a') || '');
  const [runB, setRunB] = useState(searchParams.get('run_b') || '');

  const [loadingRuns, setLoadingRuns] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [result, setResult] = useState<CompareOut | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!apiKey) return;
    setLoadingRuns(true);
    api
      .listEvalRuns({ limit: 50 })
      .then((list) => {
        setRuns(list);
        if (!runA && !runB && list.length >= 2) {
          setRunA(list[1].id);
          setRunB(list[0].id);
        }
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Failed to load eval runs.');
      })
      .finally(() => setLoadingRuns(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  const executeCompare = useCallback(
    async (a: string, b: string) => {
      if (!apiKey || !a || !b) return;
      setComparing(true);
      setError(null);
      try {
        const res = await api.compareEvalRuns(a, b);
        setResult(res);
        setSearchParams({ run_a: a, run_b: b }, { replace: true });
      } catch (err) {
        setResult(null);
        setError(err instanceof ApiError ? err.message : 'Comparison failed.');
      } finally {
        setComparing(false);
      }
    },
    [apiKey, setSearchParams],
  );

  useEffect(() => {
    if (apiKey && runA && runB) {
      void executeCompare(runA, runB);
    }
  }, [apiKey, runA, runB, executeCompare]);

  const handleSwap = () => {
    const prevA = runA;
    setRunA(runB);
    setRunB(prevA);
  };

  if (!apiKey) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Compare Runs</h1>
          <p className="text-sm text-slate-500">
            Side-by-side comparison and automated regression detection between two eval runs.
          </p>
        </div>
        <ApiKeyGate title="Configure X-API-Key to compare eval runs" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Compare Runs &amp; Regression Detection
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Compare a baseline run (Run A) against a candidate run (Run B) for score, cost, latency,
          and error regressions.
        </p>
      </div>

      {/* Selector Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
        {loadingRuns ? (
          <Spinner label="Loading runs…" />
        ) : runs.length < 2 ? (
          <EmptyState
            icon={<GitCompare className="h-5 w-5" />}
            title="Need at least 2 evaluation runs to compare"
            description="Run at least two evaluations from the Eval Runs page (for example, comparing two models or two prompt versions) to inspect diffs and regressions."
          />
        ) : (
          <div className="grid grid-cols-1 items-end gap-3 lg:grid-cols-11">
            <div className="lg:col-span-5">
              <label className="block text-xs font-semibold text-slate-700">
                Baseline (Run A)
              </label>
              <select
                value={runA}
                onChange={(e) => setRunA(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Select baseline run…</option>
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {shortId(r.id, 8)} · {r.feature} · {r.model}{' '}
                    {r.prompt_version ? `(${r.prompt_version})` : ''} ·{' '}
                    {formatScore(r.aggregate_score)} · {formatDateTime(r.created_at)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-center lg:col-span-1">
              <button
                type="button"
                onClick={handleSwap}
                title="Swap baseline and candidate"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
            </div>

            <div className="lg:col-span-5">
              <label className="block text-xs font-semibold text-slate-700">
                Candidate (Run B)
              </label>
              <select
                value={runB}
                onChange={(e) => setRunB(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Select candidate run…</option>
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {shortId(r.id, 8)} · {r.feature} · {r.model}{' '}
                    {r.prompt_version ? `(${r.prompt_version})` : ''} ·{' '}
                    {formatScore(r.aggregate_score)} · {formatDateTime(r.created_at)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {error && <Alert type="error">{error}</Alert>}
      {comparing && <Spinner label="Computing comparison & regression verdict…" />}

      {result && !comparing && (
        <div className="space-y-5">
          {/* Regression Verdict Banner */}
          <div
            className={`flex flex-wrap items-start justify-between gap-4 rounded-xl border p-5 ${
              result.regression
                ? 'border-rose-300 bg-rose-50 text-rose-950'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950'
            }`}
          >
            <div className="flex items-start gap-3">
              {result.regression ? (
                <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              )}
              <div>
                <h2 className="text-base font-bold">
                  {result.regression ? 'Regression Detected' : 'No Regression Detected — Pass'}
                </h2>
                <p className="mt-0.5 text-xs opacity-90">
                  {result.regression
                    ? 'Candidate Run B crossed one or more regression thresholds relative to Baseline Run A.'
                    : 'Candidate Run B stayed within acceptable score, cost, latency, and error thresholds.'}
                </p>
                {result.regression_reasons.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {result.regression_reasons.map((reason) => (
                      <Badge key={reason} variant="danger">
                        {reason}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Warnings */}
          {result.warnings.length > 0 && (
            <Alert type="warning" title="Comparison Caveats">
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Not strictly apples-to-apples:</span>
                {result.warnings.map((w) => (
                  <Badge key={w} variant="warning">
                    {w}
                  </Badge>
                ))}
              </div>
            </Alert>
          )}

          {/* Top-level Delta Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Aggregate Score Δ</p>
              <p
                className={`mt-1.5 font-mono text-xl font-bold ${
                  (result.aggregate.delta ?? 0) < 0
                    ? 'text-rose-600'
                    : (result.aggregate.delta ?? 0) > 0
                      ? 'text-emerald-600'
                      : 'text-slate-900'
                }`}
              >
                {formatSignedDelta(result.aggregate.delta, 3)}{' '}
                <span className="text-xs font-medium">
                  ({formatSignedPct(result.aggregate.delta_pct)})
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {formatScore(result.aggregate.run_a)} → {formatScore(result.aggregate.run_b)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Cost Δ</p>
              <p
                className={`mt-1.5 font-mono text-xl font-bold ${
                  Number(result.cost.delta ?? 0) > 0
                    ? 'text-rose-600'
                    : Number(result.cost.delta ?? 0) < 0
                      ? 'text-emerald-600'
                      : 'text-slate-900'
                }`}
              >
                {result.cost.delta !== null
                  ? `${Number(result.cost.delta) > 0 ? '+' : ''}${formatCost(result.cost.delta)}`
                  : '—'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {formatCost(result.cost.run_a)} → {formatCost(result.cost.run_b)} (
                {formatSignedPct(result.cost.delta_pct)})
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Latency Δ</p>
              <p
                className={`mt-1.5 font-mono text-xl font-bold ${
                  (result.latency.delta ?? 0) > 0
                    ? 'text-rose-600'
                    : (result.latency.delta ?? 0) < 0
                      ? 'text-emerald-600'
                      : 'text-slate-900'
                }`}
              >
                {result.latency.delta !== null
                  ? `${result.latency.delta > 0 ? '+' : ''}${result.latency.delta} ms`
                  : '—'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {formatLatency(result.latency.run_a)} → {formatLatency(result.latency.run_b)} (
                {formatSignedPct(result.latency.delta_pct)})
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Error Count Δ</p>
              <p
                className={`mt-1.5 font-mono text-xl font-bold ${
                  result.error_count_delta > 0
                    ? 'text-rose-600'
                    : result.error_count_delta < 0
                      ? 'text-emerald-600'
                      : 'text-slate-900'
                }`}
              >
                {result.error_count_delta > 0
                  ? `+${result.error_count_delta}`
                  : result.error_count_delta}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {result.run_a.error_count} → {result.run_b.error_count} errors
              </p>
            </div>
          </div>

          {/* Per-Evaluator Breakdown */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-200 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
              Per-Evaluator Score Breakdown
            </div>
            {result.per_evaluator.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-slate-500">
                No per-evaluator scores recorded for these runs.
              </p>
            ) : (
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Evaluator</th>
                    <th className="px-5 py-3 text-right">Baseline (Run A)</th>
                    <th className="px-5 py-3 text-right">Candidate (Run B)</th>
                    <th className="px-5 py-3 text-right">Delta</th>
                    <th className="px-5 py-3 text-right">Delta %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.per_evaluator.map((ev) => (
                    <tr key={ev.name}>
                      <td className="px-5 py-3 font-mono font-semibold text-slate-900">
                        {ev.name}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-slate-700">
                        {formatScore(ev.run_a)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-slate-900">
                        {formatScore(ev.run_b)}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-mono font-bold ${
                          (ev.delta ?? 0) < 0
                            ? 'text-rose-600'
                            : (ev.delta ?? 0) > 0
                              ? 'text-emerald-600'
                              : 'text-slate-600'
                        }`}
                      >
                        {formatSignedDelta(ev.delta, 3)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-slate-500">
                        {formatSignedPct(ev.delta_pct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Side-by-side Run Metadata */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              { label: 'Baseline (Run A)', run: result.run_a },
              { label: 'Candidate (Run B)', run: result.run_b },
            ].map(({ label, run }) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-2xs"
              >
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="font-bold text-slate-900">{label}</h3>
                  <Badge variant={run.status === 'completed' ? 'success' : 'warning'}>
                    {run.status}
                  </Badge>
                </div>
                <dl className="grid grid-cols-2 gap-y-1.5 text-[11px]">
                  <dt className="text-slate-500">Run ID</dt>
                  <dd className="font-mono text-slate-800">{shortId(run.run_id, 14)}</dd>
                  <dt className="text-slate-500">Feature</dt>
                  <dd className="font-medium text-slate-800">{run.feature}</dd>
                  <dt className="text-slate-500">Model</dt>
                  <dd className="font-mono text-slate-800">{run.model}</dd>
                  <dt className="text-slate-500">Prompt Version</dt>
                  <dd className="font-mono text-slate-800">{run.prompt_version || '—'}</dd>
                  <dt className="text-slate-500">Rows / Errors</dt>
                  <dd className="font-mono text-slate-800">
                    {run.row_count} / {run.error_count}
                  </dd>
                </dl>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
