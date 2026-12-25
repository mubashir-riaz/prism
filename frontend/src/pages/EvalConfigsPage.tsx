import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Plus, RefreshCw, Sliders, Sparkles, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { LayoutOutletContext } from '../components/Layout';
import {
  Alert,
  ApiKeyGate,
  Badge,
  CopyButton,
  EmptyState,
  Modal,
  PageHeader,
  Spinner,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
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
  exact_match: 'Awards 1.0 only if the output matches expected character-for-character.',
  contains: 'Awards 1.0 if expected appears anywhere inside the output.',
  length_bounds: 'Awards 1.0 when character length is between min_len and max_len.',
  judge: 'Uses an LLM to grade answers 1–5 (normalized to 0–1) with explanations & DB caching.',
};

export const EvalConfigsPage: React.FC = () => {
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { toast } = useToast();
  const { apiKey, projectId, syncDiscoveredIds } = useWorkspace();

  const [configs, setConfigs] = useState<EvalConfigOut[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [configProjectId, setConfigProjectId] = useState(projectId);
  const [drafts, setDrafts] = useState<EvaluatorDraft[]>([
    {
      id: 1,
      name: 'contains',
      weight: '0.5',
      minLen: '1',
      maxLen: '2000',
      judgeModel: '',
      rubric: DEFAULT_RUBRIC,
    },
    {
      id: 2,
      name: 'judge',
      weight: '1.0',
      minLen: '1',
      maxLen: '2000',
      judgeModel: 'gemini-4-hydrogen',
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

  const applyPreset = (preset: 'heuristics' | 'judge') => {
    if (preset === 'heuristics') {
      setName('strict-heuristics');
      setDrafts([
        { id: 1, name: 'exact_match', weight: '1.0', minLen: '1', maxLen: '2000', judgeModel: '', rubric: DEFAULT_RUBRIC },
        { id: 2, name: 'contains', weight: '0.5', minLen: '1', maxLen: '2000', judgeModel: '', rubric: DEFAULT_RUBRIC },
        { id: 3, name: 'length_bounds', weight: '0.5', minLen: '1', maxLen: '500', judgeModel: '', rubric: DEFAULT_RUBRIC },
      ]);
    } else {
      setName('ai-judge-gemini');
      setDrafts([
        { id: 1, name: 'contains', weight: '0.3', minLen: '1', maxLen: '2000', judgeModel: '', rubric: DEFAULT_RUBRIC },
        {
          id: 2,
          name: 'judge',
          weight: '0.7',
          minLen: '1',
          maxLen: '2000',
          judgeModel: 'gemini-4-hydrogen',
          rubric: DEFAULT_RUBRIC,
        },
      ]);
    }
  };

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
      toast(`Eval Config "${created.name}" saved`, 'success');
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
      <div className="space-y-6">
        <PageHeader
          title="Evaluator Configs"
          description="Define weighted combinations of deterministic heuristics and LLM-as-a-judge rubrics."
        />
        <ApiKeyGate title="Connect your API Key to manage Eval Configs" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evaluator Configs"
        description="Reusable grading suites combining fast heuristics (exact match, contains, length) with cached LLM-as-a-Judge rubrics."
        badge={configs.length > 0 ? <Badge variant="default">{configs.length} configs</Badge> : undefined}
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadConfigs()}
              disabled={loading}
              className="prism-btn-secondary"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setConfigProjectId(projectId);
                setCreateOpen(true);
              }}
              className="prism-btn-primary"
            >
              <Plus className="h-4 w-4" />
              New Eval Config
            </button>
          </>
        }
      />

      {error && <Alert type="error">{error}</Alert>}

      {loading ? (
        <Spinner label="Loading evaluator configs…" />
      ) : configs.length === 0 ? (
        <EmptyState
          icon={<Sliders className="h-5 w-5" />}
          title="No evaluator configs yet"
          description="Create a grading suite defining how Prism scores model answers across your datasets."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="prism-btn-primary"
            >
              <Plus className="h-4 w-4" />
              Create Eval Config
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {configs.map((cfg) => (
            <div key={cfg.id} className="prism-card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {cfg.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                      Created {formatDateTime(cfg.created_at)}
                    </p>
                  </div>
                  <CopyButton value={cfg.id} label="ID" />
                </div>

                <div className="mt-4 space-y-2.5">
                  {cfg.evaluators.map((ev, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/70"
                    >
                      <div className="flex items-center justify-between">
                        <Badge variant={ev.name === 'judge' ? 'purple' : 'info'}>{ev.name}</Badge>
                        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                          weight:{' '}
                          <strong className="text-slate-900 dark:text-white">{ev.weight}</strong>
                        </span>
                      </div>
                      {ev.params && Object.keys(ev.params).length > 0 && (
                        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                          {JSON.stringify(ev.params, null, 2)}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Eval Config Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Build Evaluator Config"
        subtitle="Combine one or more evaluators with custom weights. Start from a preset or customize freely."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreate} className="space-y-5">
          {/* Presets */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900/70">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Quick Presets:
            </span>
            <button
              type="button"
              onClick={() => applyPreset('judge')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Judge (Gemini) + Contains
            </button>
            <button
              type="button"
              onClick={() => applyPreset('heuristics')}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Strict Heuristics ($0 grading)
            </button>
          </div>

          {createError && <Alert type="error">{createError}</Alert>}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Config Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. sentiment-with-judge"
                className="prism-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Project ID (UUID) *
              </label>
              <input
                type="text"
                required
                value={configProjectId}
                onChange={(e) => setConfigProjectId(e.target.value)}
                placeholder="Auto-filled from workspace"
                className="prism-input font-mono text-xs"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Evaluators ({drafts.length})
              </h3>
              <button
                type="button"
                onClick={addEvaluator}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Evaluator
              </button>
            </div>

            {drafts.map((d) => (
              <div
                key={d.id}
                className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-[180px] flex-1">
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Evaluator Type
                    </label>
                    <select
                      value={d.name}
                      onChange={(e) =>
                        updateDraft(d.id, { name: e.target.value as BuiltinEvaluatorName })
                      }
                      className="prism-select py-2 text-xs"
                    >
                      <option value="exact_match">exact_match</option>
                      <option value="contains">contains</option>
                      <option value="length_bounds">length_bounds</option>
                      <option value="judge">judge (LLM-as-a-Judge)</option>
                    </select>
                  </div>
                  <div className="w-28">
                    <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                      Weight
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={d.weight}
                      onChange={(e) => updateDraft(d.id, { weight: e.target.value })}
                      className="prism-input py-2 font-mono text-xs"
                    />
                  </div>
                  <div className="pt-5">
                    <button
                      type="button"
                      onClick={() => removeDraft(d.id)}
                      disabled={drafts.length <= 1}
                      className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                      title="Remove evaluator"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {EVALUATOR_DESCRIPTIONS[d.name]}
                </p>

                {d.name === 'length_bounds' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Min Characters
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={d.minLen}
                        onChange={(e) => updateDraft(d.id, { minLen: e.target.value })}
                        className="prism-input py-2 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Max Characters
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={d.maxLen}
                        onChange={(e) => updateDraft(d.id, { maxLen: e.target.value })}
                        className="prism-input py-2 font-mono text-xs"
                      />
                    </div>
                  </div>
                )}

                {d.name === 'judge' && (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Judge Model{' '}
                        <span className="font-normal text-slate-400">(optional override)</span>
                      </label>
                      <input
                        type="text"
                        value={d.judgeModel}
                        onChange={(e) => updateDraft(d.id, { judgeModel: e.target.value })}
                        placeholder="e.g. gemini-4-hydrogen, openai/gpt-oss-120b, or qwen/qwen3.8-27b"
                        className="prism-input py-2 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Scoring Rubric
                      </label>
                      <textarea
                        rows={2}
                        value={d.rubric}
                        onChange={(e) => updateDraft(d.id, { rubric: e.target.value })}
                        className="prism-input py-2 text-xs leading-relaxed"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-slate-400 uppercase">JSON Preview</p>
            <pre className="max-h-32 overflow-auto rounded-xl border border-slate-800 bg-slate-900 p-3.5 text-xs text-slate-200 dark:bg-slate-950">
              {JSON.stringify(buildPayloadEvaluators(), null, 2)}
            </pre>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="prism-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={creating} className="prism-btn-primary">
              {creating ? 'Saving…' : 'Save Eval Config'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
