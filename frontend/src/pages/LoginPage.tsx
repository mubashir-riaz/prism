import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogIn, UserPlus, Wand2 } from 'lucide-react';
import { ApiError } from '../api/client';
import { PrismLogo } from '../components/PrismLogo';
import { Alert } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { useWorkspace } from '../context/WorkspaceContext';
import type { UserRole } from '../types/api';

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user, apiKey, login, register, setApiKey } = useWorkspace();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [role, setRole] = useState<UserRole>('member');
  const [apiKeyDraft, setApiKeyDraft] = useState(apiKey);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fillDevSeed = () => {
    setMode('login');
    setEmail('owner@acme.test');
    setPassword('password');
    setOrgSlug('acme');
    setError(null);
    toast('Filled seeded dev credentials (owner@acme.test)', 'info');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        const me = await login({
          email: email.trim(),
          password,
          organization_slug: orgSlug.trim() || undefined,
        });
        if (apiKeyDraft.trim()) {
          setApiKey(apiKeyDraft.trim());
        }
        toast(`Signed in as ${me.email}`, 'success');
        navigate('/');
      } else {
        const created = await register({
          email: email.trim(),
          password,
          full_name: fullName.trim() || null,
          organization_slug: orgSlug.trim(),
          role,
        });
        setSuccess(`Account created for ${created.email}. You can sign in now.`);
        toast('Account registered successfully', 'success');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="prism-card overflow-hidden p-7 shadow-md shadow-slate-200/60 dark:shadow-black/30">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <PrismLogo size={42} className="drop-shadow-xs" />
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                {mode === 'login' ? 'Sign in to Prism' : 'Create an account'}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Access your organization workspace &amp; API keys
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={fillDevSeed}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
            title="Auto-fill owner@acme.test / password / acme"
          >
            <Wand2 className="h-3.5 w-3.5" />
            Dev Seed
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="mb-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-medium dark:bg-slate-800/90">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 transition ${
              mode === 'login'
                ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <LogIn className="h-4 w-4" />
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 rounded-lg py-2 transition ${
              mode === 'register'
                ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <UserPlus className="h-4 w-4" />
            Register
          </button>
        </div>

        {user && (
          <div className="mb-4">
            <Alert type="info">
              Signed in as <strong>{user.email}</strong> ({user.role}).
            </Alert>
          </div>
        )}

        {error && (
          <div className="mb-4">
            <Alert type="error">{error}</Alert>
          </div>
        )}

        {success && (
          <div className="mb-4">
            <Alert type="success">{success}</Alert>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Email address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@acme.test"
              className="prism-input"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Password
            </label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
              className="prism-input"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Full name <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jane Doe"
                className="prism-input"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className={mode === 'login' ? 'sm:col-span-2' : ''}>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Organization slug{' '}
                <span className="font-normal text-slate-400">
                  {mode === 'login' ? '(optional)' : '(required)'}
                </span>
              </label>
              <input
                type="text"
                required={mode === 'register'}
                value={orgSlug}
                onChange={(e) => setOrgSlug(e.target.value)}
                placeholder="acme"
                className="prism-input"
              />
            </div>

            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Role
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="prism-select"
                >
                  <option value="owner">Owner</option>
                  <option value="admin">Admin</option>
                  <option value="member">Member</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>
            )}
          </div>

          {mode === 'login' && (
            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <KeyRound className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                Project API Key <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="password"
                value={apiKeyDraft}
                onChange={(e) => setApiKeyDraft(e.target.value)}
                placeholder="prism_dev_..."
                className="prism-input font-mono text-xs"
              />
            </div>
          )}

          <button type="submit" disabled={submitting} className="prism-btn-primary mt-2 w-full py-3">
            {submitting
              ? mode === 'login'
                ? 'Signing in…'
                : 'Creating account…'
              : mode === 'login'
                ? 'Sign In'
                : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
};
