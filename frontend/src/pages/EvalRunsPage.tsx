import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { ChevronRight, GitCompare, Play, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import { Alert, ApiKeyGate, Badge, EmptyState, Modal, Spinner } from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  DatasetOut,
  DatasetVersionOut,
  EvalConfigOut,
  EvalRunOut,
  ModelPricingOut,
} from '../types/api';
import { formatCost, formatDateTime, formatLatency, formatScore, shortId } from '../utils/format';

export const EvalRunsPage: React.FC = () => {
  const navigate = useNavigate();
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { apiKey } = useWorkspace();

  const [runs, setRuns] = useState<EvalRunOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start Eval Run modal state
  const [startOpen, setStartOpen] = useState(false);
  const [datasets, setDatasets] = useState<DatasetOut[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [versions, setVersions] = useState<DatasetVersionOut[]>([]);
  const [datasetVersionId, setDatasetVersionId] = useState('');
  const [configs, setConfigs] = useState<EvalConfigOut[]>([]);
  const [evalConfigId, setEvalConfigId] = useState('');
  const [pricing, setPricing] = useState<ModelPricingOut[]>([]);

  const [feature, setFeature] = useState('sentiment-eval');
  const [model, setModel] = useState('gpt-4o-mini');
  const [promptVersion, setPromptVersion] = useState('v1');
  const [maxRows, setMaxRows] = useState('10');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const loadRuns = useCallback(async () => {
    if (!apiKey) return;
    setLoading(true);
    setError(null);
    try {
      const list = await api.listEvalRuns({ limit: 50 });
      setRuns(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load evaluation runs.');
    } finally {
      setLoading(false);
    }
  }, [apiKey]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const openStartModal = async () => {
    setStartError(null);
    setStartOpen(true);
    try {
      const [ds, cfgs, pr] = await Promise.all([
        api.listDatasets(),
        api.listEvalConfigs(),
        api.listPricing().catch(() => [] as ModelPricingOut[]),
      ]);
      setDatasets(ds);
      setConfigs(cfgs);
      setPricing(pr);
      if (cfgs.length > 0 && !evalConfigId) {
        setEvalConfigId(cfgs[0].id);
      }
      if (ds.length > 0) {
        const targetDs = selectedDatasetId && ds.some((d) => d.id === selectedDatasetId)
          ? selectedDatasetId
          : ds[0].id;
        setSelectedDatasetId(targetDs);
        const vers = await api.listDatasetVersions(targetDs);
        setVersions(vers);
        if (vers.length > 0) {
          setDatasetVersionId(vers[vers.length - 1].id);
        } else {
          setDatasetVersionId('');
        }
      }
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : 'Failed to load datasets/configs.');
    }
  };

  const handleDatasetChange = async (dsId: string) => {
    setSelectedDatasetId(dsId);
    setDatasetVersionId('');
    setVersions([]);
    if (!dsId) return;
    try {
      const vers = await api.listDatasetVersions(dsId);
      setVersions(vers);
      if (vers.length > 0) {
        setDatasetVersionId(vers[vers.length - 1].id);
      }
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : 'Failed to load versions.');
    }
  };

  const handleStartRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setStartError(null);
    setStarting(true);
    try {
      const created = await api.createEvalRun({
        dataset_version_id: datasetVersionId.trim(),
        eval_config_id: evalConfigId.trim(),
        feature: feature.trim(),
        model: model.trim(),
        prompt_version: promptVersion.trim() || null,
        max_rows: maxRows.trim() ? Number(maxRows) : null,
      });
      setStartOpen(false);
      await loadRuns();
      navigate(`/eval-runs/${created.id}`);
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : 'Evaluation run failed.');
    } finally {
      setStarting(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Evaluation Runs</h1>
          <p className="text-sm text-slate-500">
            Execute evaluation pipelines against golden datasets and inspect per-row scores.
          </p>
        </div>
        <ApiKeyGate title="Configure X-API-Key to manage eval runs" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Evaluation Runs</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Run an LLM against a dataset version, score every row, and track aggregate quality,
            cost, and latency.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {runs.length >= 2 && (
            <Link
              to={`/compare?run_a=${runs[1].id}&run_b=${runs[0].id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <GitCompare className="h-3.5 w-3.5" />
              Compare Latest Two
            </Link>
          )}
          <button
            type="button"
            onClick={() => void loadRuns()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void openStartModal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Play className="h-3.5 w-3.5" />
            Start Eval Run
          </button>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      {loading ? (
        <Spinner label="Loading eval runs…" />
      ) : runs.length === 0 ? (
        <EmptyState
          icon={<Play className="h-5 w-5" />}
          title="No evaluation runs yet"
          description="Select a dataset version and eval config to execute your first evaluation run."
          action={
            <button
              type="button"
              onClick={() => void openStartModal()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Play className="h-3.5 w-3.5" />
              Start Eval Run
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Run / Created</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Feature &amp; Model</th>
                  <th className="px-4 py-3 text-right">Rows / Errors</th>
                  <th className="px-4 py-3 text-right">Aggregate Score</th>
                  <th className="px-4 py-3 text-right">Total Cost</th>
                  <th className="px-4 py-3 text-right">Total Latency</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {runs.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => navigate(`/eval-runs/${r.id}`)}
                    className="cursor-pointer transition hover:bg-indigo-50/40"
                  >
                    <td className="whitespace-nowrap px-4 py-3">
                      <p className="font-mono font-semibold text-slate-900">{shortId(r.id, 10)}</p>
                      <p className="text-[11px] text-slate-400">{formatDateTime(r.created_at)}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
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
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-800">{r.feature}</span>
                        {r.prompt_version && (
                          <Badge variant="default">{r.prompt_version}</Badge>
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">{r.model}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono">
                      <span className="text-slate-800">{r.row_count}</span>
                      {r.error_count > 0 && (
                        <span className="ml-1.5 text-rose-600">({r.error_count} err)</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-indigo-600"
                            style={{ width: `${Math.round((r.aggregate_score ?? 0) * 100)}%` }}
                          />
                        </div>
                        <span className="font-mono font-bold text-slate-900">
                          {formatScore(r.aggregate_score)}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-700">
                      {formatCost(r.total_cost_usd)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-700">
                      {formatLatency(r.total_latency_ms)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-slate-400">
                      <ChevronRight className="inline h-4 w-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Start Eval Run Modal */}
      <Modal
        open={startOpen}
        onClose={() => !starting && setStartOpen(false)}
        title="Start Evaluation Run"
        subtitle="POST /v1/evals/runs — executes synchronously against the configured LLM provider (OpenAI / Gemini) and logs traces."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleStartRun} className="space-y-4">
          {startError && <Alert type="error">{startError}</Alert>}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Dataset</label>
              <select
                value={selectedDatasetId}
                onChange={(e) => void handleDatasetChange(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              >
                {datasets.length === 0 && <option value="">No datasets available</option>}
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Dataset Version *
              </label>
              <select
                required
                value={datasetVersionId}
                onChange={(e) => setDatasetVersionId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              >
                {versions.length === 0 && <option value="">No versions uploaded</option>}
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version_number} ({v.row_count} rows)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Eval Config *</label>
            <select
              required
              value={evalConfigId}
              onChange={(e) => setEvalConfigId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
            >
              {configs.length === 0 && <option value="">No eval configs available</option>}
              {configs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.evaluators.map((ev) => ev.name).join(', ')})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Feature *</label>
              <input
                type="text"
                required
                value={feature}
                onChange={(e) => setFeature(e.target.value)}
                placeholder="sentiment-eval"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Model *</label>
              <input
                type="text"
                required
                list="prism-model-options"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gpt-4o-mini or gemini-3.8-flash"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none"
              />
              <datalist id="prism-model-options">
                {pricing.map((p) => (
                  <option key={`${p.provider}-${p.model}`} value={p.model} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Prompt Version</label>
              <input
                type="text"
                value={promptVersion}
                onChange={(e) => setPromptVersion(e.target.value)}
                placeholder="v1"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Max Rows (optional)
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={maxRows}
                onChange={(e) => setMaxRows(e.target.value)}
                placeholder="All rows"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <Alert type="warning">
            This endpoint executes LLM calls synchronously for up to <code>max_rows</code> rows.
            Ensure your backend <code>.env</code> has a valid <code>OPENAI_API_KEY</code> or{' '}
            <code>GEMINI_API_KEY</code> matching <code>LLM_PROVIDER</code>.
          </Alert>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={starting}
              onClick={() => setStartOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={starting || !datasetVersionId || !evalConfigId}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {starting ? 'Running Evaluation…' : 'Execute Run'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
