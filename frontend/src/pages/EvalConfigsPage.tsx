import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Plus, RefreshCw, Sliders, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import {
  Alert,
  ApiKeyGate,
  Badge,
  CopyButton,
  EmptyState,
  Modal,
  Spinner,
} from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type { EvalConfigOut, EvaluatorSpec } from '../types/api';
import { formatDateTime } from '../utils/format';

type BuiltinEvaluatorName = 'exact_match' | 'contains' | 'length_bounds' | 'judge';

interface EvaluatorDraft {
  id: number;
  name: BuiltinEvaluatorName;
  weight: string;
  minLen: string;
  maxLen: string;
  judgeModel: string;
  rubric: string;
}

const DEFAULT_RUBRIC =
  'Score the response from 1 to 5 based on accuracy, completeness, and alignment with the expected answer.';

const EVALUATOR_DESCRIPTIONS: Record<BuiltinEvaluatorName, string> = {
  exact_match: '1.0 if output matches expected character-for-character, else 0.0.',
  contains: '1.0 if expected appears as a substring inside output, else 0.0.',
  length_bounds: '1.0 if len(output) is within [min_len, max_len], else 0.0.',
  judge: 'LLM-as-a-judge pointwise 1–5 scoring normalized to [0, 1] with persistent cache.',
};

export const EvalConfigsPage: React.FC = () => {
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { apiKey, projectId, syncDiscoveredIds } = useWorkspace();

  const [configs, setConfigs] = useState<EvalConfigOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [configProjectId, setConfigProjectId] = useState(projectId);
  const [drafts, setDrafts] = useState<EvaluatorDraft[]>([
    {
      id: 1,
      name: 'exact_match',
      weight: '1.0',
      minLen: '1',
      maxLen: '2000',
      judgeModel: '',
      rubric: DEFAULT_RUBRIC,
    },
    {
      id: 2,
      name: 'contains',
      weight: '0.5',
      minLen: '1',
      maxLen: '2000',
      judgeModel: '',
      rubric: DEFAULT_RUBRIC,
    },
  ]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (projectId && !configProjectId) {
      setConfigProjectId(projectId);
    }
  }, [projectId, configProjectId]);

  const loadConfigs = useCallback(async () => {
    if (!apiKey) return;
    setLoading(true);
    setError(null);
    try {
      const list = await api.listEvalConfigs();
      setConfigs(list);
      if (list.length > 0) {
        syncDiscoveredIds({ projectId: list[0].project_id });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load eval configs.');
    } finally {
      setLoading(false);
    }
  }, [apiKey, syncDiscoveredIds]);

  useEffect(() => {
    void loadConfigs();
  }, [loadConfigs]);

  const buildPayloadEvaluators = (): EvaluatorSpec[] =>
    drafts.map((d) => {
      const spec: EvaluatorSpec = {
        name: d.name,
        weight: Math.max(0, Number(d.weight) || 0),
      };
      if (d.name === 'length_bounds') {
        spec.params = {
          min_len: Number(d.minLen) || 1,
          max_len: Number(d.maxLen) || 2000,
        };
      } else if (d.name === 'judge') {
        const params: Record<string, unknown> = {};
        if (d.rubric.trim()) params.rubric = d.rubric.trim();
        if (d.judgeModel.trim()) params.model = d.judgeModel.trim();
        if (Object.keys(params).length > 0) spec.params = params;
      }
      return spec;
    });

  const addEvaluator = () => {
    setDrafts((prev) => [
      ...prev,
      {
        id: Date.now(),
        name: 'length_bounds',
        weight: '0.5',
        minLen: '1',
        maxLen: '2000',
        judgeModel: '',
        rubric: DEFAULT_RUBRIC,
      },
    ]);
  };

  const updateDraft = (id: number, patch: Partial<EvaluatorDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const removeDraft = (id: number) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (drafts.length === 0) {
      setCreateError('Add at least one evaluator.');
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      const created = await api.createEvalConfig({
        name: name.trim(),
        project_id: configProjectId.trim(),
        evaluators: buildPayloadEvaluators(),
      });
      syncDiscoveredIds({ projectId: created.project_id });
      setName('');
      setCreateOpen(false);
      await loadConfigs();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Failed to create eval config.');
    } finally {
      setCreating(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Eval Configs</h1>
          <p className="text-sm text-slate-500">
            Configure weighted combinations of heuristic and LLM-as-judge evaluators.
          </p>
        </div>
        <ApiKeyGate title="Configure X-API-Key to manage eval configs" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Evaluator Configs</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Reusable scoring suites combining <code>exact_match</code>, <code>contains</code>,{' '}
            <code>length_bounds</code>, and cached <code>judge</code> evaluators.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadConfigs()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setConfigProjectId(projectId);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Eval Config
          </button>
        </div>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      {loading ? (
        <Spinner label="Loading eval configs…" />
      ) : configs.length === 0 ? (
        <EmptyState
          icon={<Sliders className="h-5 w-5" />}
          title="No eval configs yet"
          description="Create an eval config (or run `python -m scripts.seed_eval_config`) to define how LLM outputs are scored."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              New Eval Config
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {configs.map((cfg) => (
            <div
              key={cfg.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">{cfg.name}</h2>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Created {formatDateTime(cfg.created_at)}
                  </p>
                </div>
                <CopyButton value={cfg.id} label="ID" />
              </div>

              <div className="mt-4 space-y-2">
                {cfg.evaluators.map((ev, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <Badge variant={ev.name === 'judge' ? 'purple' : 'info'}>{ev.name}</Badge>
                      <span className="font-mono text-[11px] text-slate-600">
                        weight: <strong>{ev.weight}</strong>
                      </span>
                    </div>
                    {ev.params && Object.keys(ev.params).length > 0 && (
                      <pre className="mt-1.5 overflow-x-auto text-[11px] text-slate-600">
                        {JSON.stringify(ev.params, null, 2)}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Eval Config Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Eval Config"
        subtitle="POST /v1/eval-configs — define weighted evaluators for scoring dataset runs."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {createError && <Alert type="error">{createError}</Alert>}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Config Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="sentiment-with-judge"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Project ID (UUID) *
              </label>
              <input
                type="text"
                required
                value={configProjectId}
                onChange={(e) => setConfigProjectId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Evaluators ({drafts.length})
              </h3>
              <button
                type="button"
                onClick={addEvaluator}
                className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Evaluator
              </button>
            </div>

            {drafts.map((d) => (
              <div
                key={d.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex-1 min-w-[160px]">
                    <label className="block text-[11px] font-medium text-slate-600">
                      Evaluator Type
                    </label>
                    <select
                      value={d.name}
                      onChange={(e) =>
                        updateDraft(d.id, { name: e.target.value as BuiltinEvaluatorName })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="exact_match">exact_match</option>
                      <option value="contains">contains</option>
                      <option value="length_bounds">length_bounds</option>
                      <option value="judge">judge (LLM-as-judge)</option>
                    </select>
                  </div>
                  <div className="w-28">
                    <label className="block text-[11px] font-medium text-slate-600">Weight</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={d.weight}
                      onChange={(e) => updateDraft(d.id, { weight: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div className="pt-4">
                    <button
                      type="button"
                      onClick={() => removeDraft(d.id)}
                      disabled={drafts.length <= 1}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                      title="Remove evaluator"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">{EVALUATOR_DESCRIPTIONS[d.name]}</p>

                {d.name === 'length_bounds' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        min_len
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={d.minLen}
                        onChange={(e) => updateDraft(d.id, { minLen: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        max_len
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={d.maxLen}
                        onChange={(e) => updateDraft(d.id, { maxLen: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                    </div>
                  </div>
                )}

                {d.name === 'judge' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Judge Model (optional — defaults to backend JUDGE_MODEL)
                      </label>
                      <input
                        type="text"
                        value={d.judgeModel}
                        onChange={(e) => updateDraft(d.id, { judgeModel: e.target.value })}
                        placeholder="e.g. gpt-4o-mini or gemini-3.8-flash"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Scoring Rubric
                      </label>
                      <textarea
                        rows={2}
                        value={d.rubric}
                        onChange={(e) => updateDraft(d.id, { rubric: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Payload Preview
            </p>
            <pre className="max-h-32 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-200">
              {JSON.stringify(buildPayloadEvaluators(), null, 2)}
            </pre>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {creating ? 'Saving…' : 'Save Eval Config'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
