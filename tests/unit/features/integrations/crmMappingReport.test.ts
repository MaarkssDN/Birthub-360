import { describe, expect, it } from 'vitest';
import {
  buildCrmMappingReport,
  classifyStageOutcome,
} from '../../../../src/features/integrations/shared/crmMappingReport.js';
import type { CrmRecord } from '../../../../packages/crm-connector/src/index.js';

function record(partial: Partial<CrmRecord>): CrmRecord {
  return {
    kind: 'deal',
    externalId: '1',
    provider: 'bitrix',
    connectionId: 'c1',
    title: 'Negócio',
    customFields: {},
    ...partial,
  };
}

describe('classifyStageOutcome', () => {
  it('reconhece ganho e perda em pt-BR e inglês', () => {
    expect(classifyStageOutcome('Negócio Ganho')).toBe('won');
    expect(classifyStageOutcome('closedwon')).toBe('won');
    expect(classifyStageOutcome('Perdido')).toBe('lost');
    expect(classifyStageOutcome('Proposta enviada')).toBe('open');
  });
});

describe('buildCrmMappingReport', () => {
  it('resume funil, ganhos/perdas, win rate e fontes sem PII', () => {
    const report = buildCrmMappingReport({
      provider: 'bitrix',
      stages: [
        { id: 'NEW', name: 'Novo' },
        { id: 'WON', name: 'Ganho' },
        { id: 'LOSE', name: 'Perdido' },
      ],
      records: [
        record({ externalId: '1', stageId: 'NEW', sourceId: 'WEB' }),
        record({ externalId: '2', stageId: 'WON', sourceId: 'WEB' }),
        record({ externalId: '3', stageId: 'WON', sourceId: 'CALL' }),
        record({ externalId: '4', stageId: 'LOSE' }),
      ],
      totalReported: 42,
      generatedAt: '2027-01-02T00:00:00.000Z',
    });
    expect(report.sampleSize).toBe(4);
    expect(report.totalReported).toBe(42);
    expect(report.totals).toEqual({ open: 1, won: 2, lost: 1, winRate: 2 / 3 });
    expect(report.sources[0]).toEqual({ sourceId: 'WEB', recordCount: 2 });
    expect(JSON.stringify(report)).not.toContain('Negócio');
  });

  it('winRate é null sem registros fechados', () => {
    const report = buildCrmMappingReport({ provider: 'hubspot', stages: [], records: [] });
    expect(report.totals.winRate).toBeNull();
  });
});
