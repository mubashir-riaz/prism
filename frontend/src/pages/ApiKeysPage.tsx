import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, KeyRound, LogIn, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api/client';
import {
  Alert,
  Badge,
  CopyButton,
  EmptyState,
  Modal,
  Spinner,
} from '../components/ui';
import { useWorkspace } from '../context/WorkspaceContext';
import type { APIKeyCreateResponse, APIKeyRead } from '../types/api';
import { formatDateTime } from '../utils/format';

export const ApiKeysPage: React.FC = () => {
  const { user, projectId, environmentId, setApiKey, setProjectId, setEnvironmentId } =
    useWorkspace();

  const [queryProjectId, setQueryProjectId] = useState(projectId);
  const [activeFilter, setActiveFilter] = useState<'all' | 'true' | 'false'>('all');
  const [keys, setKeys] = useState<APIKeyRead[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create key modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProjectId, setNewProjectId] = useState(projectId);
  const [newEnvId, setNewEnvId] = useState(environmentId);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdKey, setCreatedKey] = useState<APIKeyCreateResponse | null>(null);
  const [appliedActive, setAppliedActive] = useState(false);

  // Admin ping
  const [pingResult, setPingResult] = useState<string | null>(null);

  useEffect(() => {
    if (projectId && !queryProjectId) setQueryProjectId(projectId);
    if (projectId && !newProjectId) setNewProjectId(projectId);
    if (environmentId && !newEnvId) setNewEnvId(environmentId);
  }, [projectId, environmentId, queryProjectId, newProjectId, newEnvId]);

  const normalizedRole = user?.role?.toLowerCase();
  const canManage = normalizedRole === 'owner' || normalizedRole === 'admin';

  const loadKeys = useCallback(async () => {
    if (!user || !canManage || !queryProjectId.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const list = await api.listKeys({
        project_id: queryProjectId.trim(),
        is_active: activeFilter === 'all' ? undefined : activeFilter === 'true',
      });
      setKeys(list);
      setProjectId(queryProjectId.trim());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load API keys.');
    } finally {
      setLoading(false);
    }
  }, [user, canManage, queryProjectId, activeFilter, setProjectId]);

  useEffect(() => {
    if (user && canManage && queryProjectId.trim()) {
      void loadKeys();
    }
  }, [user, canManage, queryProjectId, activeFilter, loadKeys]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    setAppliedActive(false);
    try {
      const res = await api.createKey({
        name: newName.trim(),
        project_id: newProjectId.trim(),
        environment_id: newEnvId.trim(),
      });
      setCreatedKey(res);
      setProjectId(res.project_id);
      setEnvironmentId(res.environment_id);
      setQueryProjectId(res.project_id);
      setNewName('');
      await loadKeys();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Failed to create API key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (keyId: string) => {
    if (!window.confirm('Revoke this API key immediately? This cannot be undone.')) return;
    setError(null);
    try {
      await api.revokeKey(keyId);
      await loadKeys();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to revoke key.');
    }
  };

  const handleAdminPing = async () => {
    setPingResult(null);
    try {
      const res = await api.adminPing();
      setPingResult(`RBAC OK — pong=${String(res.pong)}, role=${res.role}`);
    } catch (err) {
      setPingResult(err instanceof ApiError ? `RBAC Rejected: ${err.message}` : 'Ping failed');
    }
  };

  if (!user) {
    return (
      <div className="space-y-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">API Keys</h1>
          <p className="text-sm text-slate-500">
            Create, inspect, and revoke project/environment-scoped machine API keys.
          </p>
        </div>
        <EmptyState
          icon={<LogIn className="h-5 w-5" />}
          title="Sign in required"
          description="API key management (/v1/keys) requires a signed-in OWNER or ADMIN user authenticated via Bearer JWT."
          action={
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <LogIn className="h-3.5 w-3.5" />
              Go to Sign In
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">API Keys &amp; Access</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Manage <code>X-API-Key</code> credentials scoped to a project &amp; environment.
            Plaintext keys are shown once at creation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleAdminPing()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
            Test Admin RBAC
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setCreatedKey(null);
                setAppliedActive(false);
                setNewProjectId(queryProjectId || projectId);
                setNewEnvId(environmentId);
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Create API Key
            </button>
          )}
        </div>
      </div>

      {pingResult && (
        <Alert type={pingResult.startsWith('RBAC OK') ? 'success' : 'error'} onDismiss={() => setPingResult(null)}>
          {pingResult}
        </Alert>
      )}

      {!canManage && (
        <Alert type="warning" title="Insufficient Role">
          You are signed in as <strong>{user.role}</strong>. Creating, listing, or revoking API
          keys requires <strong>OWNER</strong> or <strong>ADMIN</strong> role.
        </Alert>
      )}

      {canManage && (
        <>
          {/* Project filter bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadKeys();
            }}
            className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
          >
            <div className="min-w-[280px] flex-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Project ID (UUID)
              </label>
              <input
                type="text"
                required
                value={queryProjectId}
                onChange={(e) => setQueryProjectId(e.target.value)}
                placeholder="Paste Project UUID (auto-filled once a trace/dataset is loaded)"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Status
              </label>
              <select
                value={activeFilter}
                onChange={(e) => setActiveFilter(e.target.value as 'all' | 'true' | 'false')}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All</option>
                <option value="true">Active only</option>
                <option value="false">Revoked only</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={loading || !queryProjectId.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Load Keys
            </button>
          </form>

          {error && <Alert type="error">{error}</Alert>}

          {loading ? (
            <Spinner label="Loading API keys…" />
          ) : !queryProjectId.trim() ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="Enter a Project ID"
              description="Enter a Project UUID above to list its API keys (or paste an existing X-API-Key in Workspace Settings so Prism can auto-discover your Project ID from traces/datasets)."
            />
          ) : keys.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="No API keys found"
              description="No keys matched your filter for this project."
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Prefix</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Last Used</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {keys.map((k) => (
                      <tr key={k.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900">{k.name}</td>
                        <td className="px-4 py-3 font-mono text-slate-700">{k.key_prefix}…</td>
                        <td className="px-4 py-3">
                          {k.is_active ? (
                            <Badge variant="success">Active</Badge>
                          ) : (
                            <Badge variant="danger">Revoked</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {formatDateTime(k.last_used_at)}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {formatDateTime(k.created_at)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {k.is_active ? (
                            <button
                              type="button"
                              onClick={() => void handleRevoke(k.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Revoke
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              Revoked {formatDateTime(k.revoked_at)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create API Key Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create API Key"
        subtitle="POST /v1/keys — plaintext secret is returned once and never stored."
        maxWidthClass="max-w-lg"
      >
        {createdKey ? (
          <div className="space-y-4">
            <Alert type="warning" title="Copy your API key now">
              This plaintext key will never be shown again. Store it securely or activate it in your
              browser workspace immediately.
            </Alert>
            <div className="rounded-lg border border-slate-200 bg-slate-900 p-3.5 font-mono text-xs text-emerald-300 break-all">
              {createdKey.plaintext_key}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <CopyButton value={createdKey.plaintext_key} label="Copy Plaintext Key" />
                <button
                  type="button"
                  onClick={() => {
                    setApiKey(createdKey.plaintext_key);
                    setAppliedActive(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  {appliedActive ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Active in Workspace
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-3.5 w-3.5" />
                      Use as Active Key
                    </>
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-medium text-slate-700"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateKey} className="space-y-4">
            {createError && <Alert type="error">{createError}</Alert>}
            <div>
              <label className="block text-xs font-semibold text-slate-700">Key Name *</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="frontend-dev-key"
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
                value={newProjectId}
                onChange={(e) => setNewProjectId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Environment ID (UUID) *
              </label>
              <input
                type="text"
                required
                value={newEnvId}
                onChange={(e) => setNewEnvId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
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
                {creating ? 'Creating…' : 'Generate Key'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
