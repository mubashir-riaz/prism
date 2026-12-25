import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, DollarSign, Search } from 'lucide-react';
import { api, ApiError } from '../api/client';
import { Alert, Badge, EmptyState, PageHeader, Spinner } from '../components/ui';
import type { ModelPricingOut } from '../types/api';
import { formatCost } from '../utils/format';

export const PricingPage: React.FC = () => {
  const [rows, setRows] = useState<ModelPricingOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('all');

  const [calcModel, setCalcModel] = useState('');
  const [calcPromptTokens, setCalcPromptTokens] = useState(10000);
  const [calcCompletionTokens, setCalcCompletionTokens] = useState(2500);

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
      <PageHeader
        title="Model Pricing"
        description="Reference token rates used automatically by Prism to calculate trace and evaluation spend."
        badge={<Badge variant="default">{rows.length} models</Badge>}
      />

      {error && <Alert type="error">{error}</Alert>}

      {/* Interactive Cost Estimator */}
      {rows.length > 0 && (
        <div className="prism-card p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                <Calculator className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Cost Estimator
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Estimate spend before switching models or running large datasets
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {[
                { label: '1K / 500', p: 1000, c: 500 },
                { label: '10K / 2.5K', p: 10000, c: 2500 },
                { label: '100K / 25K', p: 100000, c: 25000 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setCalcPromptTokens(preset.p);
                    setCalcCompletionTokens(preset.c);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-300"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Model
              </label>
              <select
                value={calcModel}
                onChange={(e) => setCalcModel(e.target.value)}
                className="prism-select font-mono text-xs"
              >
                {rows.map((r) => (
                  <option key={`${r.provider}/${r.model}`} value={`${r.provider}/${r.model}`}>
                    {r.provider} / {r.model}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Prompt Tokens
              </label>
              <input
                type="number"
                min={0}
                value={calcPromptTokens}
                onChange={(e) => setCalcPromptTokens(Math.max(0, Number(e.target.value) || 0))}
                className="prism-input font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Completion Tokens
              </label>
              <input
                type="number"
                min={0}
                value={calcCompletionTokens}
                onChange={(e) => setCalcCompletionTokens(Math.max(0, Number(e.target.value) || 0))}
                className="prism-input font-mono text-xs"
              />
            </div>
          </div>

          {estimatedCost && (
            <div className="mt-5 flex flex-wrap items-center gap-6 rounded-xl border border-indigo-100 bg-indigo-50/50 px-5 py-3.5 text-sm tabular-nums dark:border-indigo-500/25 dark:bg-indigo-500/10">
              <span className="text-slate-600 dark:text-slate-300">
                Input:{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {formatCost(estimatedCost.inCost)}
                </strong>
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                Output:{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {formatCost(estimatedCost.outCost)}
                </strong>
              </span>
              <span className="ml-auto text-base font-bold text-indigo-700 dark:text-indigo-300">
                Estimated Total:{' '}
                <span className="font-mono">{formatCost(estimatedCost.total)}</span>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Search & Provider Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search models or providers…"
            className="prism-input pl-10"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setProviderFilter('all')}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              providerFilter === 'all'
                ? 'bg-slate-900 text-white shadow-2xs dark:bg-indigo-600'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            All ({rows.length})
          </button>
          {providers.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setProviderFilter(p)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold capitalize transition ${
                providerFilter === p
                  ? 'bg-slate-900 text-white shadow-2xs dark:bg-indigo-600'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800'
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
          description="Seed the pricing catalogue with `python -m scripts.seed_pricing` to populate OpenAI, Anthropic, and Google rates."
        />
      ) : (
        <div className="prism-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200/80 text-left text-sm dark:divide-slate-800">
              <thead className="bg-slate-50/90 text-xs font-semibold text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Provider</th>
                  <th className="px-5 py-3.5">Model</th>
                  <th className="px-5 py-3.5 text-right">Input / 1K</th>
                  <th className="px-5 py-3.5 text-right">Output / 1K</th>
                  <th className="px-5 py-3.5 text-right">Input / 1M</th>
                  <th className="px-5 py-3.5 text-right">Output / 1M</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {filtered.map((r) => (
                  <tr
                    key={`${r.provider}-${r.model}`}
                    className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-5 py-3.5">
                      <Badge
                        variant={
                          r.provider === 'openai'
                            ? 'success'
                            : r.provider === 'google'
                              ? 'info'
                              : r.provider === 'groq'
                                ? 'warning'
                                : 'purple'
                        }
                      >
                        {r.provider}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                      {r.model}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                      ${Number(r.input_price_per_1k).toFixed(6)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                      ${Number(r.output_price_per_1k).toFixed(6)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-500 dark:text-slate-400">
                      ${(Number(r.input_price_per_1k) * 1000).toFixed(2)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs text-slate-500 dark:text-slate-400">
                      ${(Number(r.output_price_per_1k) * 1000).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
