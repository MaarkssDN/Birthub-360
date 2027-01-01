import type { PeriodMonth } from './core';
import type { LiveCallInsightsSummary } from './live-call';

// ─── Health Score composto (pilares nomeados) ───────────────────────────────
//
// Gap encontrado em auditoria: existiam scores isolados (qualidade de CRM, forecast confidence...)
// mas nada que agregasse em pilares nomeados, como o CPI pede. `application/healthScore.ts` agrega
// métricas JÁ EXISTENTES (nunca recalcula do zero) em uma média simples e explicável por pilar.

export type HealthPillarKey =
  | 'pipeline'
  | 'conversao'
  | 'produtividade'
  | 'qualidadeCrm'
  | 'followUp'
  | 'confiabilidadeForecast';

export interface HealthPillarScore {
  pillar: HealthPillarKey;
  label: string;
  /** 0-100. `null` quando o pilar não tem dado suficiente — nunca um score fabricado. */
  score: number | null;
  classification: 'saudavel' | 'atencao' | 'critico' | null;
  /** Explicação em texto de qual fórmula/quais métricas alimentam este pilar — sempre populada, mesmo quando `score` é `null` (explica por que não há dado). */
  explanation: string;
  /** Nomes dos campos/relatórios de onde este pilar foi derivado — rastreabilidade, não a fórmula em si (essa está em `explanation`). */
  metricsUsed: string[];
  unavailableReason: string | null;
}

export interface HealthScoreResult {
  period: PeriodMonth;
  pillars: HealthPillarScore[];
  /** Média simples (não ponderada) dos pilares com `score` não-nulo. `null` se nenhum pilar tiver dado suficiente. */
  overallScore: number | null;
  generatedAt: string;
  /** Resumo reativo de insights de chamadas ao vivo quando disponíveis (Onda 15). */
  liveInsightsSummary?: LiveCallInsightsSummary | null;
}

// ─── Motivo real de perda via IA sobre transcrição real (item 21 — não o campo manual) ──────
//
// `LossAnalysis`/`lossTaxonomy.ts` (acima) classificam o campo MANUAL `Lead.lossReason` — texto
// preenchido às pressas no CRM, não necessariamente o motivo real. Este bloco vai à fonte primária
// (transcrição real de chamada, `VoiceCallLog.transcript`) e usa IA para inferir o motivo REAL,
// citando um trecho literal como evidência — nunca aceita a inferência do modelo sem mostrar de
// onde veio. Só roda sob demanda (POST, custo de IA), nunca automaticamente para todo negócio
// perdido.

export type LossReasonAiUnavailableReason = 'sem_transcricao' | 'negocio_nao_encontrado';

export interface LossReasonAiAnalysisResult {
  leadId: string;
  available: boolean;
  reason: LossReasonAiUnavailableReason | null;
  /** Texto bruto do campo manual `Lead.lossReason`, tal como preenchido no CRM. */
  declaredReasonRaw: string | null;
  /** Bucket da taxonomia fixa (`LOSS_REASON_TAXONOMY`) obtido do campo manual via `classifyLossReason` — mesmo cálculo determinístico já usado em `LossAnalysis`. */
  declaredBucket: string;
  /** Bucket da mesma taxonomia fixa, inferido da transcrição real. `null` sem transcrição disponível. */
  inferredBucket: string | null;
  /** Trecho LITERAL da transcrição que embasa o motivo inferido — nunca a IA "decidindo sem mostrar o porquê". `null` no fallback determinístico (sem citação, só o bucket). */
  evidenceQuote: string | null;
  /** `true` quando o motivo inferido da transcrição diverge do declarado manualmente — o sinal que este recurso existe para detectar. */
  mismatch: boolean;
  confidence: 'alta' | 'media' | 'baixa' | null;
  /** `'ai'` quando o modelo classificou a partir da transcrição; `'fallback'` quando a IA falhou e a mesma heurística determinística de palavra-chave de `lossTaxonomy.ts` foi aplicada ao texto da transcrição — a UI precisa rotular a origem, nunca apresentar fallback como se fosse leitura da IA. */
  source: 'ai' | 'fallback' | null;
  generatedAt: string;
}

// ─── Mentor Comercial por IA (playbook de recomendações) ────────────────────

export type MentorRecommendationPriority = 'alta' | 'media' | 'baixa';

export interface MentorRecommendation {
  priority: MentorRecommendationPriority;
  title: string;
  rationale: string;
  suggestedAction: string;
  /** IDs de `Lead` relacionados (quando aplicável) — habilita drill-down direto na UI. */
  relatedDealIds: string[];
}

export interface MentorPlaybookResult {
  recommendations: MentorRecommendation[];
  /** `'ai'` quando gerado pelo modelo; `'fallback'` quando a IA falhou/retornou algo não
   * parseável e as recomendações foram derivadas deterministicamente de `alerts`/negócios em
   * risco — a UI precisa rotular a origem, nunca apresentar fallback como se fosse IA. */
  source: 'ai' | 'fallback';
  generatedAt: string;
}

// ─── Exportações (HTML/CSV/JSON/Relatório Executivo) ────────────────────────
//
// "Proteção de Receita M/M+1/M+2/M+3" foi avaliada nesta integração e descartada como tipo próprio
// — já existe em `ExecutiveOverview.coverageProtection` (`CoverageProtectionEntry`, "Proteção 90
// dias"), mesmo conceito (coverage por mês-calendário M..M+3 derivado de `coverageRecommended`).
// Decisão do dono do repositório: manter só a versão já em produção, não duplicar com um segundo
// threshold de "atenção" (a versão descartada usava 70% do recomendado; a mantida usa 60%).

export type ExportFormat = 'csv' | 'json' | 'html';

/** Uma linha do export tabular (CSV/HTML) — um indicador por linha: bloco, indicador, valor, unidade. */
export interface ExportKpiRow {
  block: string;
  indicator: string;
  value: string;
  unit: string;
}
