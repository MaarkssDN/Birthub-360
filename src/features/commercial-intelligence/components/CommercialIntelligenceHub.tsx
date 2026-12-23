// Títulos iris/violet/gold/teal P06 (escopo .p06-surface) — ver p06-titles.css (cascata [data-page-accent])
import '../../intelligence/components/p06-titles.css';
import React from 'react';
import { LineChart, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SoundFX } from '../../../lib/soundEffects.js';
import { clampMonthInputValue } from '../../../shared/utils/date-input.js';
import {
  type CommercialFilter,
  commercialIntelligenceApi,
  currentMonth,
  type FilterOptions,
} from '../commercialIntelligence.api.js';
import { AgingTab } from './AgingTab.js';
import { CrmQualityTab } from './CrmQualityTab.js';
import { ExecutiveOverviewTab } from './ExecutiveOverviewTab.js';
import { JourneyTab } from './JourneyTab.js';
import { LeadingIndicatorsTab } from './LeadingIndicatorsTab.js';
import { LossesTab } from './LossesTab.js';
import { PerformanceTab } from './PerformanceTab.js';
import { PipelineForecastTab } from './PipelineForecastTab.js';

const TABS = [
  { id: 'overview', label: 'Visão Executiva' },
  { id: 'pipeline', label: 'Pipeline & Forecast' },
  { id: 'performance', label: 'Performance' },
  { id: 'leading', label: 'Indicadores Antecedentes' },
  { id: 'aging', label: 'Tempo de Permanência' },
  { id: 'losses', label: 'Perdas' },
  { id: 'journey', label: 'Jornada' },
  { id: 'quality', label: 'Qualidade do CRM' },
] as const;

type TabId = (typeof TABS)[number]['id'];

function FilterSelect({
  id,
  label,
  value,
  options = [],
  allLabel,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options?: string[];
  allLabel: string;
  onChange: (next: string) => void;
}) {
  const safeOptions = Array.isArray(options) ? options : [];
  const withCurrent = value && !safeOptions.includes(value) ? [value, ...safeOptions] : safeOptions;
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-40 rounded-xl border border-line bg-surface-2/75 px-3 py-2 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-[transform,border-color,box-shadow,background-color] duration-200 motion-safe:hover:-translate-y-0.5 hover:border-brand/35 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <option value="">{allLabel}</option>
        {withCurrent.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    </>
  );
}

export function CommercialIntelligenceHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    owners: [],
    products: [],
    sources: [],
    icps: [],
    companies: [],
  });

  useEffect(() => {
    let cancelled = false;
    commercialIntelligenceApi
      .filterOptions()
      .then((data) => {
        if (!cancelled && data && typeof data === 'object') {
          setFilterOptions({
            owners: Array.isArray(data.owners) ? data.owners : [],
            products: Array.isArray(data.products) ? data.products : [],
            sources: Array.isArray(data.sources) ? data.sources : [],
            icps: Array.isArray(data.icps) ? data.icps : [],
            companies: Array.isArray(data.companies) ? data.companies : [],
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const tab = (searchParams.get('tab') as TabId) || 'overview';
  // Mês futuro/inválido (inclusive via URL) volta ao mês corrente: recorte é histórico.
  const month = clampMonthInputValue(searchParams.get('month') || '', currentMonth());
  const owner = searchParams.get('owner') || '';
  const product = searchParams.get('product') || '';
  const source = searchParams.get('source') || '';
  const icp = searchParams.get('icp') || '';
  const company = searchParams.get('company') || '';

  const filter: CommercialFilter = useMemo(
    () => ({
      month,
      owner: owner || undefined,
      product: product || undefined,
      source: source || undefined,
      icp: icp || undefined,
      company: company || undefined,
    }),
    [month, owner, product, source, icp, company],
  );

  const setTab = (next: TabId) => {
    SoundFX.play('navigate');
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  const setMonth = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('month', clampMonthInputValue(next, currentMonth()));
    setSearchParams(params, { replace: true });
  };

  const setOwner = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.set('owner', next);
    else params.delete('owner');
    setSearchParams(params, { replace: true });
  };

  const setFilter = (key: 'product' | 'source' | 'icp' | 'company', next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.set(key, next);
    else params.delete(key);
    setSearchParams(params, { replace: true });
  };

  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const handleMouseMove = React.useCallback((e: React.MouseEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, []);

  return (
    // div, não <main>: esta tela vive dentro do MainLayout (/app/*), que já
    // provê o único landmark <main id="main-content"> alvo do SkipLink
    // (WCAG 2.4.1). Um segundo <main> aninhado duplica o landmark.
    <div className="p06-surface mx-auto w-full max-w-[92rem] flex-1 space-y-5 overflow-y-auto p-4 md:p-8">
      <header
        className="relative overflow-hidden rounded-[1.7rem] border border-brand/25 bg-surface/94 p-5 shadow-[0_30px_72px_-48px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.07)] md:p-6 group/header transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-500 hover:shadow-brand/10"
        onPointerMove={handleMouseMove}
      >
        {/* Bento Spotlight */}
        <div
          className="pointer-events-none absolute -inset-px opacity-0 transition-opacity duration-500 group-hover/header:opacity-100 z-10 rounded-[inherit]"
          style={{
            background: `radial-gradient(500px circle at ${mousePos.x}px ${mousePos.y}px, rgba(212,175,55,0.06), transparent 40%)`,
          }}
          aria-hidden="true"
        />

        <div
          className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-brand/10 blur-[90px] z-0"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-brand to-transparent opacity-30 group-hover/header:opacity-100 transition-opacity duration-700 z-20"
          aria-hidden="true"
        />

        <div className="relative z-30 flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-brand/20 bg-brand/10 text-brand-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] dark:text-brand">
              <LineChart className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-brand-ink dark:text-brand">
                Revenue Command Center
              </p>
              <h1 className="mt-1 text-xl font-black tracking-tight text-title-violet md:text-2xl">
                Comercial Inteligente
              </h1>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-subtitle-violet">
                Previsibilidade, pipeline, forecast e risco. Do volume aberto para o próximo
                movimento executivo.
              </p>
            </div>
          </div>

          <div className="flex max-w-4xl flex-wrap items-center gap-2">
            <div className="mr-1 hidden h-9 items-center gap-2 rounded-xl border border-line bg-surface-2/60 px-3 text-[10px] font-black uppercase tracking-wider text-ink-2 2xl:flex">
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" /> Recorte
            </div>
            <label className="sr-only" htmlFor="ci-month">
              Mês
            </label>
            <input
              id="ci-month"
              name="month"
              type="month"
              autoComplete="off"
              max={currentMonth()}
              value={month}
              onChange={(e) => setMonth(e.target.value || currentMonth())}
              className="rounded-xl border border-line bg-surface-2/75 px-3 py-2 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-[transform,border-color,box-shadow,background-color] duration-200 motion-safe:hover:-translate-y-0.5 hover:border-brand/35 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-xl border border-line bg-surface-2/75 px-3 py-2 text-sm font-medium text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-[transform,border-color,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:border-brand/35 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />
            <FilterSelect
              id="ci-company"
              label="Empresa"
              value={company}
              options={filterOptions.companies}
              allLabel="Todas as empresas"
              onChange={(v) => setFilter('company', v)}
            />
            <FilterSelect
              id="ci-owner"
              label="Responsável"
              value={owner}
              options={filterOptions.owners}
              allLabel="Todos os vendedores"
              onChange={setOwner}
            />
            <FilterSelect
              id="ci-product"
              label="Produto"
              value={product}
              options={filterOptions.products}
              allLabel="Todos os produtos"
              onChange={(v) => setFilter('product', v)}
            />
            <FilterSelect
              id="ci-source"
              label="Origem"
              value={source}
              options={filterOptions.sources}
              allLabel="Todas as origens"
              onChange={(v) => setFilter('source', v)}
            />
            <FilterSelect
              id="ci-icp"
              label="ICP/Segmento"
              value={icp}
              options={filterOptions.icps}
              allLabel="Todos os segmentos"
              onChange={(v) => setFilter('icp', v)}
            />
          </div>
        </div>
      </header>

      <nav
        aria-label="Sub-áreas do Comercial Inteligente"
        className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface/84 p-1.5 shadow-[0_18px_45px_-38px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.05)]"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-current={active ? 'page' : undefined}
              className={`shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-bold transition-[transform,background-color,color,box-shadow,border-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? 'border border-brand/20 bg-brand-active text-on-brand shadow-[0_12px_28px_-18px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.16)]'
                  : 'border border-transparent text-ink-2 motion-safe:hover:-translate-y-0.5 hover:border-line hover:bg-surface-2 hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      <div key={tab} className="min-h-0 bh-module-panel-enter">
        {tab === 'overview' && <ExecutiveOverviewTab filter={filter} />}
        {tab === 'pipeline' && <PipelineForecastTab filter={filter} />}
        {tab === 'performance' && <PerformanceTab filter={filter} />}
        {tab === 'leading' && <LeadingIndicatorsTab />}
        {tab === 'aging' && <AgingTab filter={filter} />}
        {tab === 'losses' && <LossesTab filter={filter} />}
        {tab === 'journey' && <JourneyTab filter={filter} />}
        {tab === 'quality' && <CrmQualityTab filter={filter} />}
      </div>
    </div>
  );
}
