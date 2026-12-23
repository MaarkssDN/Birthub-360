/**
 * B2-04.R1 — proposta interna Mina/Numa de corpus/parâmetros (item 5 das
 * decisões de Marcelo, 19/12/2026 11:31 BRT; prazo 20/12/2026 12:00 BRT).
 *
 * Só sintético: nenhum corpus real/pago, nenhum dado real, custo R$ 0.
 * Parâmetros e critérios abaixo são PROPOSTA, não aprovação: a Ória valida
 * procedência/acesso/critério do corpus depois, via HYPERION → Comunicador
 * Externo no Sheets do Imperium (sem contato externo direto do squad).
 * Resultado sintético nunca promove (`canPromote: false` sempre) até corpus
 * real validado e G4/NYX no SHA exato. Baseline B2-01..03 não é tocada.
 */
import { RAG_CANDIDATE_CATEGORIES, type RagBaselineFieldError } from './metrics.js';
import type { SyntheticRagDataset } from './runner.js';

export interface B204R1CorpusProposal {
  id: 'B2-04.R1';
  syntheticOnly: true;
  canPromote: false;
  owners: readonly ['Mina 79', 'Numa 73'];
  validator: string;
  validationChannel: string;
  validationStatus: 'pendente-oria';
  dataset: SyntheticRagDataset;
  parameters: {
    method: string;
    /** Candidatos avaliados por query na proposta (a validar). */
    topK: number;
    /** Teto proposto de contaminação por distratores (a validar). */
    maxDistractorContamination: number;
    /** Categorias canônicas propostas = conjunto fechado do baseline. */
    categories: readonly string[];
    /** Mínimo proposto de queries p/ corpus real futuro (a validar). */
    proposedMinQueriesRealCorpus: number;
  };
  /** O que a Ória precisa validar antes de qualquer corpus real. */
  provenanceAccessCriteria: readonly string[];
  acceptanceCriteria: readonly string[];
}

export const B2_04R1_SYNTHETIC_CORPUS_PROPOSAL: B204R1CorpusProposal = {
  id: 'B2-04.R1',
  syntheticOnly: true,
  canPromote: false,
  owners: ['Mina 79', 'Numa 73'],
  validator: 'Ória 01 (NYX) — procedência, acesso e critério do corpus',
  validationChannel: 'HYPERION → Comunicador Externo, Sheets do Imperium, mesmo ID',
  validationStatus: 'pendente-oria',
  dataset: {
    version: 'synthetic-b2-04r1-proposal-v1',
    queries: [
      {
        id: 'synthetic-proposal-q1',
        candidates: [
          { category: 'relevant' },
          { category: 'relevant' },
          { category: 'distractor' },
          { category: 'irrelevant' },
        ],
      },
      {
        id: 'synthetic-proposal-q2',
        candidates: [
          { category: 'relevant' },
          { category: 'relevant' },
          { category: 'relevant' },
          { category: 'irrelevant' },
        ],
      },
      {
        id: 'synthetic-proposal-q3',
        candidates: [
          { category: 'relevant' },
          { category: 'distractor' },
          { category: 'irrelevant' },
          { category: 'irrelevant' },
        ],
      },
      {
        id: 'synthetic-proposal-q4',
        candidates: [{ category: 'relevant' }, { category: 'relevant' }],
      },
    ],
  },
  parameters: {
    method: 'hybrid-rrf',
    topK: 10,
    maxDistractorContamination: 0.2,
    categories: RAG_CANDIDATE_CATEGORIES,
    proposedMinQueriesRealCorpus: 50,
  },
  provenanceAccessCriteria: [
    'origem/procedência do corpus real declarada e auditável',
    'base legal/LGPD e minimização de dados pessoais confirmadas',
    'acesso restrito ao squad avaliador, sem dado real em fixture/commit',
    'categorias canônicas confirmadas por Mina/Ória antes da coleta',
    'custo zero ou teto expresso de Marcelo antes de corpus pago',
  ],
  acceptanceCriteria: [
    'breakdown B2-01 reconciliado, toda categoria presente, sem veto',
    'distractorContamination B2-02 em [0,1], sem coerção, dentro do teto validado',
    'method/datasetVersion/codeSha B2-03 válidos na borda',
    'promoção só com corpus real validado pela Ória e G4/NYX no SHA exato',
  ],
};

export function validateB204R1Proposal(proposal: unknown): {
  ok: boolean;
  errors: RagBaselineFieldError[];
} {
  const errors: RagBaselineFieldError[] = [];
  const record =
    typeof proposal === 'object' && proposal !== null && !Array.isArray(proposal)
      ? (proposal as Record<string, unknown>)
      : null;
  if (!record) {
    return { ok: false, errors: [{ field: 'proposal', message: 'proposta deve ser um objeto' }] };
  }
  if (record.syntheticOnly !== true) {
    errors.push({ field: 'syntheticOnly', message: 'proposta B2-04.R1 é só sintética nesta etapa' });
  }
  if (record.canPromote !== false) {
    errors.push({ field: 'canPromote', message: 'proposta sintética nunca promove' });
  }
  const dataset =
    typeof record.dataset === 'object' && record.dataset !== null
      ? (record.dataset as Record<string, unknown>)
      : null;
  const version = dataset?.version;
  if (typeof version !== 'string' || !version.trim().toLowerCase().startsWith('synthetic-')) {
    errors.push({
      field: 'datasetVersion',
      message: 'dataset da proposta deve ser sintético (version synthetic-*); real exige Ória',
    });
  }
  return { ok: errors.length === 0, errors };
}
