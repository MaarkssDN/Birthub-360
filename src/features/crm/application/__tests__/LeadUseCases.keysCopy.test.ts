import { afterEach, describe, expect, it, vi } from 'vitest';

// FIX-LEADS-44: chaves máquina do updateLead (topo e customFields/
// qualification) copiadas fullwidth/invisível eram rejeitadas como campo
// desconhecido ou gravadas incasáveis; só-invisível virava chave fantasma.
vi.mock('../dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: vi.fn(),
}));
vi.mock('../../infra/PrismaDealClosureGate.js', () => ({
  prismaDealClosureGate: { marker: 'prisma-deal-closure-gate' },
}));
vi.mock('../../../../lib/eventsBus.js', () => ({ broadcastEvent: vi.fn() }));
vi.mock('../../../../lib/queue/bitrixOutbound.queue.js', () => ({
  queueLeadPushToBitrix: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../../lib/queue/externalCrmOutbound.queue.js', () => ({
  queueLeadPushToExternalCrms: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { LeadUseCases } = await import('../LeadUseCases.js');
const { leadSchema } = await import('../../../../lib/zod.js');

function makeUseCases() {
  const repository = {
    findById: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    update: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
    updateStatus: vi.fn().mockResolvedValue({ id: 'lead-1', bitrixLeadId: null }),
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('FIX-LEADS-44 chaves de cópia no lead', () => {
  it('updateLead aceita chave fullwidth/invisível e grava a forma limpa', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.updateLead('org-1', 'lead-1', {
      ｔｉｔｌｅ: 'Novo título',
      'owner\u200b': 'user-1',
      customFields: { ｏｒｉｇｅｍ: 'feira', '\u200b\ufeff': 'fantasma' },
      qualification: { ｔｉｐｏＣａｒｇａ: 'seco\u200b' },
    } as never);
    expect(repository.update).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({
        title: 'Novo título',
        owner: 'user-1',
        customFields: { origem: 'feira' },
        qualification: { tipoCarga: 'seco' },
      }),
    );
  });

  it('mesma chave em duas grafias com valores divergentes é 400 sem gravar', async () => {
    const { useCases, repository } = makeUseCases();
    await expect(
      useCases.updateLead('org-1', 'lead-1', {
        title: 'A',
        ｔｉｔｌｅ: 'B',
      } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('leadSchema limpa chaves de customFields/qualification na criação', () => {
    const parsed = leadSchema.parse({
      customFields: { 'ｃａｎａｌ\u200b': 'site', '\ufeff': 'fantasma' },
      qualification: { ｆｒｏｔａＰｒｏｐｒｉａ: 'sim\ufeff' },
    });
    expect(parsed.customFields).toEqual({ canal: 'site' });
    expect(parsed.qualification).toEqual({ frotaPropria: 'sim' });
  });
});
