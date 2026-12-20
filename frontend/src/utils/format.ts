export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatCost(cost: string | number | null | undefined): string {
  if (cost === null || cost === undefined || cost === '') return '—';
  const num = typeof cost === 'string' ? Number(cost) : cost;
  if (Number.isNaN(num)) return String(cost);
  if (num === 0) return '$0.000000';
  if (Math.abs(num) < 0.01) return `$${num.toFixed(6)}`;
  return `$${num.toFixed(4)}`;
}

export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms} ms`;
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return '—';
  return `${(score * 100).toFixed(1)}%`;
}

export function formatSignedDelta(delta: number | null | undefined, digits = 3): string {
  if (delta === null || delta === undefined) return '—';
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(digits)}`;
}

export function formatSignedPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

export function shortId(id: string | null | undefined, len = 8): string {
  if (!id) return '—';
  return id.length > len ? `${id.slice(0, len)}…` : id;
}

export function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length <= 16) return `${key.slice(0, 6)}••••`;
  return `${key.slice(0, 14)}••••${key.slice(-4)}`;
}
