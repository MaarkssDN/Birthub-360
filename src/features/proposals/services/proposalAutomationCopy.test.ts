import { beforeEach, describe, expect, it, vi } from 'vitest';

const { publish } = vi.hoisted(() => ({ publish: vi.fn(async () => undefined) }));

vi.mock('../../../lib/queue/domainEventMesh.service.js', () => ({
  domainEventMesh: { publish },
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { ProposalAutomationService } from './proposalAutomation.service.js';

const INVISIBLE = '\u200b\ufeff';

function baseParams() {
  return {
    organizationId: 'org-1',
    dealId: 'deal-1',
    customerId: 'cust-1',
    customerName: 'Empresa X',
    customerDocument: '11.222.333/0001-81',
    title: 'Proposta comercial',
    items: [
      {
        id: 'item-1',
        sku: 'SKU-1',
        name: 'Plano anual',
        quantity: 2,
        unitPriceCents: 10000,
        discountPercent: 10,
        totalPriceCents: 0,
      },
    ],
    paymentTerms: '30 dias',
    validityDays: 15,
  };
}

describe('FIX-CRM-RECEITA-27 automação de proposta sem cópia mascarada', () => {
  beforeEach(() => {
    publish.mockClear();
  });

  it('gera rascunho completo em variante gravando e publicando na forma limpa', async () => {
    const service = new ProposalAutomationService();
    const proposal = await service.generateDraftProposal({
      organizationId: 'ｏｒｇ-１\ufeff',
      dealId: 'ｄｅａｌ-１\u200b',
      customerId: 'ｃｕｓｔ-１',
      customerName: 'Ｅｍｐｒｅｓａ Ｘ\u200b',
      customerDocument: '１１.２２２.３３３/０００１-８１',
      title: 'Ｐｒｏｐｏｓｔａ comercial',
      items: [
        {
          id: 'ｉｔｅｍ-１',
          sku: 'ＳＫＵ-１\u200b',
          name: 'Ｐｌａｎｏ anual',
          quantity: 2,
          unitPriceCents: 10000,
          discountPercent: 10,
          totalPriceCents: 0,
        },
      ],
      paymentTerms: '３０ dias\u200b',
      validityDays: 15,
    });

    expect(proposal.organizationId).toBe('org-1');
    expect(proposal.dealId).toBe('deal-1');
    expect(proposal.customerId).toBe('cust-1');
    expect(proposal.customerName).toBe('Empresa X');
    expect(proposal.customerDocument).toBe('11.222.333/0001-81');
    expect(proposal.title).toBe('Proposta comercial');
    expect(proposal.items[0]).toMatchObject({ id: 'item-1', sku: 'SKU-1', name: 'Plano anual' });
    // Texto livre preserva a grafia, só o invisível sai.
    expect(proposal.paymentTerms).toBe('３０ dias');
    expect(proposal.totalCents).toBe(18000);
    expect(service.getProposal('org-1', proposal.id)).toBe(proposal);
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', aggregateId: 'deal-1' }),
      expect.anything(),
    );
  });

  it('recusa só-invisível, sem itens e número que furaria a alçada', async () => {
    const service = new ProposalAutomationService();

    await expect(
      service.generateDraftProposal({ ...baseParams(), organizationId: INVISIBLE }),
    ).rejects.toThrow(/organizationId/);
    await expect(
      service.generateDraftProposal({ ...baseParams(), title: INVISIBLE }),
    ).rejects.toThrow();
    await expect(service.generateDraftProposal({ ...baseParams(), items: [] })).rejects.toThrow();
    await expect(
      service.generateDraftProposal({ ...baseParams(), validityDays: Number.NaN }),
    ).rejects.toThrow();

    for (const item of [
      { ...baseParams().items[0], quantity: 0 },
      { ...baseParams().items[0], quantity: Number.NaN },
      { ...baseParams().items[0], unitPriceCents: -100 },
      { ...baseParams().items[0], discountPercent: Number.NaN },
      { ...baseParams().items[0], discountPercent: -5 },
      { ...baseParams().items[0], discountPercent: 150 },
      { ...baseParams().items[0], sku: INVISIBLE },
    ]) {
      await expect(
        service.generateDraftProposal({ ...baseParams(), items: [item] }),
      ).rejects.toThrow();
    }
    expect(publish).not.toHaveBeenCalled();
  });

  it('alçada: desconto alto pendente e aprovação em variante com gestor limpo', async () => {
    const service = new ProposalAutomationService();
    const proposal = await service.generateDraftProposal({
      ...baseParams(),
      items: [{ ...baseParams().items[0], discountPercent: 20 }],
    });
    expect(proposal.status).toBe('pending_manager_approval');
    expect(proposal.requiresAlcadaApproval).toBe(true);

    await expect(service.approveProposal('org-1', proposal.id, INVISIBLE)).rejects.toThrow();
    expect(service.getProposal('org-1', proposal.id)?.status).toBe('pending_manager_approval');

    const approved = await service.approveProposal(
      'ｏｒｇ-１',
      `${proposal.id}\u200b`,
      'ｇｅｓｔｏｒ-１\ufeff',
    );
    expect(approved.status).toBe('approved');
    expect(approved.alcadaApprovalReason).toContain('gestor-1');
  });

  it('assinatura: identidade/e-mail/provedor em variante casam a forma limpa', async () => {
    const service = new ProposalAutomationService();
    const proposal = await service.generateDraftProposal(baseParams());

    await expect(
      service.sendForDigitalSignature({
        organizationId: 'org-1',
        proposalId: proposal.id,
        signerEmail: INVISIBLE,
      }),
    ).rejects.toThrow();
    await expect(
      service.sendForDigitalSignature({
        organizationId: 'org-1',
        proposalId: proposal.id,
        signerEmail: 'cliente@empresa.com',
        provider: 'provedor-x' as never,
      }),
    ).rejects.toThrow();

    const sent = await service.sendForDigitalSignature({
      organizationId: 'ｏｒｇ-１\u200b',
      proposalId: `${proposal.id}\ufeff`,
      signerEmail: 'Ｃｌｉｅｎｔｅ＠Ｅｍｐｒｅｓａ．ｃｏｍ\u200b',
      provider: 'ｃｌｉｃｋｓｉｇｎ' as never,
    });
    expect(sent.status).toBe('sent_to_customer');
    expect(sent.digitalSignatureRef?.provider).toBe('clicksign');
    expect(sent.digitalSignatureRef?.signerEmail).toBe('cliente@empresa.com');
  });
});
