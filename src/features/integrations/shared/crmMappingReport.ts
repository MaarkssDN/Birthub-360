/**
 * Relatório geral inicial a partir do mapeamento de um CRM conectado.
 * Função pura (sem rede/banco): recebe etapas e uma amostra de registros já
 * normalizados pelo adapter de packages/crm-connector e resume a jornada —
 * funil por etapa, ganhos, perdas e fontes. Não expõe PII: só contagens e
 * rótulos de etapa/fonte.
 */
import type { CrmPipelineStage, CrmRecord } from '../../../../packages/crm-connector/src/index.js';

export interface CrmMappingStageSummary {
  stageId: string;
  stageLabel: string;
  pipelineId?: string;
  recordCount: number;
  outcome: 'open' | 'won' | 'lost';
}

export interface CrmMappingReport {
  provider: string;
  generatedAt: string;
  sampleSize: number;
  totalReported: number | null;
  stages: CrmMappingStageSummary[];
  totals: { open: number; won: number; lost: number; winRate: number | null };
  sources: Array<{ sourceId: string; recordCount: number }>;
  notes: string[];
}

const WON = /(ganho|ganhou|won|fechado.*ganho|closedwon|success|sucesso|convertido)/i;
const LOST = /(perdido|perdeu|lost|fechado.*perdido|closedlost|descartado|junk|spam)/i;

export function classifyStageOutcome(labelOrId: string): 'open' | 'won' | 'lost' {
  if (WON.test(labelOrId)) return 'won';
  if (LOST.test(labelOrId)) return 'lost';
  return 'open';
}

export function buildCrmMappingReport(input: {
  provider: string;
  stages: CrmPipelineStage[];
  records: CrmRecord[];
  totalReported?: number | null;
  generatedAt?: string;
}): CrmMappingReport {
  const byStage = new Map<string, CrmMappingStageSummary>();
  for (const stage of input.stages) {
    byStage.set(stage.id, {
      stageId: stage.id,
      stageLabel: stage.name,
      pipelineId: stage.pipelineId,
      recordCount: 0,
      outcome: classifyStageOutcome(`${stage.name} ${stage.id}`),
    });
  }
  const sources = new Map<string, number>();
  for (const record of input.records) {
    const stageId = record.stageId ?? record.stageLabel ?? 'sem-etapa';
    const existing = byStage.get(stageId);
    if (existing) existing.recordCount += 1;
    else {
      byStage.set(stageId, {
        stageId,
        stageLabel: record.stageLabel ?? stageId,
        pipelineId: record.pipelineId,
        recordCount: 1,
        outcome: classifyStageOutcome(`${record.stageLabel ?? ''} ${stageId}`),
      });
    }
    if (record.sourceId) sources.set(record.sourceId, (sources.get(record.sourceId) ?? 0) + 1);
  }
  const stages = [...byStage.values()];
  const totals = stages.reduce(
    (acc, s) => ({ ...acc, [s.outcome]: acc[s.outcome] + s.recordCount }),
    { open: 0, won: 0, lost: 0 },
  );
  const closed = totals.won + totals.lost;
  return {
    provider: input.provider,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    sampleSize: input.records.length,
    totalReported: input.totalReported ?? null,
    stages,
    totals: { ...totals, winRate: closed > 0 ? totals.won / closed : null },
    sources: [...sources.entries()]
      .map(([sourceId, recordCount]) => ({ sourceId, recordCount }))
      .sort((a, b) => b.recordCount - a.recordCount),
    notes: [
      'Relatório inicial gerado de uma amostra de registros; contagens por etapa refletem a amostra, não o CRM inteiro.',
      'Ganhos/perdas são inferidos do nome da etapa; confirme o mapeamento antes de usar para metas.',
    ],
  };
}
