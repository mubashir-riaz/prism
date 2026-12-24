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
import { Alert, ApiKeyGate, Badge, EmptyState, PageHeader, Spinner } from '../components/ui';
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
      <div className="space-y-6">
        <PageHeader
          title="Compare Runs"
          description="Side-by-side comparison and automated regression detection between two evaluation runs."
        />
        <ApiKeyGate title="Connect your API Key to compare Eval Runs" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compare Runs"
        description="Compare a Baseline run (Run A) against a Candidate run (Run B) to catch quality, cost, latency, or error regressions."
      />

      {/* Run Pickers */}
      <div className="prism-card p-5">
        {loadingRuns ? (
          <Spinner label="Loading evaluation runs…" />
        ) : runs.length < 2 ? (
          <EmptyState
            icon={<GitCompare className="h-5 w-5" />}
            title="Need at least 2 evaluation runs to compare"
            description="Run at least two evaluations from the Eval Runs page (for example, comparing two models or two prompt versions) to inspect diffs and regressions."
          />
        ) : (
          <div className="grid grid-cols-1 items-end gap-3.5 lg:grid-cols-11">
            <div className="lg:col-span-5">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Baseline (Run A)
              </label>
              <select
                value={runA}
                onChange={(e) => setRunA(e.target.value)}
                className="prism-select text-xs"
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
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-300"
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
            </div>

            <div className="lg:col-span-5">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Candidate (Run B)
              </label>
              <select
                value={runB}
                onChange={(e) => setRunB(e.target.value)}
                className="prism-select text-xs"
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
        <div className="space-y-6">
          {/* Verdict Banner */}
          <div
            className={`rounded-2xl border p-6 shadow-xs ${
              result.regression
                ? 'border-rose-200 bg-gradient-to-r from-rose-50 via-rose-50/70 to-white text-rose-950 dark:border-rose-500/30 dark:from-rose-500/15 dark:via-rose-500/5 dark:to-[#111827] dark:text-rose-100'
                : 'border-emerald-200 bg-gradient-to-r from-emerald-50 via-emerald-50/70 to-white text-emerald-950 dark:border-emerald-500/30 dark:from-emerald-500/15 dark:via-emerald-500/5 dark:to-[#111827] dark:text-emerald-100'
            }`}
          >
            <div className="flex items-start gap-4">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                  result.regression
                    ? 'bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400'
                    : 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400'
                }`}
              >
                {result.regression ? (
                  <ShieldAlert className="h-6 w-6" />
                ) : (
                  <CheckCircle2 className="h-6 w-6" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold">
                  {result.regression ? 'Regression Detected' : 'Passed — No Regression Detected'}
                </h2>
                <p className="mt-1 text-sm opacity-90">
                  {result.regression
                    ? 'Candidate Run B crossed one or more quality, cost, latency, or error thresholds compared to Baseline Run A.'
                    : 'Candidate Run B stayed within all configured quality, cost, latency, and error thresholds.'}
                </p>
                {result.regression_reasons.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {result.regression_reasons.map((reason) => (
                      <Badge key={reason} dot variant="danger">
                        {reason}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {result.warnings.length > 0 && (
            <Alert type="warning" title="Comparison Caveats">
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Runs differ in configuration:</span>
                {result.warnings.map((w) => (
                  <Badge key={w} variant="warning">
                    {w}
                  </Badge>
                ))}
              </div>
            </Alert>
          )}

          {/* Metric Delta Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="prism-card p-5 tabular-nums">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Aggregate Score Δ
              </p>
              <p
                className={`mt-2 font-mono text-2xl font-bold ${
                  (result.aggregate.delta ?? 0) < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : (result.aggregate.delta ?? 0) > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                }`}
              >
                {formatSignedDelta(result.aggregate.delta, 3)}
                <span className="ml-1.5 text-xs font-semibold">
                  ({formatSignedPct(result.aggregate.delta_pct)})
                </span>
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {formatScore(result.aggregate.run_a)} → {formatScore(result.aggregate.run_b)}
              </p>
            </div>

            <div className="prism-card p-5 tabular-nums">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Total Cost Δ
              </p>
              <p
                className={`mt-2 font-mono text-2xl font-bold ${
                  Number(result.cost.delta ?? 0) > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : Number(result.cost.delta ?? 0) < 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                }`}
              >
                {result.cost.delta !== null
                  ? `${Number(result.cost.delta) > 0 ? '+' : ''}${formatCost(result.cost.delta)}`
                  : '—'}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {formatCost(result.cost.run_a)} → {formatCost(result.cost.run_b)} (
                {formatSignedPct(result.cost.delta_pct)})
              </p>
            </div>

            <div className="prism-card p-5 tabular-nums">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Total Latency Δ
              </p>
              <p
                className={`mt-2 font-mono text-2xl font-bold ${
                  (result.latency.delta ?? 0) > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : (result.latency.delta ?? 0) < 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                }`}
              >
                {result.latency.delta !== null
                  ? `${result.latency.delta > 0 ? '+' : ''}${result.latency.delta} ms`
                  : '—'}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {formatLatency(result.latency.run_a)} → {formatLatency(result.latency.run_b)} (
                {formatSignedPct(result.latency.delta_pct)})
              </p>
            </div>

            <div className="prism-card p-5 tabular-nums">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Error Count Δ
              </p>
              <p
                className={`mt-2 font-mono text-2xl font-bold ${
                  result.error_count_delta > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : result.error_count_delta < 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                }`}
              >
                {result.error_count_delta > 0
                  ? `+${result.error_count_delta}`
                  : result.error_count_delta}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                {result.run_a.error_count} → {result.run_b.error_count} errors
              </p>
            </div>
          </div>

          {/* Per-Evaluator Breakdown */}
          <div className="prism-card overflow-hidden">
            <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3.5 text-xs font-bold tracking-wide text-slate-700 uppercase dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
              Per-Evaluator Score Breakdown
            </div>
            {result.per_evaluator.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No per-evaluator scores recorded for these runs.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm dark:divide-slate-800">
                  <thead className="bg-slate-50/80 text-xs font-semibold text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3.5">Evaluator</th>
                      <th className="px-5 py-3.5 text-right">Baseline (Run A)</th>
                      <th className="px-5 py-3.5 text-right">Candidate (Run B)</th>
                      <th className="px-5 py-3.5 text-right">Delta</th>
                      <th className="px-5 py-3.5 text-right">Change %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                    {result.per_evaluator.map((ev) => (
                      <tr key={ev.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {ev.name}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-600 dark:text-slate-400">
                          {formatScore(ev.run_a)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {formatScore(ev.run_b)}
                        </td>
                        <td
                          className={`px-5 py-3.5 text-right font-mono text-xs font-bold ${
                            (ev.delta ?? 0) < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : (ev.delta ?? 0) > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {formatSignedDelta(ev.delta, 3)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-500 dark:text-slate-400">
                          {formatSignedPct(ev.delta_pct)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Side-by-side Run Metadata */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[
              { label: 'Baseline (Run A)', run: result.run_a },
              { label: 'Candidate (Run B)', run: result.run_b },
            ].map(({ label, run }) => (
              <div key={label} className="prism-card p-5 text-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="font-bold text-slate-900 dark:text-white">{label}</h3>
                  <Badge dot variant={run.status === 'completed' ? 'success' : 'warning'}>
                    {run.status}
                  </Badge>
                </div>
                <dl className="grid grid-cols-2 gap-y-2 text-xs">
                  <dt className="text-slate-500 dark:text-slate-400">Run ID</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200">
                    {shortId(run.run_id, 14)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Feature</dt>
                  <dd className="font-semibold text-slate-800 dark:text-slate-200">
                    {run.feature}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Model</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200">{run.model}</dd>
                  <dt className="text-slate-500 dark:text-slate-400">Prompt Version</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200">
                    {run.prompt_version || '—'}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Rows / Errors</dt>
                  <dd className="font-mono text-slate-800 dark:text-slate-200">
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
