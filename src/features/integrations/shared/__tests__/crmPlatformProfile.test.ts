import { describe, expect, it } from 'vitest';
import {
  buildPlatformProfile,
  mapStageToLeadStatus,
  payloadHash,
  planLeadImport,
} from '../crmPlatformProfile.js';
import type { CrmMappingReport } from '../crmMappingReport.js';

const report: CrmMappingReport = {
  provider: 'bitrix',
  generatedAt: '2027-01-02T00:00:00.000Z',
  sampleSize: 4,
  totalReported: 40,
  stages: [
    { stageId: 'NEW', stageLabel: 'Novo lead', recordCount: 2, outcome: 'open' },
    { stageId: 'PROPOSAL', stageLabel: 'Proposta enviada', recordCount: 1, outcome: 'open' },
    { stageId: 'WON', stageLabel: 'Negócio ganho', recordCount: 1, outcome: 'won' },
  ],
  totals: { open: 3, won: 1, lost: 0, winRate: 1 },
  sources: [{ sourceId: 'site', recordCount: 4 }],
  notes: [],
};

describe('mapStageToLeadStatus', () => {
  it('mapeia ganho, perda, proposta e reunião pelo nome', () => {
    expect(mapStageToLeadStatus('Fechado ganho')).toBe('Negocios_Ganhos');
    expect(mapStageToLeadStatus('Closed Lost')).toBe('Negocios_Perdidos');
    expect(mapStageToLeadStatus('Proposta enviada')).toBe('Proposta_Enviada');
    expect(mapStageToLeadStatus('Reunião agendada')).toBe('Reuniao_Agendada');
  });

  it('etapa desconhecida não inventa ganho/perda', () => {
    expect(mapStageToLeadStatus('Etapa X')).toBe('Lead_Recebido');
    expect(mapStageToLeadStatus('Etapa X', 'won')).toBe('Negocios_Ganhos');
  });
});

describe('buildPlatformProfile', () => {
  it('reconfigura o funil com de/para e sem PII', () => {
    const profile = buildPlatformProfile(report);
    expect(profile.version).toBe(1);
    expect(profile.stages.map((s) => s.internalStatus)).toEqual([
      'Lead_Recebido',
      'Proposta_Enviada',
      'Negocios_Ganhos',
    ]);
    expect(profile.stages[0].externalPipelineId).toBe('default');
    expect(JSON.stringify(profile)).not.toMatch(/@|telefone|email/i);
  });
});

describe('planLeadImport', () => {
  it('deduplica por externalId, pula sem id e resolve status mapeado', () => {
    const { planned, skippedNoExternalId, duplicatesInBatch } = planLeadImport(
      [
        { externalId: '1', name: 'A', stageLabel: 'Proposta enviada' },
        { externalId: '1', name: 'A2', stageLabel: 'Proposta enviada' },
        { externalId: '', name: 'Sem id' },
        { externalId: '2', name: 'B', stageLabel: 'Etapa do cliente' },
      ],
      new Map([['Etapa do cliente', 'Qualificacao_SDR']]),
    );
    expect(skippedNoExternalId).toBe(1);
    expect(duplicatesInBatch).toBe(1);
    expect(planned).toHaveLength(2);
    expect(planned[0].lead.name).toBe('A2');
    expect(planned[0].internalStatus).toBe('Proposta_Enviada');
    expect(planned[1].internalStatus).toBe('Qualificacao_SDR');
  });

  it('hash é estável e muda com o payload', () => {
    const lead = { externalId: '1', name: 'A' };
    expect(payloadHash(lead)).toBe(payloadHash({ ...lead }));
    expect(payloadHash(lead)).not.toBe(payloadHash({ ...lead, name: 'B' }));
  });

  it('hash muda quando o de/para de etapas é corrigido (remapeamento reflete)', () => {
    const lead = { externalId: '1', name: 'A', stageLabel: 'Etapa do cliente' };
    const antes = planLeadImport([lead], new Map([['Etapa do cliente', 'Lead_Recebido']]));
    const depois = planLeadImport([lead], new Map([['Etapa do cliente', 'Proposta_Enviada']]));
    expect(antes.planned[0].hash).not.toBe(depois.planned[0].hash);
    expect(payloadHash(lead, 'Lead_Recebido')).not.toBe(payloadHash(lead, 'Proposta_Enviada'));
  });
});
