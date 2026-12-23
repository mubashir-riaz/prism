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
  PageHeader,
  Spinner,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { APIKeyCreateResponse, APIKeyRead } from '../types/api';
import { formatDateTime } from '../utils/format';

export const ApiKeysPage: React.FC = () => {
  const { toast } = useToast();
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
      toast(`API key "${res.name}" generated`, 'success');
      await loadKeys();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Failed to create API key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (keyId: string, keyName: string) => {
    if (!window.confirm(`Revoke API key "${keyName}" immediately? This cannot be undone.`)) return;
    setError(null);
    try {
      await api.revokeKey(keyId);
      toast(`API key "${keyName}" revoked`, 'info');
      await loadKeys();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to revoke key.');
    }
  };

  const handleAdminPing = async () => {
    try {
      const res = await api.adminPing();
      toast(`RBAC verified — role: ${res.role}`, 'success');
    } catch (err) {
      toast(err instanceof ApiError ? `RBAC rejected: ${err.message}` : 'RBAC check failed', 'error');
    }
  };

  if (!user) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="API Keys & Access"
          description="Create, inspect, and revoke project- and environment-scoped machine API keys."
        />
        <EmptyState
          icon={<LogIn className="h-5 w-5" />}
          title="Sign in required"
          description="Managing API keys requires an authenticated OWNER or ADMIN account."
          action={
            <Link to="/login" className="prism-btn-primary">
              <LogIn className="h-4 w-4" />
              Sign In
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="API Keys & Access"
        description="Issue X-API-Key credentials scoped to a project & environment. Plaintext secrets are revealed once upon creation."
        actions={
          <>
            <button
              type="button"
              onClick={() => void handleAdminPing()}
              className="prism-btn-secondary"
            >
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              Verify RBAC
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
                className="prism-btn-primary"
              >
                <Plus className="h-4 w-4" />
                Create API Key
              </button>
            )}
          </>
        }
      />

      {!canManage && (
        <Alert type="warning" title="Read-only role">
          You are signed in as <strong>{user.role}</strong>. Only <strong>OWNER</strong> or{' '}
          <strong>ADMIN</strong> users can create, view, or revoke API keys.
        </Alert>
      )}

      {canManage && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadKeys();
            }}
            className="prism-card flex flex-wrap items-end gap-3.5 p-4.5"
          >
            <div className="min-w-[260px] flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Project ID (UUID)
              </label>
              <input
                type="text"
                required
                value={queryProjectId}
                onChange={(e) => setQueryProjectId(e.target.value)}
                placeholder="Paste Project UUID (auto-filled once connected)"
                className="prism-input py-2 font-mono text-xs"
              />
            </div>

            <div className="w-40">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Status</label>
              <select
                value={activeFilter}
                onChange={(e) => setActiveFilter(e.target.value as 'all' | 'true' | 'false')}
                className="prism-select py-2 text-xs"
              >
                <option value="all">All keys</option>
                <option value="true">Active only</option>
                <option value="false">Revoked only</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={loading || !queryProjectId.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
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
              description="Enter a Project UUID above to view its keys, or click Create API Key to generate a new credential."
            />
          ) : keys.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="No API keys found"
              description="No keys matched your filter for this project."
            />
          ) : (
            <div className="prism-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm">
                  <thead className="bg-slate-50/90 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5">Key Name</th>
                      <th className="px-5 py-3.5">Prefix</th>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5">Last Used</th>
                      <th className="px-5 py-3.5">Created</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {keys.map((k) => (
                      <tr key={k.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 font-semibold text-slate-900">{k.name}</td>
                        <td className="px-5 py-3.5 font-mono text-xs text-slate-600">
                          {k.key_prefix}…
                        </td>
                        <td className="px-5 py-3.5">
                          {k.is_active ? (
                            <Badge dot variant="success">
                              Active
                            </Badge>
                          ) : (
                            <Badge dot variant="danger">
                              Revoked
                            </Badge>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-500">
                          {formatDateTime(k.last_used_at)}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-500">
                          {formatDateTime(k.created_at)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {k.is_active ? (
                            <button
                              type="button"
                              onClick={() => void handleRevoke(k.id, k.name)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Revoke
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">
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
        subtitle="The plaintext key is returned once and stored only as a SHA-256 hash."
        maxWidthClass="max-w-lg"
      >
        {createdKey ? (
          <div className="space-y-4">
            <Alert type="warning" title="Save this key now">
              This plaintext key will never be shown again. Copy it or activate it directly in your
              workspace below.
            </Alert>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 font-mono text-xs break-all text-emerald-300">
              {createdKey.plaintext_key}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap gap-2">
                <CopyButton value={createdKey.plaintext_key} label="Copy Key" />
                <button
                  type="button"
                  onClick={() => {
                    setApiKey(createdKey.plaintext_key);
                    setAppliedActive(true);
                    toast('API key activated in Workspace', 'success');
                  }}
                  className="prism-btn-primary py-1.5 text-xs"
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
                className="prism-btn-secondary py-1.5 text-xs"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateKey} className="space-y-4">
            {createError && <Alert type="error">{createError}</Alert>}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Key Name *
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. frontend-dev-key"
                className="prism-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Project ID (UUID) *
              </label>
              <input
                type="text"
                required
                value={newProjectId}
                onChange={(e) => setNewProjectId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="prism-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Environment ID (UUID) *
              </label>
              <input
                type="text"
                required
                value={newEnvId}
                onChange={(e) => setNewEnvId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                className="prism-input font-mono text-xs"
              />
            </div>
            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="prism-btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={creating} className="prism-btn-primary">
                {creating ? 'Generating…' : 'Generate Key'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
