import React, { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Database,
  FileText,
  Layers,
  Plus,
  RefreshCw,
  Upload,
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
import type { DatasetOut, DatasetVersionDetail, DatasetVersionOut } from '../types/api';
import { formatDateTime, shortId } from '../utils/format';

const SAMPLE_JSONL = `{"input": "The product arrived on time and works perfectly!", "expected": "POSITIVE", "metadata": {"category": "product"}}
{"input": "Delivery was late and packaging was damaged.", "expected": "NEGATIVE", "metadata": {"category": "logistics"}}`;

export const DatasetsPage: React.FC = () => {
  const { openSettings } = useOutletContext<LayoutOutletContext>();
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
  const [uploadMode, setUploadMode] = useState<'file' | 'paste'>('file');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [jsonlText, setJsonlText] = useState(SAMPLE_JSONL);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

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
    setUploadNotice(null);

    let fileToUpload: File | null = null;
    if (uploadMode === 'file') {
      if (!uploadFile) {
        setUploadError('Please choose a .jsonl file.');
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
      setUploadNotice(
        res.duplicate
          ? `Identical content already exists as Version v${res.version_number} (SHA-256 deduplicated, no duplicate created).`
          : `Uploaded Version v${res.version_number} with ${res.row_count} row(s).`,
      );
      setUploadFile(null);
      await loadVersions(selectedDataset.id);
    } catch (err) {
      setUploadError(err instanceof ApiError ? err.message : 'Failed to upload JSONL version.');
    } finally {
      setUploading(false);
    }
  };

  if (!apiKey) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Datasets</h1>
          <p className="text-sm text-slate-500">
            Manage golden evaluation datasets and SHA-256 deduplicated JSONL versions.
          </p>
        </div>
        <ApiKeyGate title="Configure X-API-Key to manage datasets" onConfigure={openSettings} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Golden Datasets</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Create datasets, upload JSONL files (up to 10 MB / 10,000 rows), and inspect row previews.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDatasets()}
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
              setNewProjectId(projectId);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Dataset
          </button>
        </div>
      </div>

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
          description="Create your first golden dataset (or run `python -m scripts.seed_dataset`) and upload a JSONL file with {input, expected, metadata} rows."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Create Dataset
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Dataset sidebar list */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-2xs lg:col-span-4">
            <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Datasets ({datasets.length})
            </div>
            <div className="divide-y divide-slate-100">
              {datasets.map((ds) => {
                const active = selectedDataset?.id === ds.id;
                return (
                  <button
                    key={ds.id}
                    type="button"
                    onClick={() => setSelectedDataset(ds)}
                    className={`flex w-full items-start justify-between px-4 py-3.5 text-left transition ${
                      active ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`truncate text-sm font-semibold ${
                          active ? 'text-indigo-900' : 'text-slate-900'
                        }`}
                      >
                        {ds.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {shortId(ds.id, 12)} · {formatDateTime(ds.created_at)}
                      </p>
                    </div>
                    {active && <Badge variant="purple">Selected</Badge>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Versions & Preview panel */}
          <div className="space-y-5 lg:col-span-8">
            {selectedDataset && (
              <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-indigo-600" />
                      <h2 className="text-sm font-bold text-slate-900">{selectedDataset.name}</h2>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      ID: {selectedDataset.id}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUploadError(null);
                      setUploadNotice(null);
                      setUploadOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload JSONL Version
                  </button>
                </div>

                {loadingVersions ? (
                  <Spinner label="Loading versions…" />
                ) : versions.length === 0 ? (
                  <div className="px-5 py-8 text-center text-xs text-slate-500">
                    No versions uploaded yet. Click <strong>Upload JSONL Version</strong> to add v1.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {versions.map((v) => {
                      const active = selectedVersion?.id === v.id;
                      return (
                        <div
                          key={v.id}
                          onClick={() => void handleSelectVersion(selectedDataset.id, v.version_number)}
                          className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs transition ${
                            active ? 'bg-indigo-50/50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <Badge variant={active ? 'purple' : 'default'}>v{v.version_number}</Badge>
                            <span className="font-medium text-slate-800">{v.row_count} rows</span>
                            <span className="font-mono text-[11px] text-slate-400">
                              sha256:{v.content_hash.slice(0, 12)}…
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-400">
                              {formatDateTime(v.created_at)}
                            </span>
                            <CopyButton value={v.id} label="Version ID" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Version Detail Row Preview */}
            {loadingDetail ? (
              <Spinner label="Loading row preview…" />
            ) : (
              selectedVersion && (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-slate-500" />
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                        Version v{selectedVersion.version_number} Preview (showing{' '}
                        {selectedVersion.rows_preview.length} of {selectedVersion.row_count} rows)
                      </h3>
                    </div>
                    <code className="text-[11px] text-slate-500">
                      {selectedVersion.id}
                    </code>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">#</th>
                          <th className="px-4 py-2.5">Input</th>
                          <th className="px-4 py-2.5">Expected</th>
                          <th className="px-4 py-2.5">Metadata</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 align-top">
                        {selectedVersion.rows_preview.map((row, idx) => (
                          <tr key={idx}>
                            <td className="px-4 py-3 font-mono text-slate-400">{idx + 1}</td>
                            <td className="max-w-md whitespace-pre-wrap px-4 py-3 text-slate-800">
                              {row.input}
                            </td>
                            <td className="max-w-xs whitespace-pre-wrap px-4 py-3 font-mono text-emerald-800">
                              {row.expected}
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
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
        subtitle="POST /v1/datasets — creates a named dataset container scoped to a project."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateDataset} className="space-y-4">
          {createError && <Alert type="error">{createError}</Alert>}
          <div>
            <label className="block text-xs font-semibold text-slate-700">Dataset Name *</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="sentiment-golden"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Project ID (UUID) *</label>
            <input
              type="text"
              required
              value={newProjectId}
              onChange={(e) => setNewProjectId(e.target.value)}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Auto-filled if traces or datasets exist. You can also set it in Workspace settings.
            </p>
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
              {creating ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload JSONL Version Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title={`Upload Version — ${selectedDataset?.name ?? ''}`}
        subtitle='Each JSONL line must be a JSON object with "input" (string), "expected" (string), and optional "metadata" (object).'
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleUploadVersion} className="space-y-4">
          {uploadError && <Alert type="error">{uploadError}</Alert>}
          {uploadNotice && <Alert type="success">{uploadNotice}</Alert>}

          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setUploadMode('file')}
              className={`rounded-md py-1.5 ${
                uploadMode === 'file' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Upload .jsonl File
            </button>
            <button
              type="button"
              onClick={() => setUploadMode('paste')}
              className={`rounded-md py-1.5 ${
                uploadMode === 'paste' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Paste / Edit JSONL
            </button>
          </div>

          {uploadMode === 'file' ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
              <Upload className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 text-xs text-slate-600">Select a UTF-8 JSONL file (max 10 MB)</p>
              <input
                type="file"
                accept=".jsonl,.ndjson,.txt,application/json"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                className="mt-3 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-indigo-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-indigo-700"
              />
              {uploadFile && (
                <p className="mt-2 font-mono text-xs text-indigo-700">
                  Selected: {uploadFile.name} ({uploadFile.size.toLocaleString()} bytes)
                </p>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700">JSONL Rows</label>
              <textarea
                rows={7}
                value={jsonlText}
                onChange={(e) => setJsonlText(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {uploading ? 'Uploading…' : 'Upload Version'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
