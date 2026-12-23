import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const { publishCrmStageChange, subscribeToCrmStageChanges } = await import('../crmEventBus.js');

/**
 * FIX-PIPELINES-62: publicador direto (importação/IA) com ids em variante de
 * cópia (fullwidth/zero-width) disparava automação para tenant/lead fantasma;
 * org/lead só-invisível passava como presente.
 */
describe('crmEventBus — variante de cópia', () => {
  it('org/lead/stage/funil em variante chegam limpos ao ouvinte', async () => {
    const seen: unknown[] = [];
    const off = subscribeToCrmStageChanges((event) => {
      seen.push(event);
    });
    try {
      await publishCrmStageChange({
        organizationId: 'ｏｒｇ-１\u200b',
        leadId: 'ｌｅａｄ-２\ufeff',
        stageId: 'ｓｔａｇｅ-３',
        funnel: 'Ｎｅｇｏｃｉｏ\u200b',
        data: { status: 'Negociacao' },
      });
    } finally {
      off();
    }
    expect(seen).toEqual([
      {
        organizationId: 'org-1',
        leadId: 'lead-2',
        stageId: 'stage-3',
        funnel: 'Negocio',
        data: { status: 'Negociacao' },
      },
    ]);
  });

  it('org só-invisível não dispara automação', async () => {
    const listener = vi.fn();
    const off = subscribeToCrmStageChanges(listener);
    try {
      await publishCrmStageChange({
        organizationId: '\u200b\ufeff',
        leadId: 'lead-2',
        stageId: 'stage-3',
        data: {},
      });
    } finally {
      off();
    }
    expect(listener).not.toHaveBeenCalled();
  });

  it('lead só-invisível não dispara automação', async () => {
    const listener = vi.fn();
    const off = subscribeToCrmStageChanges(listener);
    try {
      await publishCrmStageChange({
        organizationId: 'org-1',
        leadId: '\u200b',
        stageId: 'stage-3',
        data: {},
      });
    } finally {
      off();
    }
    expect(listener).not.toHaveBeenCalled();
  });

  it('stage/funil só-invisível viram ausentes e entrada limpa idêntica', async () => {
    const seen: unknown[] = [];
    const off = subscribeToCrmStageChanges((event) => {
      seen.push(event);
    });
    try {
      await publishCrmStageChange({
        organizationId: 'org-1',
        leadId: 'lead-2',
        stageId: '\u200b',
        funnel: '\ufeff',
        data: { converted: true },
      });
      await publishCrmStageChange({
        organizationId: 'org-1',
        leadId: 'lead-2',
        stageId: 'stage-3',
        funnel: 'Negocio',
        data: {},
      });
    } finally {
      off();
    }
    expect(seen).toEqual([
      { organizationId: 'org-1', leadId: 'lead-2', data: { converted: true } },
      {
        organizationId: 'org-1',
        leadId: 'lead-2',
        stageId: 'stage-3',
        funnel: 'Negocio',
        data: {},
      },
    ]);
  });
});
