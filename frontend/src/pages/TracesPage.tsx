import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Activity,
  ChevronRight,
  Filter,
  Plus,
  RefreshCw,
  Search,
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
  Spinner,
} from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type { TraceIn, TraceOut } from '../types/api';
import { formatCost, formatDateTime, formatLatency, shortId } from '../utils/format';

export const TracesPage: React.FC = () => {
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { apiKey, user, syncDiscoveredIds } = useWorkspace();

  const [traces, setTraces] = useState<TraceOut[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters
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
  const [ingestSuccess, setIngestSuccess] = useState<string | null>(null);

  const [formFeature, setFormFeature] = useState('chat');
  const [formModel, setFormModel] = useState('gpt-4o-mini');
  const [formPrompt, setFormPrompt] = useState('');
  const [formCompletion, setFormCompletion] = useState('');
  const [formPromptTokens, setFormPromptTokens] = useState('50');
  const [formCompletionTokens, setFormCompletionTokens] = useState('80');
  const [formLatencyMs, setFormLatencyMs] = useState('420');
  const [formPromptVersion, setFormPromptVersion] = useState('v1');
  const [formRequestId, setFormRequestId] = useState('');
  const [formMetadata, setFormMetadata] = useState('{}');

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
        err instanceof ApiError ? err.message : 'Failed to fetch trace by ID (requires JWT login).',
      );
    }
  };

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIngestError(null);
    setIngestSuccess(null);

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
      const created = await api.ingestTrace(payload);
      setIngestSuccess(`Trace created (ID: ${created.id}). Cost auto-calculated from pricing table.`);
      setFormPrompt('');
      setFormCompletion('');
      setFormRequestId('');
      await fetchTraces(undefined, false);
    } catch (err) {
      setIngestError(err instanceof ApiError ? err.message : 'Failed to ingest trace.');
    } finally {
      setIngestSubmitting(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Traces</h1>
          <p className="text-sm text-slate-500">
            Browse, filter, and ingest LLM prompt &amp; completion traces.
          </p>
        </div>
        <ApiKeyGate title="Configure X-API-Key to explore traces" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Traces</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Cursor-paginated LLM inference logs with token usage, latency, and auto-computed cost.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchTraces(undefined, false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setIngestError(null);
              setIngestSuccess(null);
              setIngestOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Ingest Trace
          </button>
        </div>
      </div>

      {/* Filters bar */}
      <form
        onSubmit={handleApplyFilters}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs sm:grid-cols-2 lg:grid-cols-6"
      >
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Model
          </label>
          <input
            type="text"
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
            placeholder="e.g. gpt-4o"
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Feature
          </label>
          <input
            type="text"
            value={featureFilter}
            onChange={(e) => setFeatureFilter(e.target.value)}
            placeholder="e.g. chat"
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Since
          </label>
          <input
            type="datetime-local"
            value={sinceFilter}
            onChange={(e) => setSinceFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Until
          </label>
          <input
            type="datetime-local"
            value={untilFilter}
            onChange={(e) => setUntilFilter(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Page Size
          </label>
          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </div>
        <div className="flex items-end gap-2">
          <button
            type="submit"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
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
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
          >
            Reset
          </button>
        </div>
      </form>

      {/* Optional direct UUID lookup via GET /v1/traces/{id} (JWT) */}
      {user && (
        <form
          onSubmit={handleLookupById}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs"
        >
          <Search className="h-3.5 w-3.5 text-slate-400" />
          <span className="font-medium text-slate-600">Lookup Trace by UUID (JWT):</span>
          <input
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="Paste trace UUID…"
            className="min-w-[260px] flex-1 rounded-md border border-slate-200 px-2.5 py-1 font-mono text-xs focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-md border border-slate-300 bg-slate-50 px-3 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            Inspect
          </button>
          {lookupError && <span className="text-rose-600">{lookupError}</span>}
        </form>
      )}

      {error && <Alert type="error">{error}</Alert>}

      {/* Traces table */}
      {loading ? (
        <Spinner label="Loading traces…" />
      ) : traces.length === 0 ? (
        <EmptyState
          icon={<Activity className="h-5 w-5" />}
          title="No traces found"
          description="No traces matched your filters. Click 'Ingest Trace' to log a sample trace or run python -m scripts.seed_data."
          action={
            <button
              type="button"
              onClick={() => setIngestOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Ingest Trace
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Feature</th>
                  <th className="px-4 py-3">Model</th>
                  <th className="px-4 py-3">Prompt Preview</th>
                  <th className="px-4 py-3 text-right">Tokens</th>
                  <th className="px-4 py-3 text-right">Latency</th>
                  <th className="px-4 py-3 text-right">Cost</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {traces.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTrace(t)}
                    className="cursor-pointer transition hover:bg-indigo-50/40"
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                      {formatDateTime(t.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge variant="purple">{t.feature}</Badge>
                      {t.prompt_version && (
                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                          {t.prompt_version}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-slate-800">
                      {t.model}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-slate-600">{t.prompt}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-700">
                      {t.total_tokens.toLocaleString()}
                      <span className="ml-1 text-[10px] text-slate-400">
                        ({t.prompt_tokens}/{t.completion_tokens})
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-700">
                      {formatLatency(t.latency_ms)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-medium text-slate-900">
                      {formatCost(t.cost_usd)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-slate-400">
                      <ChevronRight className="inline h-4 w-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {nextCursor && (
            <div className="flex justify-center border-t border-slate-100 bg-slate-50/70 py-3">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchTraces(nextCursor, true)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50"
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
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Total Tokens</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                  {selectedTrace.total_tokens}
                </p>
                <p className="text-[10px] text-slate-500">
                  in: {selectedTrace.prompt_tokens} · out: {selectedTrace.completion_tokens}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Cost (USD)</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                  {formatCost(selectedTrace.cost_usd)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Latency</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                  {formatLatency(selectedTrace.latency_ms)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Prompt Version</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                  {selectedTrace.prompt_version || '—'}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Prompt
                </h3>
                <CopyButton value={selectedTrace.prompt} label="Copy" />
              </div>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-800">
                {selectedTrace.prompt}
              </pre>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Completion
                </h3>
                <CopyButton value={selectedTrace.completion} label="Copy" />
              </div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-900 p-3.5 text-xs text-slate-100">
                {selectedTrace.completion}
              </pre>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Trace ID:</span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] text-slate-800">{selectedTrace.id}</code>
                  <CopyButton value={selectedTrace.id} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Project ID:</span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] text-slate-800">{selectedTrace.project_id}</code>
                  <CopyButton value={selectedTrace.project_id} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Environment ID:</span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] text-slate-800">{selectedTrace.environment_id}</code>
                  <CopyButton value={selectedTrace.environment_id} />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Request ID:</span>
                <code className="text-[11px] text-slate-800">
                  {selectedTrace.request_id || '—'}
                </code>
              </div>
            </div>

            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Metadata JSON
              </h3>
              <pre className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                {JSON.stringify(selectedTrace.metadata_json, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>

      {/* Ingest Trace Modal */}
      <Modal
        open={ingestOpen}
        onClose={() => setIngestOpen(false)}
        title="Ingest LLM Trace"
        subtitle="POST /v1/traces — tenant context is derived from your active X-API-Key; cost is auto-computed when omitted."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleIngest} className="space-y-4">
          {ingestError && <Alert type="error">{ingestError}</Alert>}
          {ingestSuccess && <Alert type="success">{ingestSuccess}</Alert>}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Feature *</label>
              <input
                type="text"
                required
                value={formFeature}
                onChange={(e) => setFormFeature(e.target.value)}
                placeholder="chat"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Model *</label>
              <input
                type="text"
                required
                value={formModel}
                onChange={(e) => setFormModel(e.target.value)}
                placeholder="gpt-4o-mini"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Prompt Version</label>
              <input
                type="text"
                value={formPromptVersion}
                onChange={(e) => setFormPromptVersion(e.target.value)}
                placeholder="v1"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Prompt *</label>
            <textarea
              required
              rows={3}
              value={formPrompt}
              onChange={(e) => setFormPrompt(e.target.value)}
              placeholder="Summarize the quarterly report in 2 sentences..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Completion *</label>
            <textarea
              required
              rows={3}
              value={formCompletion}
              onChange={(e) => setFormCompletion(e.target.value)}
              placeholder="Revenue grew 18% YoY while operating margins improved..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Prompt Tokens</label>
              <input
                type="number"
                min={0}
                value={formPromptTokens}
                onChange={(e) => setFormPromptTokens(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Completion Tokens</label>
              <input
                type="number"
                min={0}
                value={formCompletionTokens}
                onChange={(e) => setFormCompletionTokens(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Latency (ms)</label>
              <input
                type="number"
                min={0}
                value={formLatencyMs}
                onChange={(e) => setFormLatencyMs(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Request ID</label>
              <input
                type="text"
                value={formRequestId}
                onChange={(e) => setFormRequestId(e.target.value)}
                placeholder="req_123"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Metadata JSON</label>
            <textarea
              rows={2}
              value={formMetadata}
              onChange={(e) => setFormMetadata(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIngestOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={ingestSubmitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {ingestSubmitting ? 'Ingesting…' : 'Send Trace'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
