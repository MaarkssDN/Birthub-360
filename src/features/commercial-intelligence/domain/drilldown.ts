import type { ForecastTier } from './alerts';
import type { PeriodMonth } from './core';

// ─── Drill-down (seção 29) ───────────────────────────────────────────────────

export interface DealDrillDownRow {
  id: string;
  title: string | null;
  companyName: string | null;
  amount: number;
  owner: string | null;
  stageName: string | null;
  probability: number | null;
  weightedProbability: number | null;
  tier: ForecastTier | null;
  agingDays: number;
  lastInteraction: string | null;
  nextAction: string | null;
  riskFactors: string[];
  expectedCloseAt: string | null;
  source: string | null;
  /** `true` quando o negócio tem `bitrixLeadId`/`bitrixDealId` — habilita a ação "Notificar no Bitrix" no drill-down. */
  bitrixLinked: boolean;
}

export interface DealDrillDownResult {
  total: number;
  rows: DealDrillDownRow[];
}

/** Filtros de drill-down aceitos por `GET /api/commercial-intelligence/deals`. */
export interface DealDrillDownQuery {
  month: PeriodMonth;
  owner?: string;
  tier?: ForecastTier;
  stageId?: string;
  agingCritical?: boolean;
  missingNextAction?: boolean;
  /** Restringe aos IDs informados (`Lead.id`) — usado por CTAs que já sabem exatamente qual negócio abrir (Centro de Decisão, recomendações do Mentor), em vez de reaproveitar um filtro amplo que poderia não incluir o negócio certo. */
  ids?: string[];
  limit?: number;
  offset?: number;
  /**
   * `'riskImpact'` ordena por valor em risco (`amount * (1 - probabilidade ponderada/100)`)
   * decrescente — base do Centro de Decisão. `undefined`/`'recent'` preserva a ordenação padrão
   * já existente (nunca muda o comportamento de quem já chama este endpoint sem o parâmetro).
   */
  sort?: 'recent' | 'riskImpact';
}
