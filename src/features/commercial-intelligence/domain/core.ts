/** Formato "YYYY-MM" usado em toda a granularidade mensal do módulo (metas, período do cockpit). */
export type PeriodMonth = string;

export interface CommercialIntelligenceFilter {
  /** Mês de referência ("YYYY-MM"). Todo cálculo "do mês" usa este período. */
  month: PeriodMonth;
  /** Filtra por responsável (Lead.owner) quando informado — mesma semântica usada no Kanban. */
  owner?: string;
  product?: string;
  source?: string;
  icp?: string;
  /** Filtra por empresa (Lead.company.tradeName || legalName) — mesmo padrão de valor-é-label dos demais filtros, sem id/label separado. */
  company?: string;
}

// ─── Metas ──────────────────────────────────────────────────────────────────

export type GoalMetric = 'NEW_MRR';

export interface CommercialGoalDTO {
  period: PeriodMonth;
  metric: GoalMetric;
  amount: number;
  currency: string;
  updatedAt: string;
  createdBy: string | null;
}

// ─── Opções de filtro reais (seção 18) ───────────────────────────────────────

/**
 * Valores REAIS já usados pelos negócios do funil "Negócio" da organização — alimenta os
 * seletores de vendedor/produto/origem/ICP em vez de campos de texto livre. Nunca inclui um valor
 * que não exista em pelo menos um negócio real.
 */
export interface FilterOptions {
  owners: string[];
  products: string[];
  sources: string[];
  icps: string[];
  companies: string[];
}
