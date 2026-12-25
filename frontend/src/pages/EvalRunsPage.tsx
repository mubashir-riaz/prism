import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { ChevronRight, GitCompare, Play, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import {
  Alert,
  ApiKeyGate,
  Badge,
  EmptyState,
  Modal,
  PageHeader,
  Spinner,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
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
  const { toast } = useToast();
  const { apiKey } = useWorkspace();

  const [runs, setRuns] = useState<EvalRunOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [startOpen, setStartOpen] = useState(false);
  const [datasets, setDatasets] = useState<DatasetOut[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [versions, setVersions] = useState<DatasetVersionOut[]>([]);
  const [datasetVersionId, setDatasetVersionId] = useState('');
  const [configs, setConfigs] = useState<EvalConfigOut[]>([]);
  const [evalConfigId, setEvalConfigId] = useState('');
  const [pricing, setPricing] = useState<ModelPricingOut[]>([]);

  const [feature, setFeature] = useState('sentiment-eval');
  const [model, setModel] = useState('gemini-4-hydrogen');
  const [promptVersion, setPromptVersion] = useState('v1');
  const [maxRows, setMaxRows] = useState('5');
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
        const targetDs =
          selectedDatasetId && ds.some((d) => d.id === selectedDatasetId)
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
      toast(`Evaluation run ${created.status}`, created.status === 'completed' ? 'success' : 'error');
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
      <div className="space-y-6">
        <PageHeader
          title="Evaluation Runs"
          description="Execute models against your golden datasets and score every row automatically."
        />
        <ApiKeyGate title="Connect your API Key to run Evaluations" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evaluation Runs"
        description="Run any OpenAI or Gemini model against a dataset version, grade every answer, and track cost & latency."
        badge={runs.length > 0 ? <Badge variant="default">{runs.length} runs</Badge> : undefined}
        actions={
          <>
            {runs.length >= 2 && (
              <Link
                to={`/compare?run_a=${runs[1].id}&run_b=${runs[0].id}`}
                className="prism-btn-secondary"
              >
                <GitCompare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Compare Latest Two
              </Link>
            )}
            <button
              type="button"
              onClick={() => void loadRuns()}
              disabled={loading}
              className="prism-btn-secondary"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void openStartModal()}
              className="prism-btn-primary"
            >
              <Play className="h-4 w-4" />
              Start Eval Run
            </button>
          </>
        }
      />

      {error && <Alert type="error">{error}</Alert>}

      {loading ? (
        <Spinner label="Loading evaluation runs…" />
      ) : runs.length === 0 ? (
        <EmptyState
          icon={<Play className="h-5 w-5" />}
          title="No evaluation runs yet"
          description="Pick a dataset version, choose an eval config, and run your model to get numeric quality scores."
          action={
            <button
              type="button"
              onClick={() => void openStartModal()}
              className="prism-btn-primary"
            >
              <Play className="h-4 w-4" />
              Start First Eval Run
            </button>
          }
        />
      ) : (
        <div className="prism-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm dark:divide-slate-800">
              <thead className="bg-slate-50/90 text-xs font-semibold text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Run &amp; Time</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Feature &amp; Model</th>
                  <th className="px-5 py-3.5 text-right">Rows</th>
                  <th className="px-5 py-3.5 text-right">Aggregate Score</th>
                  <th className="px-5 py-3.5 text-right">Cost</th>
                  <th className="px-5 py-3.5 text-right">Latency</th>
                  <th className="px-4 py-3.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {runs.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => navigate(`/eval-runs/${r.id}`)}
                    className="cursor-pointer transition hover:bg-indigo-50/40 dark:hover:bg-indigo-500/10"
                  >
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {shortId(r.id, 10)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                        {formatDateTime(r.created_at)}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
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
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {r.feature}
                        </span>
                        {r.prompt_version && <Badge variant="default">{r.prompt_version}</Badge>}
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {r.model}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right font-mono text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {r.row_count}
                      </span>
                      {r.error_count > 0 && (
                        <span className="ml-1.5 font-semibold text-rose-600 dark:text-rose-400">
                          ({r.error_count} err)
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2.5">
                        <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full ${
                              (r.aggregate_score ?? 0) >= 0.8
                                ? 'bg-emerald-500'
                                : (r.aggregate_score ?? 0) >= 0.5
                                  ? 'bg-indigo-500'
                                  : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.round((r.aggregate_score ?? 0) * 100)}%` }}
                          />
                        </div>
                        <span className="w-12 font-mono text-xs font-bold text-slate-900 dark:text-white">
                          {formatScore(r.aggregate_score)}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                      {formatCost(r.total_cost_usd)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                      {formatLatency(r.total_latency_ms)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right text-slate-400">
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
        subtitle="Runs synchronously against the selected model and logs every call to Traces."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleStartRun} className="space-y-4">
          {startError && <Alert type="error">{startError}</Alert>}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Dataset
              </label>
              <select
                value={selectedDatasetId}
                onChange={(e) => void handleDatasetChange(e.target.value)}
                className="prism-select text-sm"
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
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Dataset Version *
              </label>
              <select
                required
                value={datasetVersionId}
                onChange={(e) => setDatasetVersionId(e.target.value)}
                className="prism-select text-sm"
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
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Eval Config *
            </label>
            <select
              required
              value={evalConfigId}
              onChange={(e) => setEvalConfigId(e.target.value)}
              className="prism-select text-sm"
            >
              {configs.length === 0 && <option value="">No eval configs available</option>}
              {configs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.evaluators.map((ev) => ev.name).join(', ')})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Feature Label *
              </label>
              <input
                type="text"
                required
                value={feature}
                onChange={(e) => setFeature(e.target.value)}
                placeholder="sentiment-eval"
                className="prism-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Model *
              </label>
              <input
                type="text"
                required
                list="prism-model-options"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gemini-4-hydrogen"
                className="prism-input font-mono text-xs"
              />
              <datalist id="prism-model-options">
                {pricing.map((p) => (
                  <option key={`${p.provider}-${p.model}`} value={p.model} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Prompt Version
              </label>
              <input
                type="text"
                value={promptVersion}
                onChange={(e) => setPromptVersion(e.target.value)}
                placeholder="v1"
                className="prism-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Max Rows <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={maxRows}
                onChange={(e) => setMaxRows(e.target.value)}
                placeholder="All rows"
                className="prism-input font-mono text-xs"
              />
            </div>
          </div>

          <Alert type="info">
            Prism routes <code>gemini*</code> to Gemini, <code>openai/gpt-oss*</code> /{' '}
            <code>qwen*</code> / <code>llama*</code> to Groq, and <code>gpt-*</code> to OpenAI
            automatically using keys in <code>backend/.env</code>.
          </Alert>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              disabled={starting}
              onClick={() => setStartOpen(false)}
              className="prism-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={starting || !datasetVersionId || !evalConfigId}
              className="prism-btn-primary"
            >
              {starting ? 'Running Evaluation…' : 'Execute Run'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
