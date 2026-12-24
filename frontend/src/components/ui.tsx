import React, { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, KeyRound, Loader2, X } from 'lucide-react';
import { useToast } from '../context/ToastContext';

export const PageHeader: React.FC<{
  title: string;
  description: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, description, badge, actions }) => (
  <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2.5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {title}
        </h1>
        {badge}
      </div>
      <p className="max-w-2xl text-sm leading-relaxed text-slate-500 dark:text-slate-400">
        {description}
      </p>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
  </div>
);

export const Spinner: React.FC<{ label?: string }> = ({ label }) => (
  <div className="flex flex-col items-center justify-center gap-3 py-14 text-sm text-slate-500 dark:text-slate-400">
    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
      <Loader2 className="h-5 w-5 animate-spin" />
    </div>
    {label && <span className="font-medium text-slate-600 dark:text-slate-300">{label}</span>}
  </div>
);

export const Badge: React.FC<{
  children: React.ReactNode;
  variant?: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'purple';
  dot?: boolean;
  className?: string;
}> = ({ children, variant = 'default', dot = false, className = '' }) => {
  const styles: Record<string, string> = {
    default:
      'bg-slate-100 text-slate-700 ring-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
    success:
      'bg-emerald-50 text-emerald-700 ring-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30',
    warning:
      'bg-amber-50 text-amber-800 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30',
    danger:
      'bg-rose-50 text-rose-700 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30',
    info:
      'bg-sky-50 text-sky-700 ring-sky-200/80 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30',
    purple:
      'bg-indigo-50 text-indigo-700 ring-indigo-200/80 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30',
  };
  const dotStyles: Record<string, string> = {
    default: 'bg-slate-400',
    success: 'bg-emerald-500 dark:bg-emerald-400',
    warning: 'bg-amber-500 dark:bg-amber-400',
    danger: 'bg-rose-500 dark:bg-rose-400',
    info: 'bg-sky-500 dark:bg-sky-400',
    purple: 'bg-indigo-500 dark:bg-indigo-400',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${styles[variant]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotStyles[variant]}`} />}
      {children}
    </span>
  );
};

export const Alert: React.FC<{
  type?: 'error' | 'success' | 'info' | 'warning';
  title?: string;
  children: React.ReactNode;
  onDismiss?: () => void;
}> = ({ type = 'info', title, children, onDismiss }) => {
  const styles = {
    error:
      'border-rose-200/90 bg-rose-50/90 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200',
    success:
      'border-emerald-200/90 bg-emerald-50/90 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200',
    warning:
      'border-amber-200/90 bg-amber-50/90 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200',
    info:
      'border-indigo-200/80 bg-indigo-50/70 text-indigo-950 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200',
  };
  const iconStyles = {
    error: 'text-rose-600 dark:text-rose-400',
    success: 'text-emerald-600 dark:text-emerald-400',
    warning: 'text-amber-600 dark:text-amber-400',
    info: 'text-indigo-600 dark:text-indigo-400',
  };
  return (
    <div className={`flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm ${styles[type]}`}>
      {type === 'success' ? (
        <CheckCircle2 className={`mt-0.5 h-4 w-4 shrink-0 ${iconStyles[type]}`} />
      ) : (
        <AlertCircle className={`mt-0.5 h-4 w-4 shrink-0 ${iconStyles[type]}`} />
      )}
      <div className="min-w-0 flex-1 leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? 'mt-0.5 text-[13px] opacity-95' : 'text-[13px]'}>{children}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-lg p-1 opacity-60 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};

export const CopyButton: React.FC<{
  value: string;
  label?: string;
  className?: string;
}> = ({ value, label, className = '' }) => {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast(label ? `${label} copied to clipboard` : 'Copied to clipboard', 'info');
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast('Could not copy to clipboard', 'error');
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white ${className}`}
      title="Copy to clipboard"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Copy className="h-3.5 w-3.5 text-slate-400" />
      )}
      {label && <span>{copied ? 'Copied' : label}</span>}
    </button>
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidthClass = 'max-w-2xl', children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px] dark:bg-black/70"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#111827] ${maxWidthClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/60 px-6 py-4.5 dark:border-slate-800 dark:bg-slate-900/70">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300/90 bg-white px-6 py-14 text-center dark:border-slate-700/80 dark:bg-[#111827]">
    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-400 dark:ring-indigo-500/25">
      {icon}
    </div>
    <h3 className="text-base font-bold text-slate-900 dark:text-white">{title}</h3>
    <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
      {description}
    </p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const ApiKeyGate: React.FC<{
  title?: string;
  onConfigure: () => void;
}> = ({ title = 'Connect your Project API Key', onConfigure }) => (
  <EmptyState
    icon={<KeyRound className="h-5 w-5" />}
    title={title}
    description="Prism scopes traces, datasets, and evaluations to a project & environment using your X-API-Key. Add your key once in Workspace Settings to unlock this section."
    action={
      <button type="button" onClick={onConfigure} className="prism-btn-primary">
        <KeyRound className="h-4 w-4" />
        Open Workspace Settings
      </button>
    }
  />
);
