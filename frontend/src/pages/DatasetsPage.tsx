import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Database, FileText, Layers, Plus, RefreshCw, Upload } from 'lucide-react';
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
import type { DatasetOut, DatasetVersionDetail, DatasetVersionOut } from '../types/api';
import { formatDateTime, shortId } from '../utils/format';

const SAMPLE_JSONL = `{"input": "Classify the sentiment as POSITIVE or NEGATIVE (reply with one word only): The product arrived on time and works perfectly!", "expected": "POSITIVE", "metadata": {"category": "product"}}
{"input": "Classify the sentiment as POSITIVE or NEGATIVE (reply with one word only): Delivery was late and packaging was damaged.", "expected": "NEGATIVE", "metadata": {"category": "logistics"}}`;

export const DatasetsPage: React.FC = () => {
  const { openSettings } = useOutletContext<LayoutOutletContext>();
  const { toast } = useToast();
  const { apiKey, projectId, syncDiscoveredIds } = useWorkspace();

  const [datasets, setDatasets] = useState<DatasetOut[]>([]);
  const [selectedDataset, setSelectedDataset] = useState<DatasetOut | null>(null);
  const [versions, setVersions] = useState<DatasetVersionOut[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<DatasetVersionDetail | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create dataset modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProjectId, setNewProjectId] = useState(projectId);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Upload version modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<'file' | 'paste'>('paste');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [jsonlText, setJsonlText] = useState(SAMPLE_JSONL);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    if (projectId && !newProjectId) {
      setNewProjectId(projectId);
    }
  }, [projectId, newProjectId]);

  const loadDatasets = useCallback(async () => {
    if (!apiKey) return;
    setLoading(true);
    setError(null);
    try {
      const list = await api.listDatasets();
      setDatasets(list);
      if (list.length > 0) {
        syncDiscoveredIds({ projectId: list[0].project_id });
        setSelectedDataset((prev) =>
          prev ? list.find((d) => d.id === prev.id) ?? list[0] : list[0],
        );
      } else {
        setSelectedDataset(null);
        setVersions([]);
        setSelectedVersion(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load datasets.');
    } finally {
      setLoading(false);
    }
  }, [apiKey, syncDiscoveredIds]);

  const loadVersions = useCallback(async (datasetId: string) => {
    setLoadingVersions(true);
    setSelectedVersion(null);
    try {
      const list = await api.listDatasetVersions(datasetId);
      setVersions(list);
      if (list.length > 0) {
        const latest = list[list.length - 1];
        setLoadingDetail(true);
        try {
          const detail = await api.getDatasetVersionDetail(datasetId, latest.version_number);
          setSelectedVersion(detail);
        } finally {
          setLoadingDetail(false);
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dataset versions.');
    } finally {
      setLoadingVersions(false);
    }
  }, []);

  useEffect(() => {
    void loadDatasets();
  }, [loadDatasets]);

  useEffect(() => {
    if (selectedDataset) {
      void loadVersions(selectedDataset.id);
    }
  }, [selectedDataset, loadVersions]);

  const handleSelectVersion = async (datasetId: string, versionNumber: number) => {
    setLoadingDetail(true);
    try {
      const detail = await api.getDatasetVersionDetail(datasetId, versionNumber);
      setSelectedVersion(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to fetch version preview.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleCreateDataset = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const created = await api.createDataset({
        name: newName.trim(),
        project_id: newProjectId.trim(),
      });
      syncDiscoveredIds({ projectId: created.project_id });
      toast(`Dataset "${created.name}" created`, 'success');
      setNewName('');
      setCreateOpen(false);
      await loadDatasets();
      setSelectedDataset(created);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Failed to create dataset.');
    } finally {
      setCreating(false);
    }
  };

  const handleUploadVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDataset) return;
    setUploadError(null);

    let fileToUpload: File | null = null;
    if (uploadMode === 'file') {
      if (!uploadFile) {
        setUploadError('Please select a .jsonl file.');
        return;
      }
      fileToUpload = uploadFile;
    } else {
      if (!jsonlText.trim()) {
        setUploadError('Please enter at least one JSONL row.');
        return;
      }
      fileToUpload = new File([jsonlText], `${selectedDataset.name}.jsonl`, {
        type: 'application/x-ndjson',
      });
    }

    setUploading(true);
    try {
      const res = await api.uploadDatasetVersion(selectedDataset.id, fileToUpload);
      if (res.duplicate) {
        toast(`Already stored as v${res.version_number} (SHA-256 deduplicated)`, 'info');
      } else {
        toast(`Uploaded v${res.version_number} (${res.row_count} rows)`, 'success');
      }
      setUploadFile(null);
      setUploadOpen(false);
      await loadVersions(selectedDataset.id);
    } catch (err) {
      setUploadError(err instanceof ApiError ? err.message : 'Failed to upload JSONL version.');
    } finally {
      setUploading(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Golden Datasets"
          description="Versioned JSONL test sets with automatic SHA-256 deduplication for repeatable LLM evaluations."
        />
        <ApiKeyGate title="Connect your API Key to manage Datasets" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Golden Datasets"
        description="Store reusable test cases as versioned JSONL files (up to 10,000 rows per version) and preview rows."
        badge={datasets.length > 0 ? <Badge variant="default">{datasets.length} datasets</Badge> : undefined}
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadDatasets()}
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
                setNewProjectId(projectId);
                setCreateOpen(true);
              }}
              className="prism-btn-primary"
            >
              <Plus className="h-4 w-4" />
              New Dataset
            </button>
          </>
        }
      />

      {error && (
        <Alert type="error" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      {loading ? (
        <Spinner label="Loading datasets…" />
      ) : datasets.length === 0 ? (
        <EmptyState
          icon={<Database className="h-5 w-5" />}
          title="No datasets yet"
          description="Create your first golden dataset and upload JSONL rows with {input, expected, metadata} to start testing models."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="prism-btn-primary"
            >
              <Plus className="h-4 w-4" />
              Create Dataset
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Dataset List */}
          <div className="prism-card overflow-hidden lg:col-span-4">
            <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3.5 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
              Your Datasets ({datasets.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {datasets.map((ds) => {
                const active = selectedDataset?.id === ds.id;
                return (
                  <button
                    key={ds.id}
                    type="button"
                    onClick={() => setSelectedDataset(ds)}
                    className={`flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition ${
                      active
                        ? 'bg-indigo-50/70 dark:bg-indigo-500/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`truncate text-sm font-bold ${
                          active
                            ? 'text-indigo-800 dark:text-indigo-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {ds.name}
                      </p>
                      <p className="mt-1 font-mono text-xs text-slate-400 dark:text-slate-500">
                        {shortId(ds.id, 10)} · {formatDateTime(ds.created_at)}
                      </p>
                    </div>
                    {active && <Badge variant="purple">Active</Badge>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Versions + Preview */}
          <div className="space-y-6 lg:col-span-8">
            {selectedDataset && (
              <div className="prism-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        {selectedDataset.name}
                      </h2>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-400 dark:text-slate-500">
                      {selectedDataset.id}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUploadError(null);
                      setUploadOpen(true);
                    }}
                    className="prism-btn-primary py-2 text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload Version
                  </button>
                </div>

                {loadingVersions ? (
                  <Spinner label="Loading versions…" />
                ) : versions.length === 0 ? (
                  <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No versions uploaded yet. Click <strong>Upload Version</strong> to add v1.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {versions.map((v) => {
                      const active = selectedVersion?.id === v.id;
                      return (
                        <div
                          key={v.id}
                          onClick={() =>
                            void handleSelectVersion(selectedDataset.id, v.version_number)
                          }
                          className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm transition ${
                            active
                              ? 'bg-indigo-50/50 dark:bg-indigo-500/15'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <Badge variant={active ? 'purple' : 'default'}>
                              v{v.version_number}
                            </Badge>
                            <span className="font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                              {v.row_count} rows
                            </span>
                            <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
                              sha256:{v.content_hash.slice(0, 10)}…
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <span className="text-xs text-slate-400 dark:text-slate-500">
                              {formatDateTime(v.created_at)}
                            </span>
                            <CopyButton value={v.id} label="Copy ID" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Version Row Preview */}
            {loadingDetail ? (
              <Spinner label="Loading row preview…" />
            ) : (
              selectedVersion && (
                <div className="prism-card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                      <h3 className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-300">
                        Version v{selectedVersion.version_number} Preview (
                        {selectedVersion.rows_preview.length} of {selectedVersion.row_count} rows)
                      </h3>
                    </div>
                    <code className="text-xs text-slate-400 dark:text-slate-500">
                      {shortId(selectedVersion.id, 14)}
                    </code>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm dark:divide-slate-800">
                      <thead className="bg-slate-50/80 text-xs font-semibold text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">#</th>
                          <th className="px-4 py-3">Input Prompt</th>
                          <th className="px-4 py-3">Expected Output</th>
                          <th className="px-4 py-3">Metadata</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 align-top dark:divide-slate-800">
                        {selectedVersion.rows_preview.map((row, idx) => (
                          <tr
                            key={idx}
                            className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                          >
                            <td className="px-4 py-3.5 font-mono text-xs text-slate-400 dark:text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="max-w-md whitespace-pre-wrap px-4 py-3.5 leading-relaxed text-slate-800 dark:text-slate-200">
                              {row.input}
                            </td>
                            <td className="max-w-xs whitespace-pre-wrap px-4 py-3.5 font-mono text-xs font-medium text-emerald-800 dark:text-emerald-300">
                              {row.expected}
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                              {row.metadata ? JSON.stringify(row.metadata) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Create Dataset Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Dataset"
        subtitle="Create a named dataset container scoped to your project."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateDataset} className="space-y-4">
          {createError && <Alert type="error">{createError}</Alert>}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Dataset Name *
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. support-qa-golden"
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
              value={newProjectId}
              onChange={(e) => setNewProjectId(e.target.value)}
              placeholder="Auto-filled from workspace"
              className="prism-input font-mono text-xs"
            />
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
              {creating ? 'Creating…' : 'Create Dataset'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload JSONL Version Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title={`Upload Version — ${selectedDataset?.name ?? ''}`}
        subtitle='One JSON object per line with "input", "expected", and optional "metadata".'
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleUploadVersion} className="space-y-4">
          {uploadError && <Alert type="error">{uploadError}</Alert>}

          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-medium dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setUploadMode('paste')}
              className={`rounded-lg py-2 transition ${
                uploadMode === 'paste'
                  ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Paste / Edit JSONL
            </button>
            <button
              type="button"
              onClick={() => setUploadMode('file')}
              className={`rounded-lg py-2 transition ${
                uploadMode === 'file'
                  ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Upload .jsonl File
            </button>
          </div>

          {uploadMode === 'file' ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/70 p-8 text-center dark:border-slate-700 dark:bg-slate-900/60">
              <Upload className="mx-auto h-7 w-7 text-indigo-500 dark:text-indigo-400" />
              <p className="mt-2.5 text-sm font-medium text-slate-700 dark:text-slate-300">
                Choose a UTF-8 JSONL file (max 10 MB / 10,000 rows)
              </p>
              <input
                type="file"
                accept=".jsonl,.ndjson,.txt,application/json"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="mt-4 text-xs text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-indigo-600 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-indigo-700 dark:text-slate-400"
              />
              {uploadFile && (
                <p className="mt-3 font-mono text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  {uploadFile.name} ({uploadFile.size.toLocaleString()} bytes)
                </p>
              )}
            </div>
          ) : (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                JSONL Rows (one JSON object per line)
              </label>
              <textarea
                rows={7}
                value={jsonlText}
                onChange={(e) => setJsonlText(e.target.value)}
                className="prism-input font-mono text-xs leading-relaxed"
              />
            </div>
          )}

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="prism-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={uploading} className="prism-btn-primary">
              {uploading ? 'Uploading…' : 'Upload Version'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
