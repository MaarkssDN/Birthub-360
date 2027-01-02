/**
 * Perfil da plataforma por cliente + plano de importação, derivados do
 * mapeamento do CRM conectado. Funções puras (sem rede/banco) para teste
 * isolado. Donos (roster oficial): 54 Rita (mapeamento), 42 Lívia
 * (pipelines/etapas), 28 Milo (importação), 24 Ivo (idempotência),
 * 49 Malu (relatório). Auditoria: 09 Silas. Integração Git: 94 Tess.
 *
 * Nenhuma credencial ou PII entra no perfil: só etapas, contagens, fontes
 * e o de/para de etapas para o status interno.
 */
import type { CrmMappingReport } from './crmMappingReport.js';
import type { NormalizedLead } from './CrmProvider.js';

/** Valores do enum LeadStatus (prisma/schema.prisma) usados no de/para. */
export type InternalLeadStatus =
  | 'Lead_Recebido'
  | 'Cadencia_Iniciada'
  | 'Qualificacao_SDR'
  | 'Reuniao_Agendada'
  | 'Lead_Desqualificado'
  | 'Convertido_em_Oportunidade'
  | 'Nova_Oportunidade'
  | 'Proposta_Enviada'
  | 'Negocios_Perdidos'
  | 'Negocios_Ganhos';

const RULES: Array<{ pattern: RegExp; status: InternalLeadStatus }> = [
  { pattern: /(ganho|ganhou|won|closedwon|sucesso|success)/i, status: 'Negocios_Ganhos' },
  {
    pattern: /(perdido|perdeu|lost|closedlost|descartado|junk|spam)/i,
    status: 'Negocios_Perdidos',
  },
  { pattern: /(desqualific|disqualif)/i, status: 'Lead_Desqualificado' },
  { pattern: /(proposta|proposal|orçamento|orcamento|quote)/i, status: 'Proposta_Enviada' },
  { pattern: /(reuni|meeting|demo|apresenta)/i, status: 'Reuniao_Agendada' },
  { pattern: /(qualific|qualification|mql|sql)/i, status: 'Qualificacao_SDR' },
  { pattern: /(oportunidade|opportunity|negocia|negotiation)/i, status: 'Nova_Oportunidade' },
  { pattern: /(convertido|converted)/i, status: 'Convertido_em_Oportunidade' },
  { pattern: /(cadência|cadencia|contato|contact|tentativa)/i, status: 'Cadencia_Iniciada' },
];

/**
 * De/para etapa externa -> LeadStatus interno. Heurística por nome da
 * etapa; o resultado é persistido em ExternalCrmStageMapping e pode ser
 * corrigido depois sem tocar no código. Etapa desconhecida cai em
 * Lead_Recebido (nunca inventa ganho/perda).
 */
export function mapStageToLeadStatus(
  stageLabelOrId: string,
  outcome?: 'open' | 'won' | 'lost',
): InternalLeadStatus {
  for (const rule of RULES) {
    if (rule.pattern.test(stageLabelOrId)) return rule.status;
  }
  if (outcome === 'won') return 'Negocios_Ganhos';
  if (outcome === 'lost') return 'Negocios_Perdidos';
  return 'Lead_Recebido';
}

export interface PlatformStageConfig {
  externalStageId: string;
  externalStageLabel: string;
  externalPipelineId: string;
  internalStatus: InternalLeadStatus;
  outcome: 'open' | 'won' | 'lost';
  recordCount: number;
}

export interface PlatformProfile {
  version: 1;
  provider: string;
  mappedAt: string;
  /** Funil reconfigurado para o cliente, na ordem do CRM de origem. */
  stages: PlatformStageConfig[];
  sources: Array<{ sourceId: string; recordCount: number }>;
  totals: CrmMappingReport['totals'];
  sampleSize: number;
  totalReported: number | null;
}

/** Reconfiguração da plataforma a partir do mapeamento (sem PII). */
export function buildPlatformProfile(report: CrmMappingReport): PlatformProfile {
  return {
    version: 1,
    provider: report.provider,
    mappedAt: report.generatedAt,
    stages: report.stages.map((stage) => ({
      externalStageId: stage.stageId,
      externalStageLabel: stage.stageLabel,
      externalPipelineId: stage.pipelineId ?? 'default',
      internalStatus: mapStageToLeadStatus(`${stage.stageLabel} ${stage.stageId}`, stage.outcome),
      outcome: stage.outcome,
      recordCount: stage.recordCount,
    })),
    sources: report.sources,
    totals: report.totals,
    sampleSize: report.sampleSize,
    totalReported: report.totalReported,
  };
}

/** Hash estável (FNV-1a) do payload normalizado, para anti-eco/idempotência. */
/** O status interno resolvido entra no hash: corrigir o de/para de etapas
 * muda o hash e o próximo sync reflete o remapeamento no Lead. */
export function payloadHash(lead: NormalizedLead, internalStatus?: InternalLeadStatus): string {
  const canonical = [
    lead.externalId,
    lead.name ?? '',
    lead.email ?? '',
    lead.phone ?? '',
    lead.company ?? '',
    lead.title ?? '',
    lead.stageLabel ?? '',
    lead.source ?? '',
    lead.amount ?? '',
    internalStatus ?? '',
  ].join('|');
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export interface PlannedImport {
  lead: NormalizedLead;
  internalStatus: InternalLeadStatus;
  hash: string;
}

/**
 * Plano de importação: descarta registros sem externalId, deduplica por
 * externalId dentro do lote (último vence) e resolve o status interno
 * pelo mapeamento persistido (stageLabel) ou pela heurística.
 */
export function planLeadImport(
  leads: NormalizedLead[],
  stageStatusByLabel: ReadonlyMap<string, InternalLeadStatus> = new Map(),
): { planned: PlannedImport[]; skippedNoExternalId: number; duplicatesInBatch: number } {
  const byExternalId = new Map<string, NormalizedLead>();
  let skippedNoExternalId = 0;
  let duplicatesInBatch = 0;
  for (const lead of leads) {
    if (!lead.externalId) {
      skippedNoExternalId += 1;
      continue;
    }
    if (byExternalId.has(lead.externalId)) duplicatesInBatch += 1;
    byExternalId.set(lead.externalId, lead);
  }
  const planned = [...byExternalId.values()].map((lead) => {
    const internalStatus =
      (lead.stageLabel ? stageStatusByLabel.get(lead.stageLabel) : undefined) ??
      mapStageToLeadStatus(lead.stageLabel ?? '');
    return { lead, internalStatus, hash: payloadHash(lead, internalStatus) };
  });
  return { planned, skippedNoExternalId, duplicatesInBatch };
}
