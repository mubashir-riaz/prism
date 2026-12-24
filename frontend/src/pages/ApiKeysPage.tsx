import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  FolderPlus,
  KeyRound,
  LogIn,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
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

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const ApiKeysPage: React.FC = () => {
  const { toast } = useToast();
  const {
    user,
    projects,
    apiKey,
    projectId,
    environmentId,
    setApiKey,
    setProjectId,
    setEnvironmentId,
    refreshProjects,
  } = useWorkspace();

  const [queryProjectId, setQueryProjectId] = useState(projectId);
  const [activeFilter, setActiveFilter] = useState<'all' | 'true' | 'false'>('all');
  const [keys, setKeys] = useState<APIKeyRead[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create API key modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newProjectId, setNewProjectId] = useState(projectId);
  const [newEnvId, setNewEnvId] = useState(environmentId);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdKey, setCreatedKey] = useState<APIKeyCreateResponse | null>(null);
  const [appliedActive, setAppliedActive] = useState(false);

  // Create Project modal
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [projName, setProjName] = useState('');
  const [projSlug, setProjSlug] = useState('');
  const [slugEditedManually, setSlugEditedManually] = useState(false);
  const [projDescription, setProjDescription] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);

  // Refresh projects whenever this page opens with a signed-in user
  useEffect(() => {
    if (user && projects.length === 0) {
      void refreshProjects();
    }
  }, [user, projects.length, refreshProjects]);

  // Keep selected project synced with workspace/discovered projects
  useEffect(() => {
    if (projects.length > 0) {
      const valid = projects.find((p) => p.id === queryProjectId);
      if (!valid) {
        const preferred = projects.find((p) => p.id === projectId) ?? projects[0];
        setQueryProjectId(preferred.id);
      }
    } else if (projectId && !queryProjectId) {
      setQueryProjectId(projectId);
    }
  }, [projects, projectId, queryProjectId]);

  const selectedModalProject = useMemo(
    () => projects.find((p) => p.id === newProjectId) ?? projects[0] ?? null,
    [projects, newProjectId],
  );

  useEffect(() => {
    if (!newProjectId && projectId) {
      setNewProjectId(projectId);
    }
  }, [projectId, newProjectId]);

  useEffect(() => {
    if (selectedModalProject) {
      const hasEnv = selectedModalProject.environments.some((e) => e.id === newEnvId);
      if (!hasEnv) {
        const defaultEnv =
          selectedModalProject.environments.find((e) => e.is_default) ??
          selectedModalProject.environments[0];
        if (defaultEnv) setNewEnvId(defaultEnv.id);
      }
    } else if (!newEnvId && environmentId) {
      setNewEnvId(environmentId);
    }
  }, [selectedModalProject, newEnvId, environmentId]);

  const envNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) {
      for (const e of p.environments) {
        map.set(e.id, e.name.toUpperCase());
      }
    }
    return map;
  }, [projects]);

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

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setProjectError(null);
    setCreatingProject(true);
    try {
      const created = await api.createProject({
        name: projName.trim(),
        slug: projSlug.trim() || undefined,
        description: projDescription.trim() || null,
      });
      await refreshProjects();
      setProjectId(created.id);
      setQueryProjectId(created.id);
      setNewProjectId(created.id);
      const devEnv =
        created.environments.find((env) => env.is_default) ?? created.environments[0];
      if (devEnv) {
        setEnvironmentId(devEnv.id);
        setNewEnvId(devEnv.id);
      }
      setProjName('');
      setProjSlug('');
      setProjDescription('');
      setSlugEditedManually(false);
      setProjectModalOpen(false);
      toast(`Project "${created.name}" created with DEV, STAGING & PROD environments`, 'success');
    } catch (err) {
      setProjectError(err instanceof ApiError ? err.message : 'Failed to create project.');
    } finally {
      setCreatingProject(false);
    }
  };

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
      toast(
        err instanceof ApiError ? `RBAC rejected: ${err.message}` : 'RBAC check failed',
        'error',
      );
    }
  };

  if (!user) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="API Keys & Access"
          description="Create projects and issue project/environment-scoped machine API keys."
        />
        <EmptyState
          icon={<LogIn className="h-5 w-5" />}
          title="Sign in required"
          description="Managing projects and API keys requires an authenticated OWNER or ADMIN account."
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
        description="Create projects (auto-provisioned with DEV, STAGING & PROD) and issue X-API-Key credentials."
        actions={
          <>
            <button
              type="button"
              onClick={() => void handleAdminPing()}
              className="prism-btn-secondary"
            >
              <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Verify RBAC
            </button>
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setProjectError(null);
                    setProjName('');
                    setProjSlug('');
                    setProjDescription('');
                    setSlugEditedManually(false);
                    setProjectModalOpen(true);
                  }}
                  className="prism-btn-secondary"
                >
                  <FolderPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  New Project
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreateError(null);
                    setCreatedKey(null);
                    setAppliedActive(false);
                    const targetProj = queryProjectId || projectId || projects[0]?.id || '';
                    setNewProjectId(targetProj);
                    const projObj = projects.find((p) => p.id === targetProj);
                    const defaultEnv =
                      projObj?.environments.find((e) => e.id === environmentId) ??
                      projObj?.environments.find((e) => e.is_default) ??
                      projObj?.environments[0];
                    setNewEnvId(defaultEnv?.id || environmentId);
                    setCreateOpen(true);
                  }}
                  className="prism-btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  Create API Key
                </button>
              </>
            )}
          </>
        }
      />

      {!canManage && (
        <Alert type="warning" title="Read-only role">
          You are signed in as <strong>{user.role}</strong>. Only <strong>OWNER</strong> or{' '}
          <strong>ADMIN</strong> users can create projects or manage API keys.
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
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Project
              </label>
              {projects.length > 0 ? (
                <select
                  value={queryProjectId}
                  onChange={(e) => setQueryProjectId(e.target.value)}
                  className="prism-select py-2 text-xs"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.slug}) — {p.id.slice(0, 8)}…
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={queryProjectId}
                  onChange={(e) => setQueryProjectId(e.target.value)}
                  placeholder="Paste Project UUID"
                  className="prism-input py-2 font-mono text-xs"
                />
              )}
            </div>

            <div className="w-40">
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Status
              </label>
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </form>

          <Alert type="info">
            Multiple API keys can stay <strong>Active</strong> on the server at the same time (for
            example, one for your backend app and one for this browser). The{' '}
            <strong>In Browser</strong> badge marks whichever key this dashboard is currently using;
            click <strong>Revoke</strong> to permanently disable any unused key.
          </Alert>

          {error && <Alert type="error">{error}</Alert>}

          {loading ? (
            <Spinner label="Loading API keys…" />
          ) : !queryProjectId.trim() ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="No project selected"
              description="Create a project or select one above to manage its API keys."
            />
          ) : keys.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="h-5 w-5" />}
              title="No API keys yet for this project"
              description="Click 'Create API Key' above to generate your first key for this project."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setCreateError(null);
                    setCreatedKey(null);
                    setAppliedActive(false);
                    setNewProjectId(queryProjectId);
                    setCreateOpen(true);
                  }}
                  className="prism-btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  Create API Key
                </button>
              }
            />
          ) : (
            <div className="prism-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm dark:divide-slate-800">
                  <thead className="bg-slate-50/90 text-xs font-semibold text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3.5">Key Name</th>
                      <th className="px-5 py-3.5">Environment</th>
                      <th className="px-5 py-3.5">Prefix</th>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5">Last Used</th>
                      <th className="px-5 py-3.5">Created</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {keys.map((k) => {
                      const isUsedInBrowser = Boolean(apiKey && apiKey.startsWith(k.key_prefix));
                      const envLabel = envNameById.get(k.environment_id);
                      return (
                        <tr key={k.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {k.name}
                              </span>
                              {isUsedInBrowser && <Badge variant="purple">In Browser</Badge>}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <Badge variant="default">{envLabel || 'ENV'}</Badge>
                          </td>
                          <td className="px-5 py-3.5 font-mono text-xs text-slate-600 dark:text-slate-400">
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
                          <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                            {formatDateTime(k.last_used_at)}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-slate-500 dark:text-slate-400">
                            {formatDateTime(k.created_at)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {k.is_active ? (
                              <button
                                type="button"
                                onClick={() => void handleRevoke(k.id, k.name)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Revoke
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                Revoked {formatDateTime(k.revoked_at)}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create Project Modal */}
      <Modal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        title="Create New Project"
        subtitle="Automatically creates DEV (default), STAGING, and PROD environments for this project."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateProject} className="space-y-4">
          {projectError && <Alert type="error">{projectError}</Alert>}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Project Name *
            </label>
            <input
              type="text"
              required
              value={projName}
              onChange={(e) => {
                const val = e.target.value;
                setProjName(val);
                if (!slugEditedManually) {
                  setProjSlug(toSlug(val));
                }
              }}
              placeholder="e.g. FinFlow AI Support"
              className="prism-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Slug *
            </label>
            <input
              type="text"
              required
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              value={projSlug}
              onChange={(e) => {
                setSlugEditedManually(true);
                setProjSlug(e.target.value);
              }}
              placeholder="finflow-ai-support"
              className="prism-input font-mono text-xs"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Lowercase letters, numbers, and hyphens only. Must be unique within your organization.
            </p>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Description <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea
              rows={2}
              value={projDescription}
              onChange={(e) => setProjDescription(e.target.value)}
              placeholder="What AI features belong to this project?"
              className="prism-input"
            />
          </div>
          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setProjectModalOpen(false)}
              className="prism-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={creatingProject} className="prism-btn-primary">
              {creatingProject ? 'Creating…' : 'Create Project'}
            </button>
          </div>
        </form>
      </Modal>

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
              This plaintext key will never be shown again. Copy it or activate it for this browser
              below. Other existing keys will remain active until you revoke them.
            </Alert>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 font-mono text-xs break-all text-emerald-300 dark:bg-slate-950">
              {createdKey.plaintext_key}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap gap-2">
                <CopyButton value={createdKey.plaintext_key} label="Copy Key" />
                <button
                  type="button"
                  onClick={() => {
                    setApiKey(createdKey.plaintext_key);
                    setAppliedActive(true);
                    toast(
                      'Key set for this browser (previous keys remain valid until revoked)',
                      'success',
                    );
                  }}
                  className="prism-btn-primary py-1.5 text-xs"
                >
                  {appliedActive ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Selected in Browser
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-3.5 w-3.5" />
                      Use in This Browser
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
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Key Name *
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. finflow-dev"
                className="prism-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Project *
              </label>
              {projects.length > 0 ? (
                <select
                  required
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                  className="prism-select text-sm"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.slug})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className="prism-input font-mono text-xs"
                />
              )}
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Environment *
              </label>
              {selectedModalProject && selectedModalProject.environments.length > 0 ? (
                <select
                  required
                  value={newEnvId}
                  onChange={(e) => setNewEnvId(e.target.value)}
                  className="prism-select text-sm"
                >
                  {selectedModalProject.environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name.toUpperCase()}
                      {env.is_default ? ' (default)' : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={newEnvId}
                  onChange={(e) => setNewEnvId(e.target.value)}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  className="prism-input font-mono text-xs"
                />
              )}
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
                {creating ? 'Generating…' : 'Generate Key'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
