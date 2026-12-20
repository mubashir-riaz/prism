import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  Database,
  DollarSign,
  GitCompare,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Play,
  RefreshCw,
  Settings2,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { maskApiKey } from '../utils/format';
import { Badge, Modal } from './ui';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/traces', label: 'Traces', icon: Activity },
  { to: '/datasets', label: 'Datasets', icon: Database },
  { to: '/eval-configs', label: 'Eval Configs', icon: Sliders },
  { to: '/eval-runs', label: 'Eval Runs', icon: Play },
  { to: '/compare', label: 'Compare Runs', icon: GitCompare },
  { to: '/keys', label: 'API Keys', icon: KeyRound },
  { to: '/pricing', label: 'Model Pricing', icon: DollarSign },
];

export const Layout: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    apiKey,
    projectId,
    environmentId,
    backendHealthy,
    dbReady,
    logout,
    setApiKey,
    setProjectId,
    setEnvironmentId,
    refreshHealth,
  } = useWorkspace();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftKey, setDraftKey] = useState(apiKey);
  const [draftProjectId, setDraftProjectId] = useState(projectId);
  const [draftEnvId, setDraftEnvId] = useState(environmentId);

  const openSettings = () => {
    setDraftKey(apiKey);
    setDraftProjectId(projectId);
    setDraftEnvId(environmentId);
    setSettingsOpen(true);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    setApiKey(draftKey);
    setProjectId(draftProjectId);
    setEnvironmentId(draftEnvId);
    setSettingsOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-slate-800 bg-slate-900 text-slate-200">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-800 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <Link to="/" className="text-base font-bold tracking-tight text-white">
              Prism
            </Link>
            <p className="text-[11px] text-slate-400">LLM Eval & Observability</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom Status & User */}
        <div className="border-t border-slate-800 p-3 space-y-2.5">
          <button
            type="button"
            onClick={openSettings}
            className="flex w-full items-center justify-between rounded-lg bg-slate-800/80 px-3 py-2 text-left text-xs transition hover:bg-slate-800"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-medium text-slate-200">
                <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
                <span>X-API-Key</span>
              </div>
              <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                {apiKey ? maskApiKey(apiKey) : 'Not configured'}
              </p>
            </div>
            <Settings2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </button>

          {user ? (
            <div className="flex items-center justify-between rounded-lg bg-slate-800/40 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-white">
                  {user.full_name || user.email}
                </p>
                <p className="truncate text-[11px] text-slate-400">{user.role}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/login');
                }}
                title="Sign out"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 hover:text-white"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign In / Register</span>
            </Link>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col pl-60">
        {/* Topbar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/90 px-6 backdrop-blur-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void refreshHealth()}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
              title="Click to re-check backend /health and /health/ready"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  backendHealthy && dbReady
                    ? 'bg-emerald-500'
                    : backendHealthy
                      ? 'bg-amber-500'
                      : backendHealthy === false
                        ? 'bg-rose-500'
                        : 'bg-slate-400'
                }`}
              />
              <span>
                {backendHealthy === null
                  ? 'Checking API…'
                  : backendHealthy && dbReady
                    ? 'API & DB Ready'
                    : backendHealthy
                      ? 'API Up · DB Unready'
                      : 'API Offline'}
              </span>
              <RefreshCw className="h-3 w-3 text-slate-400" />
            </button>

            {projectId && (
              <span className="hidden items-center gap-1.5 text-xs text-slate-500 lg:inline-flex">
                <span>Project:</span>
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                  {projectId.slice(0, 8)}…
                </code>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {apiKey ? (
              <Badge variant="success">API Key Active</Badge>
            ) : (
              <button
                type="button"
                onClick={openSettings}
                className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
              >
                Set API Key
              </button>
            )}

            {user ? (
              <Badge variant="purple">
                {user.email} ({user.role})
              </Badge>
            ) : (
              <Link
                to="/login"
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Sign In
              </Link>
            )}

            <button
              type="button"
              onClick={openSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Workspace</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">
          <Outlet context={{ openSettings }} />
        </main>
      </div>

      {/* Workspace Connection Settings Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Workspace Connection Settings"
        subtitle="Prism uses X-API-Key for traces, datasets, and evals, and Bearer JWT for user auth and API key management."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Active X-API-Key
            </label>
            <input
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="prism_dev_..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Stored in browser localStorage. Generated by <code>python -m scripts.seed_data</code>{' '}
              or created on the API Keys page.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Default Project ID (UUID)
              </label>
              <input
                type="text"
                value={draftProjectId}
                onChange={(e) => setDraftProjectId(e.target.value)}
                placeholder="Auto-filled from traces/datasets"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Default Environment ID (UUID)
              </label>
              <input
                type="text"
                value={draftEnvId}
                onChange={(e) => setDraftEnvId(e.target.value)}
                placeholder="Auto-filled from traces"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            Tip: Once an active API key is set and any trace or dataset is loaded, Project ID and
            Environment ID are automatically discovered and pre-filled across forms.
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => {
                setDraftKey('');
                setDraftProjectId('');
                setDraftEnvId('');
              }}
              className="text-xs font-medium text-rose-600 hover:text-rose-700"
            >
              Clear saved values
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-xs hover:bg-indigo-700"
              >
                Save Connection
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export interface LayoutOutletContext {
  openSettings: () => void;
}
