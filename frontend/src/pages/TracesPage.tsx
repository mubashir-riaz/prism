import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Activity,
  ChevronRight,
  Filter,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Wand2,
} from 'lucide-react';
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
import type { TraceIn, TraceOut } from '../types/api';
import { formatCost, formatDateTime, formatLatency, shortId } from '../utils/format';

export const TracesPage: React.FC = () => {
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { toast } = useToast();
  const { apiKey, user, syncDiscoveredIds } = useWorkspace();

  const [traces, setTraces] = useState<TraceOut[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [modelFilter, setModelFilter] = useState('');
  const [featureFilter, setFeatureFilter] = useState('');
  const [sinceFilter, setSinceFilter] = useState('');
  const [untilFilter, setUntilFilter] = useState('');
  const [limit, setLimit] = useState(25);

  // Trace detail modal
  const [selectedTrace, setSelectedTrace] = useState<TraceOut | null>(null);
  const [lookupId, setLookupId] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Ingest modal
  const [ingestOpen, setIngestOpen] = useState(false);
  const [ingestSubmitting, setIngestSubmitting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);

  const [formFeature, setFormFeature] = useState('chat');
  const [formModel, setFormModel] = useState('gemini-4-hydrogen');
  const [formPrompt, setFormPrompt] = useState('');
  const [formCompletion, setFormCompletion] = useState('');
  const [formPromptTokens, setFormPromptTokens] = useState('65');
  const [formCompletionTokens, setFormCompletionTokens] = useState('110');
  const [formLatencyMs, setFormLatencyMs] = useState('480');
  const [formPromptVersion, setFormPromptVersion] = useState('v1');
  const [formRequestId, setFormRequestId] = useState('');
  const [formMetadata, setFormMetadata] = useState('{"source": "ui-test"}');

  const fetchTraces = useCallback(
    async (cursor?: string, append = false) => {
      if (!apiKey) return;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.listTraces({
          model: modelFilter.trim() || undefined,
          feature: featureFilter.trim() || undefined,
          since: sinceFilter ? new Date(sinceFilter).toISOString() : undefined,
          until: untilFilter ? new Date(untilFilter).toISOString() : undefined,
          cursor,
          limit,
        });
        setTraces((prev) => (append ? [...prev, ...res.items] : res.items));
        setNextCursor(res.next_cursor);
        if (res.items.length > 0) {
          syncDiscoveredIds({
            projectId: res.items[0].project_id,
            environmentId: res.items[0].environment_id,
          });
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Failed to fetch traces.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [apiKey, modelFilter, featureFilter, sinceFilter, untilFilter, limit, syncDiscoveredIds],
  );

  useEffect(() => {
    void fetchTraces(undefined, false);
  }, [fetchTraces]);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    void fetchTraces(undefined, false);
  };

  const handleLookupById = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupId.trim()) return;
    setLookupError(null);
    try {
      const trace = await api.getTrace(lookupId.trim());
      setSelectedTrace(trace);
    } catch (err) {
      setLookupError(
        err instanceof ApiError ? err.message : 'Trace lookup failed (requires sign-in).',
      );
    }
  };

  const fillExampleTrace = () => {
    setFormFeature('support-chat');
    setFormModel('gemini-4-hydrogen');
    setFormPrompt('How can I reset my password if I no longer have access to my old email?');
    setFormCompletion(
      'To recover your account without access to your old email, please contact our support team with your account ID and recent invoice number so we can verify your identity.',
    );
    setFormPromptTokens('42');
    setFormCompletionTokens('78');
    setFormLatencyMs('520');
    setFormPromptVersion('v1');
    setFormMetadata('{"channel": "web", "priority": "normal"}');
  };

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIngestError(null);

    let parsedMeta: Record<string, unknown> = {};
    try {
      parsedMeta = formMetadata.trim() ? JSON.parse(formMetadata) : {};
    } catch {
      setIngestError('Metadata must be valid JSON.');
      return;
    }

    const payload: TraceIn = {
      feature: formFeature.trim(),
      model: formModel.trim(),
      prompt: formPrompt,
      completion: formCompletion,
      prompt_tokens: Number(formPromptTokens) || 0,
      completion_tokens: Number(formCompletionTokens) || 0,
      latency_ms: formLatencyMs ? Number(formLatencyMs) : null,
      prompt_version: formPromptVersion.trim() || null,
      request_id: formRequestId.trim() || null,
      metadata_json: parsedMeta,
    };

    setIngestSubmitting(true);
    try {
      await api.ingestTrace(payload);
      toast('Trace logged & cost auto-calculated', 'success');
      setFormPrompt('');
      setFormCompletion('');
      setFormRequestId('');
      setIngestOpen(false);
      await fetchTraces(undefined, false);
    } catch (err) {
      setIngestError(err instanceof ApiError ? err.message : 'Failed to ingest trace.');
    } finally {
      setIngestSubmitting(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Traces"
          description="Every prompt, completion, token count, latency, and USD cost logged from your LLM calls."
        />
        <ApiKeyGate title="Connect your API Key to view Traces" onConfigure={openSettings} />
      </div>
    );
  }

  const activeFilterCount = [modelFilter, featureFilter, sinceFilter, untilFilter].filter(
    Boolean,
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Traces"
        description="Inspect prompts, completions, latency, and auto-calculated USD cost across all LLM calls."
        badge={traces.length > 0 ? <Badge variant="default">{traces.length} loaded</Badge> : undefined}
        actions={
          <>
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="prism-btn-secondary"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filters
              {activeFilterCount > 0 && <Badge variant="purple">{activeFilterCount}</Badge>}
            </button>
            <button
              type="button"
              onClick={() => void fetchTraces(undefined, false)}
              disabled={loading}
              className="prism-btn-secondary"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setIngestError(null);
                setIngestOpen(true);
              }}
              className="prism-btn-primary"
            >
              <Plus className="h-4 w-4" />
              Log Trace
            </button>
          </>
        }
      />

      {/* Filters Panel */}
      {filtersOpen && (
        <form
          onSubmit={handleApplyFilters}
          className="prism-card grid grid-cols-1 gap-3.5 p-4.5 sm:grid-cols-2 lg:grid-cols-6"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Model
            </label>
            <input
              type="text"
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              placeholder="e.g. gpt-4o"
              className="prism-input py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Feature
            </label>
            <input
              type="text"
              value={featureFilter}
              onChange={(e) => setFeatureFilter(e.target.value)}
              placeholder="e.g. chat"
              className="prism-input py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Since
            </label>
            <input
              type="datetime-local"
              value={sinceFilter}
              onChange={(e) => setSinceFilter(e.target.value)}
              className="prism-input py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Until
            </label>
            <input
              type="datetime-local"
              value={untilFilter}
              onChange={(e) => setUntilFilter(e.target.value)}
              className="prism-input py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Page Size
            </label>
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="prism-select py-2 text-xs"
            >
              <option value={10}>10 rows</option>
              <option value={25}>25 rows</option>
              <option value={50}>50 rows</option>
              <option value={100}>100 rows</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              <Filter className="h-3.5 w-3.5" />
              Apply
            </button>
            <button
              type="button"
              onClick={() => {
                setModelFilter('');
                setFeatureFilter('');
                setSinceFilter('');
                setUntilFilter('');
              }}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Reset
            </button>
          </div>
        </form>
      )}

      {/* Optional Direct UUID Lookup */}
      {user && (
        <form
          onSubmit={handleLookupById}
          className="prism-card flex flex-wrap items-center gap-2.5 px-4 py-2.5 text-sm"
        >
          <Search className="h-4 w-4 text-slate-400" />
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Find by Trace ID:
          </span>
          <input
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="Paste a trace UUID to open it directly…"
            className="min-w-[240px] flex-1 bg-transparent font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none dark:text-slate-200 dark:placeholder:text-slate-500"
          />
          <button type="submit" className="prism-btn-secondary py-1.5 text-xs">
            Inspect
          </button>
          {lookupError && (
            <span className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {lookupError}
            </span>
          )}
        </form>
      )}

      {error && <Alert type="error">{error}</Alert>}

      {/* Traces Table */}
      {loading ? (
        <Spinner label="Loading traces…" />
      ) : traces.length === 0 ? (
        <EmptyState
          icon={<Activity className="h-5 w-5" />}
          title="No traces found"
          description="No LLM traces matched your filters. Click 'Log Trace' to test ingestion or send traffic from your app to POST /v1/traces."
          action={
            <button
              type="button"
              onClick={() => setIngestOpen(true)}
              className="prism-btn-primary"
            >
              <Plus className="h-4 w-4" />
              Log Sample Trace
            </button>
          }
        />
      ) : (
        <div className="prism-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm dark:divide-slate-800">
              <thead className="bg-slate-50/90 text-xs font-semibold text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Time</th>
                  <th className="px-5 py-3.5">Feature &amp; Model</th>
                  <th className="px-5 py-3.5">Prompt</th>
                  <th className="px-5 py-3.5 text-right">Tokens</th>
                  <th className="px-5 py-3.5 text-right">Latency</th>
                  <th className="px-5 py-3.5 text-right">Cost</th>
                  <th className="px-4 py-3.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {traces.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTrace(t)}
                    className="cursor-pointer transition hover:bg-indigo-50/40 dark:hover:bg-indigo-500/10"
                  >
                    <td className="whitespace-nowrap px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                      {formatDateTime(t.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <Badge variant="purple">{t.feature}</Badge>
                        {t.prompt_version && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {t.prompt_version}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-xs font-medium text-slate-700 dark:text-slate-300">
                        {t.model}
                      </p>
                    </td>
                    <td className="max-w-sm truncate px-5 py-3.5 text-sm text-slate-700 dark:text-slate-300">
                      {t.prompt}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {t.total_tokens.toLocaleString()}
                      </span>
                      <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                        {t.prompt_tokens} in / {t.completion_tokens} out
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums dark:text-slate-300">
                      {formatLatency(t.latency_ms)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-white">
                      {formatCost(t.cost_usd)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right text-slate-400">
                      <ChevronRight className="inline h-4 w-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {nextCursor && (
            <div className="flex justify-center border-t border-slate-100 bg-slate-50/70 py-3.5 dark:border-slate-800 dark:bg-slate-900/50">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchTraces(nextCursor, true)}
                className="prism-btn-secondary py-2 text-xs"
              >
                {loadingMore ? 'Loading more…' : 'Load Next Page'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Trace Inspector Modal */}
      <Modal
        open={selectedTrace !== null}
        onClose={() => setSelectedTrace(null)}
        title={`Trace ${shortId(selectedTrace?.id, 12)}`}
        subtitle={
          selectedTrace
            ? `${selectedTrace.feature} · ${selectedTrace.model} · ${formatDateTime(selectedTrace.created_at)}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {selectedTrace && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tokens</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-white">
                  {selectedTrace.total_tokens.toLocaleString()}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedTrace.prompt_tokens} in · {selectedTrace.completion_tokens} out
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cost (USD)</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-white">
                  {formatCost(selectedTrace.cost_usd)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Latency</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-white">
                  {formatLatency(selectedTrace.latency_ms)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Prompt Version
                </p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white">
                  {selectedTrace.prompt_version || '—'}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Prompt
                </h3>
                <CopyButton value={selectedTrace.prompt} label="Copy prompt" />
              </div>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200">
                {selectedTrace.prompt}
              </pre>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                  Completion
                </h3>
                <CopyButton value={selectedTrace.completion} label="Copy completion" />
              </div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm leading-relaxed text-slate-100 dark:border-slate-700 dark:bg-slate-950">
                {selectedTrace.completion}
              </pre>
            </div>

            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-500 dark:text-slate-400">Trace ID</span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] text-slate-800 dark:text-slate-200">
                    {shortId(selectedTrace.id, 14)}
                  </code>
                  <CopyButton value={selectedTrace.id} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-500 dark:text-slate-400">Project ID</span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] text-slate-800 dark:text-slate-200">
                    {shortId(selectedTrace.project_id, 14)}
                  </code>
                  <CopyButton value={selectedTrace.project_id} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-500 dark:text-slate-400">
                  Environment ID
                </span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] text-slate-800 dark:text-slate-200">
                    {shortId(selectedTrace.environment_id, 14)}
                  </code>
                  <CopyButton value={selectedTrace.environment_id} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-500 dark:text-slate-400">Request ID</span>
                <code className="text-[11px] text-slate-800 dark:text-slate-200">
                  {selectedTrace.request_id || '—'}
                </code>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Metadata JSON
              </h3>
              <pre className="max-h-40 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-300">
                {JSON.stringify(selectedTrace.metadata_json, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>

      {/* Log / Ingest Trace Modal */}
      <Modal
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        title="Log an LLM Trace"
        subtitle="Simulate an app logging a call to POST /v1/traces. USD cost is calculated automatically."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleIngest} className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={fillExampleTrace}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Fill Example Trace
            </button>
          </div>

          {ingestError && <Alert type="error">{ingestError}</Alert>}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Feature *
              </label>
              <input
                type="text"
                required
                value={formFeature}
                onChange={(e) => setFormFeature(e.target.value)}
                placeholder="chat"
                className="prism-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Model *
              </label>
              <input
                type="text"
                required
                value={formModel}
                onChange={(e) => setFormModel(e.target.value)}
                placeholder="gemini-4-hydrogen"
                className="prism-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Prompt Version
              </label>
              <input
                type="text"
                value={formPromptVersion}
                onChange={(e) => setFormPromptVersion(e.target.value)}
                placeholder="v1"
                className="prism-input font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Prompt *
            </label>
            <textarea
              required
              rows={3}
              value={formPrompt}
              onChange={(e) => setFormPrompt(e.target.value)}
              placeholder="Enter the prompt sent to your LLM…"
              className="prism-input"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Completion *
            </label>
            <textarea
              required
              rows={3}
              value={formCompletion}
              onChange={(e) => setFormCompletion(e.target.value)}
              placeholder="Enter the completion returned by your LLM…"
              className="prism-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Prompt Tokens
              </label>
              <input
                type="number"
                min={0}
                value={formPromptTokens}
                onChange={(e) => setFormPromptTokens(e.target.value)}
                className="prism-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Completion Tokens
              </label>
              <input
                type="number"
                min={0}
                value={formCompletionTokens}
                onChange={(e) => setFormCompletionTokens(e.target.value)}
                className="prism-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Latency (ms)
              </label>
              <input
                type="number"
                min={0}
                value={formLatencyMs}
                onChange={(e) => setFormLatencyMs(e.target.value)}
                className="prism-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Request ID
              </label>
              <input
                type="text"
                value={formRequestId}
                onChange={(e) => setFormRequestId(e.target.value)}
                placeholder="req_123"
                className="prism-input font-mono text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Metadata JSON
            </label>
            <textarea
              rows={2}
              value={formMetadata}
              onChange={(e) => setFormMetadata(e.target.value)}
              className="prism-input font-mono text-xs"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIngestOpen(false)}
              className="prism-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={ingestSubmitting} className="prism-btn-primary">
              {ingestSubmitting ? 'Logging…' : 'Send Trace'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
