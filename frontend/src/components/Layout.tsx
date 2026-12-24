import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  CheckCircle2,
  CircleDashed,
  Database,
  DollarSign,
  GitCompare,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Play,
  RefreshCw,
  Settings2,
  Sliders,
  Sun,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { maskApiKey } from '../utils/format';
import { PrismLogo } from './PrismLogo';
import { Modal } from './ui';

interface NavGroup {
  label: string;
  items: {
    to: string;
    label: string;
    hint: string;
    icon: React.ComponentType<{ className?: string }>;
    end?: boolean;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Home',
    items: [
      { to: '/', label: 'Overview', hint: 'Health & summary', icon: LayoutDashboard, end: true },
    ],
  },
  {
    label: 'Observe',
    items: [
      { to: '/traces', label: 'Traces', hint: 'Prompt & cost logs', icon: Activity },
      { to: '/pricing', label: 'Model Pricing', hint: 'Rates & estimator', icon: DollarSign },
    ],
  },
  {
    label: 'Evaluate',
    items: [
      { to: '/datasets', label: 'Datasets', hint: 'Golden JSONL tests', icon: Database },
      { to: '/eval-configs', label: 'Eval Configs', hint: 'Grading & rubrics', icon: Sliders },
      { to: '/eval-runs', label: 'Eval Runs', hint: 'Execute & inspect', icon: Play },
      { to: '/compare', label: 'Compare Runs', hint: 'Regression gate', icon: GitCompare },
    ],
  },
  {
    label: 'Access',
    items: [
      { to: '/keys', label: 'API Keys', hint: 'Machine keys & RBAC', icon: KeyRound },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Overview',
  '/traces': 'Traces',
  '/pricing': 'Model Pricing',
  '/datasets': 'Datasets',
  '/eval-configs': 'Evaluator Configs',
  '/eval-runs': 'Evaluation Runs',
  '/compare': 'Compare Runs',
  '/keys': 'API Keys',
  '/login': 'Sign In',
};

export const Layout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();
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

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);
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
    toast('Workspace connection settings saved', 'success');
  };

  const handleHealthClick = async () => {
    setCheckingHealth(true);
    await refreshHealth();
    setCheckingHealth(false);
    toast('Backend health status refreshed', 'info');
  };

  const currentTitle = location.pathname.startsWith('/eval-runs/')
    ? 'Evaluation Run Detail'
    : ROUTE_TITLES[location.pathname] || 'Prism';

  const initials = user
    ? (user.full_name || user.email)
        .split(/[\s@._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || '')
        .join('')
    : '';

  const renderSidebarBody = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col bg-white transition-colors dark:bg-[#0F172A]">
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5 dark:border-slate-800/90">
        <Link to="/" onClick={onNavigate} className="flex items-center gap-3">
          <PrismLogo size={36} className="drop-shadow-xs" />
          <div>
            <span className="block font-[var(--font-display)] text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              Prism
            </span>
            <span className="block text-[11px] font-medium text-slate-400 dark:text-slate-400">
              AI Observability &amp; Evals
            </span>
          </div>
        </Link>
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3.5 py-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
              {group.label}
            </p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30'
                          : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`h-4 w-4 shrink-0 transition ${
                            isActive
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : 'text-slate-400 group-hover:text-slate-700 dark:text-slate-500 dark:group-hover:text-slate-200'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <span className="block leading-tight">{item.label}</span>
                        </div>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Workspace & User Footer */}
      <div className="space-y-2.5 border-t border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800/90 dark:bg-slate-900/50">
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openSettings();
          }}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/40 dark:hover:bg-slate-800/80"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <span
                className={`h-2 w-2 rounded-full ${apiKey ? 'bg-emerald-500' : 'bg-amber-400'}`}
              />
              <span>Project API Key</span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {apiKey ? maskApiKey(apiKey) : 'Click to connect…'}
            </p>
          </div>
          <Settings2 className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        {user ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {user.full_name || user.email}
                </p>
                <p className="truncate text-[11px] font-medium text-slate-400 uppercase">
                  {user.role}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                logout();
                toast('Signed out', 'info');
                navigate('/login');
              }}
              title="Sign out"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <Link
            to="/login"
            onClick={onNavigate}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Sign In / Register</span>
          </Link>
        )}
      </div>
    </div>
  );

  const connectedCount = (user ? 1 : 0) + (apiKey ? 1 : 0);

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-slate-900 transition-colors duration-200 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200/80 lg:block dark:border-slate-800/90">
        {renderSidebarBody()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[2px] lg:hidden dark:bg-black/70"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="fixed inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Topbar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md transition-colors sm:px-8 dark:border-slate-800/90 dark:bg-[#0F172A]/85">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm">
              <span className="hidden font-medium text-slate-400 sm:inline">Prism</span>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-600">/</span>
              <span className="font-semibold text-slate-900 dark:text-white">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Live Health Status */}
            <button
              type="button"
              onClick={() => void handleHealthClick()}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50/90 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
              title="Click to check backend /health and /health/ready"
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
              <span className="hidden sm:inline">
                {backendHealthy === null
                  ? 'Checking…'
                  : backendHealthy && dbReady
                    ? 'API & DB Ready'
                    : backendHealthy
                      ? 'API Up · DB Issue'
                      : 'API Offline'}
              </span>
              <RefreshCw
                className={`h-3 w-3 text-slate-400 ${checkingHealth ? 'animate-spin' : ''}`}
              />
            </button>

            {/* Dark / Light Theme Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden md:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="hidden md:inline">Dark</span>
                </>
              )}
            </button>

            {/* Workspace Connection Button */}
            <button
              type="button"
              onClick={openSettings}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                connectedCount === 2
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/20'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{connectedCount === 2 ? 'Connected' : `Setup (${connectedCount}/2)`}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-8">
          <Outlet context={{ openSettings }} />
        </main>
      </div>

      {/* Guided Workspace Connection Settings Modal */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Workspace Connection"
        subtitle="Connect your Project API Key so Prism can load traces, datasets, and evaluations."
        maxWidthClass="max-w-lg"
      >
        <div className="mb-5 grid grid-cols-2 gap-2.5">
          <div
            className={`flex items-center gap-2.5 rounded-xl border p-3 text-xs ${
              user
                ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400'
            }`}
          >
            {user ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <CircleDashed className="h-4 w-4 shrink-0 text-slate-400" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">Account (JWT)</p>
              <p className="truncate text-[11px] opacity-80">
                {user ? user.email : 'Not signed in'}
              </p>
            </div>
          </div>
          <div
            className={`flex items-center gap-2.5 rounded-xl border p-3 text-xs ${
              apiKey
                ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                : 'border-amber-200 bg-amber-50/60 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
            }`}
          >
            {apiKey ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <CircleDashed className="h-4 w-4 shrink-0 text-amber-500" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">Project API Key</p>
              <p className="truncate text-[11px] opacity-80">
                {apiKey ? 'Active' : 'Required for evals'}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Active X-API-Key
            </label>
            <input
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="prism_dev_..."
              className="prism-input font-mono text-xs"
            />
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Saved locally in your browser. Create one anytime on the{' '}
              <Link
                to="/keys"
                onClick={() => setSettingsOpen(false)}
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                API Keys
              </Link>{' '}
              page.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Default Project ID
              </label>
              <input
                type="text"
                value={draftProjectId}
                onChange={(e) => setDraftProjectId(e.target.value)}
                placeholder="Auto-filled once connected"
                className="prism-input font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Default Environment ID
              </label>
              <input
                type="text"
                value={draftEnvId}
                onChange={(e) => setDraftEnvId(e.target.value)}
                placeholder="Auto-filled from traces"
                className="prism-input font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setDraftKey('');
                setDraftProjectId('');
                setDraftEnvId('');
              }}
              className="text-xs font-medium text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300"
            >
              Clear saved values
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="prism-btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" className="prism-btn-primary">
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
