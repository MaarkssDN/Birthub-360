import type { PeriodMonth } from './core';

// ─── Qualidade do CRM (Fase 7) ───────────────────────────────────────────────

export interface CrmQualityField {
  field: string;
  label: string;
  filled: number;
  total: number;
  /** % de preenchimento. `null` quando `total` é 0 (nada a avaliar, não é "ruim"). */
  completeness: number | null;
}

/**
 * Saúde da sincronização com o Bitrix24 (seção Qualidade do CRM) — mede quantos negócios abertos
 * do funil "Negócio" têm um vínculo real com o Bitrix (`Lead.bitrixLeadId`/`bitrixDealId`) e se a
 * última tentativa de sincronização teve sucesso. Não é sobre completude de campos comerciais (ver
 * `CrmQualityField` acima), é sobre a integração em si — um negócio pode estar 100% preenchido e
 * ainda assim nunca ter chegado ao Bitrix, ou ter chegado e falhado na última atualização.
 */
export interface BitrixSyncFailure {
  leadId: string;
  title: string | null;
  companyName: string | null;
  error: string | null;
  lastAttemptAt: string | null;
}

export interface BitrixSyncHealth {
  /** `true` quando a organização não tem nenhuma conexão Bitrix24 ativa — UI mostra CTA para conectar em vez de métricas zeradas. */
  connected: boolean;
  totalOpen: number;
  linked: number;
  notLinked: number;
  failed: number;
  /** `null` quando `totalOpen` é 0. Esta é a "cobertura da sincronização" da seção 28. */
  linkedRate: number | null;
  failures: BitrixSyncFailure[];
  /** Checkpoint da última importação bem-sucedida (`BitrixConnection.lastImportedAt`, a mais recente entre as conexões da organização). `null` sem nenhuma importação registrada ainda. */
  lastSyncAt: string | null;
  /** Registros sincronizados (status 'success' em `BitrixSyncLog`) nos últimos 30 dias — janela fixa documentada, não o período do filtro (atividade de sincronização é operacional, não comercial). */
  syncedCount30d: number;
  /** Registros com falha (status 'failed' em `BitrixSyncLog`) nos últimos 30 dias. */
  failedCount30d: number;
}

/** Campo da "Confiabilidade dos Dados" (seção 5) — mesma completude de `CrmQualityField`, mas com peso e classificação por impacto no Forecast. */
export interface DataReadinessField {
  field: string;
  label: string;
  filled: number;
  total: number;
  completeness: number | null;
  weight: number;
  forecastImpact: 'alto' | 'medio' | 'baixo';
  classification: 'saudavel' | 'atencao' | 'critico' | null;
}

/**
 * "Confiabilidade dos Dados" (seção 5) — score PONDERADO por impacto no forecast, distinto do
 * `overallScore` simples de `CrmQualityIndex` (média não-ponderada de completude bruta). Fórmula
 * documentada em `application/dataReadiness.ts` e `metricsDictionary.ts`.
 */
export interface DataReadinessScore {
  /** Média ponderada de completude por campo, em %. `null` sem nenhum campo avaliável. */
  overallScore: number | null;
  classification: 'saudavel' | 'atencao' | 'critico' | null;
  fields: DataReadinessField[];
}

export interface CrmQualityIndex {
  period: PeriodMonth;
  /** Média das completudes por campo, em %. `null` sem negócios abertos no funil. */
  overallScore: number | null;
  fields: CrmQualityField[];
  dataReadiness: DataReadinessScore;
  suspectedDuplicateGroups: number;
  evaluatedCount: number;
  bitrixSync: BitrixSyncHealth;
}
