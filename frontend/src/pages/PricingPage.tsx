import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, DollarSign, Search } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { Alert, Badge, EmptyState, Spinner } from '../components/ui';
import type { ModelPricingOut } from '../types/api';
import { formatCost } from '../utils/format';

export const PricingPage: React.FC = () => {
  const [rows, setRows] = useState<ModelPricingOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');

  // Cost estimator state
  const [calcModel, setCalcModel] = useState('');
  const [calcPromptTokens, setCalcPromptTokens] = useState(1000);
  const [calcCompletionTokens, setCalcCompletionTokens] = useState(500);

  useEffect(() => {
    setLoading(true);
    api
      .listPricing()
      .then((data) => {
        setRows(data);
        if (data.length > 0) setCalcModel(`${data[0].provider}/${data[0].model}`);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Failed to load pricing catalogue.');
      })
      .finally(() => setLoading(false));
  }, []);

  const providers = useMemo(
    () => Array.from(new Set(rows.map((r) => r.provider))).sort(),
    [rows],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (providerFilter !== 'all' && r.provider !== providerFilter) return false;
      if (q && !r.model.toLowerCase().includes(q) && !r.provider.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [rows, search, providerFilter]);

  const selectedPricing = useMemo(
    () => rows.find((r) => `${r.provider}/${r.model}` === calcModel) ?? null,
    [rows, calcModel],
  );

  const estimatedCost = useMemo(() => {
    if (!selectedPricing) return null;
    const inCost = (calcPromptTokens / 1000) * Number(selectedPricing.input_price_per_1k);
    const outCost = (calcCompletionTokens / 1000) * Number(selectedPricing.output_price_per_1k);
    return { inCost, outCost, total: inCost + outCost };
  }, [selectedPricing, calcPromptTokens, calcCompletionTokens]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Model Pricing Catalogue</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Public reference pricing (<code>GET /v1/pricing</code>) used by CostService for trace and
          evaluation cost calculations.
        </p>
      </div>

      {error && <Alert type="error">{error}</Alert>}

      {/* Interactive Cost Estimator */}
      {rows.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Calculator className="h-4 w-4 text-indigo-600" />
            <span>Cost Estimator</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600">Model</label>
              <select
                value={calcModel}
                onChange={(e) => setCalcModel(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              >
                {rows.map((r) => (
                  <option key={`${r.provider}/${r.model}`} value={`${r.provider}/${r.model}`}>
                    {r.provider} / {r.model}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Prompt Tokens</label>
              <input
                type="number"
                min={0}
                value={calcPromptTokens}
                onChange={(e) => setCalcPromptTokens(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">Completion Tokens</label>
              <input
                type="number"
                min={0}
                value={calcCompletionTokens}
                onChange={(e) => setCalcCompletionTokens(Math.max(0, Number(e.target.value) || 0))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          {estimatedCost && (
            <div className="mt-4 flex flex-wrap items-center gap-6 rounded-lg bg-slate-50 px-4 py-3 text-xs">
              <span>
                Input: <strong className="font-mono">{formatCost(estimatedCost.inCost)}</strong>
              </span>
              <span>
                Output: <strong className="font-mono">{formatCost(estimatedCost.outCost)}</strong>
              </span>
              <span className="ml-auto text-sm font-bold text-indigo-700">
                Total: <span className="font-mono">{formatCost(estimatedCost.total)}</span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Search & Provider Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search models or providers…"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setProviderFilter('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              providerFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            All ({rows.length})
          </button>
          {providers.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setProviderFilter(p)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                providerFilter === p
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <Spinner label="Loading model pricing…" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<DollarSign className="h-5 w-5" />}
          title="No pricing rows found"
          description="Run `python -m scripts.seed_pricing` in backend/ to populate OpenAI, Anthropic, and Google Gemini pricing."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Provider</th>
                <th className="px-5 py-3">Model</th>
                <th className="px-5 py-3 text-right">Input / 1K tokens</th>
                <th className="px-5 py-3 text-right">Output / 1K tokens</th>
                <th className="px-5 py-3 text-right">Input / 1M</th>
                <th className="px-5 py-3 text-right">Output / 1M</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r) => (
                <tr key={`${r.provider}-${r.model}`} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3">
                    <Badge
                      variant={
                        r.provider === 'openai'
                          ? 'success'
                          : r.provider === 'google'
                            ? 'info'
                            : 'purple'
                      }
                    >
                      {r.provider}
                    </Badge>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-slate-900">{r.model}</td>
                  <td className="px-5 py-3 text-right font-mono text-slate-700">
                    ${Number(r.input_price_per_1k).toFixed(6)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-slate-700">
                    ${Number(r.output_price_per_1k).toFixed(6)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-slate-500">
                    ${(Number(r.input_price_per_1k) * 1000).toFixed(2)}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-slate-500">
                    ${(Number(r.output_price_per_1k) * 1000).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
