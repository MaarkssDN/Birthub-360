import type { CommercialGoalDTO, FilterOptions, GoalMetric, PeriodMonth } from './core';

// ─── Dicionário de métricas (seção 39) ──────────────────────────────────────

export interface MetricDefinition {
  key: string;
  name: string;
  description: string;
  formula: string;
  source: string;
  period: string;
  inclusionRules: string;
  exclusionRules: string;
}

// ─── Repositório ─────────────────────────────────────────────────────────────

/** Linha crua de negócio (funil "Negócio") usada pelos vários cálculos da camada de aplicação. */
export interface DealRow {
  id: string;
  title: string | null;
  amount: number;
  owner: string | null;
  source: string | null;
  /** `Lead.channel` — canal de toque único (ex.: WhatsApp, Site, Indicação). Distinto de `source` (origem/campanha mais específica). Usado pela Atribuição de Receita (item 25, toque único — ver `channelAttributionReport.ts`). */
  channel: string | null;
  companyId: string | null;
  companyName: string | null;
  companyCnpj: string | null;
  contactId: string | null;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  expectedCloseAt: Date | null;
  lastInteraction: Date | null;
  nextAction: Date | null;
  lossReason: string | null;
  lossObservation: string | null;
  status: string;
  bitrixLeadId: string | null;
  bitrixDealId: string | null;
  /** 'pending' | 'syncing' | 'synced' | 'failed' | null (nunca tentado) — ver comentário em Lead.bitrixSyncStatus no schema. */
  bitrixSyncStatus: string | null;
  bitrixSyncError: string | null;
  bitrixSyncedAt: Date | null;
  pipelineId: string | null;
  pipelineStageId: string | null;
  stageName: string | null;
  stageSortOrder: number | null;
  stageProbability: number | null;
  stageIsWon: boolean;
  stageIsLost: boolean;
  productSkus: string[];
  icp: string | null;
}

export interface StageDefinition {
  id: string;
  name: string;
  code: string;
  sortOrder: number;
  probability: number;
  isWon: boolean;
  isLost: boolean;
}

export interface StageHistoryEntryInput {
  organizationId: string;
  leadId: string;
  pipelineId: string | null;
  stageId: string | null;
  stageName: string;
  probability: number | null;
  isWon: boolean;
  isLost: boolean;
}

// ─── Histórico de mudança de campo (LeadFieldChange) ────────────────────────

export type TrackedLeadField = 'expectedCloseAt' | 'owner';

export interface LeadFieldChangeRow {
  leadId: string;
  field: TrackedLeadField;
  /** Serializado como texto (ISO 8601 para datas; id/nome para owner). `null` = vazio. */
  previousValue: string | null;
  newValue: string | null;
  changedBy: string | null;
  source: string;
  changedAt: Date;
}

// Tipos de CLOSEDATE Intelligence e Jornada (handoffs/reentradas/sem interação/transições) moram
// em `domain/JourneyIntelligence.ts` — extraídos para manter este arquivo abaixo do limite de
// hotspot (docs/architecture/HOTSPOT_EXCEPTIONS.md); importam `ForecastTier`/`PeriodMonth`/
// `ForecastRulesVersion` daqui, e este arquivo não depende deles (sem ciclo).

export interface CommercialIntelligenceRepository {
  /** Todos os negócios (funil "Negócio", não excluídos) da organização — usado como base de quase todo cálculo do módulo. */
  findDeals(organizationId: string): Promise<DealRow[]>;
  findDealPipelineStages(organizationId: string): Promise<StageDefinition[]>;
  /** Reuniões concluídas (`Activity`) no intervalo — usado por Leading Indicators. */
  countCompletedMeetings(organizationId: string, from: Date, to: Date): Promise<number>;
  /** Contagem de eventos de timeline por tipo/intervalo — usado por "oportunidades qualificadas" (conversão Lead→Negócio). */
  countTimelineEventsByType(
    organizationId: string,
    type: string,
    from: Date,
    to: Date,
  ): Promise<number>;
  /**
   * Datas das reuniões concluídas no intervalo (Onda 43) — usado por Leading Indicators pra
   * buscar uma vez só (janela cheia das 4 semanas + semana atual/anterior) e filtrar em memória
   * pelas 6 janelas que `buildPoint` precisa, em vez de 6 chamadas a `countCompletedMeetings`
   * (uma por janela) toda vez que o relatório é gerado.
   */
  findCompletedMeetingDates(organizationId: string, from: Date, to: Date): Promise<Date[]>;
  /** Datas dos eventos de timeline por tipo no intervalo — mesmo motivo de `findCompletedMeetingDates`, pra "oportunidades qualificadas". */
  findTimelineEventDatesByType(
    organizationId: string,
    type: string,
    from: Date,
    to: Date,
  ): Promise<Date[]>;
  /** Histórico de etapa de um conjunto de leads (para aging por etapa e sales cycle). */
  findStageHistory(
    organizationId: string,
    leadIds?: string[],
  ): Promise<
    Array<{
      leadId: string;
      stageId: string | null;
      stageName: string;
      enteredAt: Date;
      exitedAt: Date | null;
      /** Flags terminais desnormalizadas no momento da transição (ver schema) — usadas pelas Reentradas da Jornada. Opcionais para compatibilidade com repositórios/fakes que não as expõem. */
      isWon?: boolean;
      isLost?: boolean;
    }>
  >;
  /**
   * Histórico de mudança de campo (`LeadFieldChange`) da organização, opcionalmente restrito a um
   * campo — base da CLOSEDATE Intelligence (`expectedCloseAt`) e dos Handoffs (`owner`). Ordenado
   * por `changedAt` ascendente.
   */
  findFieldChanges(organizationId: string, field?: TrackedLeadField): Promise<LeadFieldChangeRow[]>;
  /**
   * Data da primeira `Activity` CONCLUÍDA de cada lead em `leadIds` — base do SLA de primeiro
   * contato (tempo entre `Lead.createdAt` e o primeiro contato real registrado). Um lead ausente
   * do Map nunca teve nenhuma atividade concluída — "sem contato ainda", não fabricado como 0h.
   */
  findFirstCompletedActivityDates(
    organizationId: string,
    leadIds: string[],
  ): Promise<Map<string, Date>>;
  /** Grupos de negócios abertos (funil Negócio) que compartilham a mesma empresa — heurística de duplicidade suspeita (seção 27), não determinística de identidade. */
  countDuplicateCompanyGroupsAmongOpenDeals(organizationId: string): Promise<number>;
  /** `true` quando a organização tem ao menos uma conexão Bitrix24 ativa — usado por `bitrixSync` para distinguir "0 vinculado porque não tem Bitrix" de "0 vinculado apesar de ter Bitrix". */
  hasBitrixConnection(organizationId: string): Promise<boolean>;
  /** Checkpoint de sincronização + contagem de sucesso/falha em `BitrixSyncLog` desde `since` — seção 28. */
  getBitrixSyncActivity(
    organizationId: string,
    since: Date,
  ): Promise<{ lastSyncAt: Date | null; syncedCount: number; failedCount: number }>;
  /** Valores reais distintos de vendedor/produto/origem/ICP entre os negócios do funil "Negócio" — seção 18. */
  getFilterOptions(organizationId: string): Promise<FilterOptions>;

  getGoal(
    organizationId: string,
    period: PeriodMonth,
    metric: GoalMetric,
  ): Promise<CommercialGoalDTO | null>;
  /**
   * Mesma leitura de `getGoal`, mas para vários períodos numa única consulta — usada por
   * `buildExecutiveOverview` (Proteção 90 dias, seção 11) para não fazer 4 chamadas sequenciais
   * de `getGoal` num loop (N+1: auditoria completa de listagem/dashboards, onda 42). Só os
   * períodos com meta cadastrada aparecem no Map retornado.
   */
  getGoals(
    organizationId: string,
    periods: PeriodMonth[],
    metric: GoalMetric,
  ): Promise<Map<PeriodMonth, CommercialGoalDTO>>;
  upsertGoal(
    organizationId: string,
    period: PeriodMonth,
    metric: GoalMetric,
    amount: number,
    currency: string,
    createdBy: string,
  ): Promise<CommercialGoalDTO>;
}
