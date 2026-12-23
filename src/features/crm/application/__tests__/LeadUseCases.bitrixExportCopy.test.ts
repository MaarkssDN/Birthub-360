import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-LEADS-43: `exportLeadToBitrix` repassava leadId/connectionId/
 * statusId/assignedById crus — cópia de PDF/planilha/página ou chamador
 * interno/IA traz identificador em largura total ou com zero-width:
 * leadId 'ａｌｌ' não casava o 'all' do lote (exportava lead fantasma),
 * id só-invisível é truthy e bloqueava o padrão (conexão única/primeira),
 * e statusId/assignedById fullwidth iam errados ao Bitrix.
 */
const exportLeadToBitrixNow = vi.fn().mockResolvedValue({ exportedCount: 1 });
vi.mock('../../../integrations/bitrix/bitrix.service.js', () => ({
  exportLeadToBitrixNow,
}));
vi.mock('../dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: vi.fn(),
}));
vi.mock('../../infra/PrismaDealClosureGate.js', () => ({
  prismaDealClosureGate: { marker: 'prisma-deal-closure-gate' },
}));
vi.mock('../../../../lib/eventsBus.js', () => ({ broadcastEvent: vi.fn() }));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { LeadUseCases } = await import('../LeadUseCases.js');

function makeUseCases() {
  return new LeadUseCases({} as never);
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadUseCases export Bitrix de cópia (FIX-LEADS-43)', () => {
  it('ids fullwidth/invisível exportam na forma limpa, inclusive o all do lote', async () => {
    const useCases = makeUseCases();

    await useCases.exportLeadToBitrix('org-1', 'ｌｅａｄ\u200B-１', {
      connectionId: 'ｃｏｎｎ-１',
      statusId: 'ＮＥＷ',
      assignedById: '４２',
    });
    expect(exportLeadToBitrixNow).toHaveBeenLastCalledWith('org-1', 'lead-1', 'conn-1', {
      statusId: 'NEW',
      assignedById: '42',
    });

    await useCases.exportLeadToBitrix('org-1', 'ａｌｌ\uFEFF');
    expect(exportLeadToBitrixNow).toHaveBeenLastCalledWith('org-1', 'all', undefined, {
      statusId: undefined,
      assignedById: undefined,
    });
  });

  it('id só-invisível vale como ausente e mantém o padrão', async () => {
    const useCases = makeUseCases();

    await useCases.exportLeadToBitrix('org-1', '\u200B\uFEFF', {
      connectionId: ' \u200B ',
      statusId: '\uFEFF',
      assignedById: '\u200B',
    });
    expect(exportLeadToBitrixNow).toHaveBeenLastCalledWith('org-1', undefined, undefined, {
      statusId: undefined,
      assignedById: undefined,
    });
  });
});
