import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  sendWhatsAppMessageMock,
  leadFindManyMock,
  leadCountMock,
  orgFindManyMock,
  leadUpdateMock,
  contactFindFirstMock,
  checkOptOutMock,
} = vi.hoisted(() => ({
  sendWhatsAppMessageMock: vi.fn(),
  leadFindManyMock: vi.fn(),
  leadCountMock: vi.fn(),
  orgFindManyMock: vi.fn(),
  leadUpdateMock: vi.fn(),
  contactFindFirstMock: vi.fn(),
  checkOptOutMock: vi.fn(),
}));

vi.mock('../../../integrations/whatsapp/whatsapp.service.js', () => ({
  sendWhatsAppMessage: (...args: unknown[]) => sendWhatsAppMessageMock(...args),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: {
      findMany: (...args: unknown[]) => orgFindManyMock(...args),
    },
    lead: {
      findMany: (...args: unknown[]) => leadFindManyMock(...args),
      count: (...args: unknown[]) => leadCountMock(...args),
      update: (...args: unknown[]) => leadUpdateMock(...args),
    },
    contact: {
      findFirst: (...args: unknown[]) => contactFindFirstMock(...args),
    },
  },
}));

vi.mock('../../../../shared/services/optOutCheck.service.js', () => ({
  checkOptOutStatus: (...args: unknown[]) => checkOptOutMock(...args),
}));

vi.mock('../../../../lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: false,
}));

vi.mock('../../../../lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
  recordQueueDlqMessage: vi.fn(),
  recordQueueJobCompleted: vi.fn(),
}));

import { runDailyFollowUpScan } from '../followUp.worker.js';

const OLD = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
const leadRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'lead-1',
  organizationId: 'org-1',
  contactId: 'contact-1',
  lastInteraction: OLD,
  ...overrides,
});

function resetMocks() {
  vi.clearAllMocks();
  orgFindManyMock.mockResolvedValue([{ id: 'org-1' }]);
  leadCountMock.mockResolvedValue(1);
  leadFindManyMock.mockResolvedValue([leadRow()]);
  sendWhatsAppMessageMock.mockResolvedValue(true);
  leadUpdateMock.mockResolvedValue({});
  contactFindFirstMock.mockResolvedValue({ whatsapp: '+5511999990000', phone: null });
  checkOptOutMock.mockResolvedValue({ blocked: false, allowed: true, code: null, reason: null });
}

describe('runDailyFollowUpScan — business window enforcement', () => {
  beforeEach(resetMocks);

  it('envia follow-up automático com enforceBusinessWindow: true e leadId no context', async () => {
    const result = await runDailyFollowUpScan();

    expect(result).toMatchObject({
      eligible: 1,
      processed: 1,
      sentCount: 1,
      skippedOptOut: 0,
      failedOrganizationIds: [],
    });
    expect(checkOptOutMock).toHaveBeenCalledWith('contact-1', 'whatsapp', 'org-1');
    expect(contactFindFirstMock).toHaveBeenCalledWith({
      where: { id: 'contact-1', organizationId: 'org-1', deletedAt: null },
      select: { whatsapp: true, phone: true },
    });
    expect(leadUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lead-1', organizationId: 'org-1' } }),
    );
    expect(sendWhatsAppMessageMock).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppMessageMock).toHaveBeenCalledWith(
      'org-1',
      '+5511999990000',
      'Olá! Tudo bem? Estou passando para dar continuidade ao nosso contato de alguns dias atrás. Faz sentido falarmos sobre a proposta essa semana?',
      ['Sim, tenho interesse', 'Agora não'],
      {
        leadId: 'lead-1',
        enforceBusinessWindow: true,
        requireOptInConsent: true,
      },
    );
  });
});

describe('runDailyFollowUpScan — opt-out oficial (LGPD B-13) e isolamento de tenant', () => {
  beforeEach(resetMocks);

  it('opt-out ativo (OptOutRecord/flag/anonimizado) → NÃO envia e não toca no lead', async () => {
    checkOptOutMock.mockResolvedValue({
      blocked: true,
      allowed: false,
      code: 'OPT_OUT_SUPPRESSED',
      reason: 'Opt-out registrado',
      matchedBy: 'opt_out_record',
    });

    const result = await runDailyFollowUpScan();

    expect(result).toMatchObject({ eligible: 1, sentCount: 0, skippedOptOut: 1 });
    expect(sendWhatsAppMessageMock).not.toHaveBeenCalled();
    expect(leadUpdateMock).not.toHaveBeenCalled();
    expect(contactFindFirstMock).not.toHaveBeenCalled();
  });

  it('503 de infra citando opt-out NÃO é skippedOptOut: conta leadFailures', async () => {
    const err = Object.assign(
      new Error('EVOLUTION_WEBHOOK_URL não configurado — sem webhook o opt-out (STOP) não entra.'),
      { statusCode: 503 },
    );
    sendWhatsAppMessageMock.mockRejectedValue(err);

    const result = await runDailyFollowUpScan();

    expect(result.skippedOptOut).toBe(0);
    expect(result.leadFailures).toBe(1);
    expect(result.sentCount).toBe(0);
  });

  it('409 de gate opt-out continua skippedOptOut', async () => {
    const err = Object.assign(
      new Error('Destinatário optou por não receber mensagens (opt-out registrado).'),
      { statusCode: 409 },
    );
    sendWhatsAppMessageMock.mockRejectedValue(err);

    const result = await runDailyFollowUpScan();

    expect(result.skippedOptOut).toBe(1);
    expect(result.leadFailures).toBe(0);
  });

  it('a checagem roda ANTES de qualquer leitura do telefone e com o tenant do lead', async () => {
    await runDailyFollowUpScan();
    expect(checkOptOutMock.mock.invocationCallOrder[0]).toBeLessThan(
      contactFindFirstMock.mock.invocationCallOrder[0],
    );
    expect(checkOptOutMock).toHaveBeenCalledWith('contact-1', 'whatsapp', 'org-1');
  });

  it('descoberta exclui lead soft-deletado, filtra por organização e ordena por cursor composto', async () => {
    await runDailyFollowUpScan();
    expect(leadCountMock.mock.calls[0][0].where).toMatchObject({
      deletedAt: null,
      organizationId: 'org-1',
      status: { in: ['Lead_Recebido', 'Qualificacao_SDR'] },
    });
    expect(leadFindManyMock.mock.calls[0][0]).toMatchObject({
      where: { deletedAt: null, organizationId: 'org-1' },
      select: { id: true, contactId: true, organizationId: true, lastInteraction: true },
      orderBy: [{ lastInteraction: 'asc' }, { id: 'asc' }],
      take: 100,
    });
  });

  it('acesso cruzado: contato de OUTRA organização não resolve telefone nem envia', async () => {
    contactFindFirstMock.mockImplementation(async (args: { where: { organizationId: string } }) =>
      args.where.organizationId === 'org-OUTRA' ? { whatsapp: '+55119', phone: null } : null,
    );

    const result = await runDailyFollowUpScan();

    expect(result.sentCount).toBe(0);
    expect(result.skippedNoPhone).toBe(1);
    expect(sendWhatsAppMessageMock).not.toHaveBeenCalled();
  });

  it('falha ao checar opt-out (erro) não envia, conta optOutCheckFailed e não derruba os demais', async () => {
    leadCountMock.mockResolvedValue(2);
    leadFindManyMock.mockResolvedValue([
      leadRow(),
      leadRow({ id: 'lead-2', contactId: 'contact-2' }),
    ]);
    checkOptOutMock.mockRejectedValueOnce(new Error('db fora'));

    const result = await runDailyFollowUpScan();

    expect(result.optOutCheckFailed).toBe(1);
    expect(result.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock).toHaveBeenCalledTimes(1);
  });

  it('lead com organizationId divergente não envia e é contado (fail-closed)', async () => {
    leadFindManyMock.mockResolvedValue([leadRow({ organizationId: 'org-OUTRA' })]);

    const result = await runDailyFollowUpScan();

    expect(result.skippedOrgMismatch).toBe(1);
    expect(result.sentCount).toBe(0);
    expect(checkOptOutMock).not.toHaveBeenCalled();
    expect(sendWhatsAppMessageMock).not.toHaveBeenCalled();
  });

  it('sem contactId conta skippedNoContact; whatsapp vazio/espaços cai para phone com trim', async () => {
    leadCountMock.mockResolvedValue(2);
    leadFindManyMock.mockResolvedValue([
      leadRow({ id: 'lead-sem-contato', contactId: null }),
      leadRow({ id: 'lead-2', contactId: 'contact-2' }),
    ]);
    contactFindFirstMock.mockResolvedValue({ whatsapp: '   ', phone: ' +5511988880000 ' });

    const result = await runDailyFollowUpScan();

    expect(result.skippedNoContact).toBe(1);
    expect(result.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock.mock.calls[0][1]).toBe('+5511988880000');
  });
});

describe('runDailyFollowUpScan — Lead por tenant, sem bypass (B-10/A14 ID163)', () => {
  const leadFor = (org: string) =>
    leadRow({ id: `lead-${org}`, organizationId: org, contactId: `contact-${org}` });

  beforeEach(() => {
    resetMocks();
    contactFindFirstMock.mockImplementation(
      async (args: { where: { organizationId: string } }) => ({
        whatsapp: `+55119${args.where.organizationId.length}0000000`,
        phone: null,
      }),
    );
  });

  it('só Organization é lida sob bypass; Lead é lido sob o tenant de cada organização (A/B)', async () => {
    const { requestContext } = await import('../../../../lib/async-context.js');
    const seen: Array<{ model: string; store: { tenantId?: string; bypassRls?: boolean } }> = [];
    orgFindManyMock.mockImplementation(async () => {
      seen.push({ model: 'organization', store: { ...requestContext.getStore() } });
      return [{ id: 'org-A' }, { id: 'org-B' }];
    });
    leadFindManyMock.mockImplementation(async (args: { where: { organizationId: string } }) => {
      seen.push({ model: 'lead', store: { ...requestContext.getStore() } });
      return [leadFor(args.where.organizationId)];
    });

    const result = await runDailyFollowUpScan();

    expect(result).toMatchObject({ eligible: 2, sentCount: 2, failedOrganizationIds: [] });
    expect(seen[0]).toEqual({ model: 'organization', store: { bypassRls: true } });
    const leadReads = seen.filter((s) => s.model === 'lead');
    expect(leadReads.map((r) => r.store.tenantId)).toEqual(['org-A', 'org-B']);
    for (const r of leadReads) expect(r.store.bypassRls).toBeUndefined();
    expect(sendWhatsAppMessageMock.mock.calls.map((c) => c[0])).toEqual(['org-A', 'org-B']);
    expect(leadUpdateMock.mock.calls.map((c) => c[0].where)).toEqual([
      { id: 'lead-org-A', organizationId: 'org-A' },
      { id: 'lead-org-B', organizationId: 'org-B' },
    ]);
  });

  it('falha na varredura de uma organização não interrompe as outras e é reportada uma vez', async () => {
    orgFindManyMock.mockResolvedValue([{ id: 'org-A' }, { id: 'org-A' }, { id: 'org-B' }]);
    leadCountMock.mockImplementation(async (args: { where: { organizationId: string } }) => {
      if (args.where.organizationId === 'org-A') throw new Error('rls/db');
      return 1;
    });
    leadFindManyMock.mockImplementation(async (args: { where: { organizationId: string } }) => [
      leadFor(args.where.organizationId),
    ]);

    const result = await runDailyFollowUpScan();

    expect(result.failedOrganizationIds).toEqual(['org-A']);
    expect(result.eligible).toBe(1);
    expect(result.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock.mock.calls.map((c) => c[0])).toEqual(['org-B']);
  });

  it('normaliza IDs: trim/dedup preservando ordem, sem fundir caixa diferente, descarta vazios', async () => {
    orgFindManyMock.mockResolvedValue([
      { id: ' org-A ' },
      { id: 'org-A' },
      { id: '' },
      { id: '   ' },
      { id: 'org-a' },
      { id: 'org-B' },
    ]);
    leadCountMock.mockResolvedValue(0);
    leadFindManyMock.mockResolvedValue([]);

    await runDailyFollowUpScan();

    expect(leadCountMock.mock.calls.map((c) => c[0].where.organizationId)).toEqual([
      'org-A',
      'org-a',
      'org-B',
    ]);
  });

  it('falha ao enumerar Organization propaga e nenhum envio acontece (fail-closed)', async () => {
    orgFindManyMock.mockRejectedValue(new Error('db fora'));

    await expect(runDailyFollowUpScan()).rejects.toThrow('db fora');
    expect(sendWhatsAppMessageMock).not.toHaveBeenCalled();
    expect(leadFindManyMock).not.toHaveBeenCalled();
  });
});

describe('runDailyFollowUpScan — cap 500/org anti-starvation com cursor (A14 ID163)', () => {
  beforeEach(resetMocks);

  type Row = ReturnType<typeof leadRow>;
  // Mock de paginação que honra o cursor composto (lastInteraction, id) como o Postgres faria.
  function paginate(rows: Row[]) {
    leadFindManyMock.mockImplementation(
      async (args: {
        take: number;
        where: {
          lastInteraction: { lte: Date };
          OR?: Array<Record<string, Record<string, unknown>>>;
        };
      }) => {
        const sorted = rows
          .filter(
            (r) =>
              (r.lastInteraction as Date).getTime() <= args.where.lastInteraction.lte.getTime(),
          )
          .sort((a, b) => {
            const byDate =
              (a.lastInteraction as Date).getTime() - (b.lastInteraction as Date).getTime();
            return byDate !== 0 ? byDate : String(a.id).localeCompare(String(b.id));
          });
        let start = 0;
        const or = args.where.OR;
        if (or) {
          const gt = or[0].lastInteraction.gt as Date;
          const eqId = or[1].id.gt as string;
          start = sorted.findIndex(
            (r) =>
              (r.lastInteraction as Date).getTime() > gt.getTime() ||
              ((r.lastInteraction as Date).getTime() === gt.getTime() && String(r.id) > eqId),
          );
          if (start === -1) return [];
        }
        return sorted.slice(start, start + args.take);
      },
    );
  }

  it('starvation: 600 elegíveis com 500 inelegíveis antigos à frente alcança os 100 processáveis', async () => {
    const rows: Row[] = [];
    for (let i = 0; i < 500; i++) {
      rows.push(
        leadRow({
          id: `lead-inelegivel-${String(i).padStart(4, '0')}`,
          contactId: null,
          lastInteraction: new Date(OLD.getTime() + i * 1000),
        }),
      );
    }
    for (let i = 0; i < 100; i++) {
      rows.push(
        leadRow({
          id: `lead-processavel-${String(i).padStart(4, '0')}`,
          contactId: `contact-${i}`,
          lastInteraction: new Date(OLD.getTime() + (500 + i) * 1000),
        }),
      );
    }
    leadCountMock.mockResolvedValue(600);
    paginate(rows);

    const result = await runDailyFollowUpScan();

    expect(result.eligible).toBe(600);
    expect(result.processed).toBe(600);
    expect(result.skippedNoContact).toBe(500);
    expect(result.sentCount).toBe(100);
    expect(sendWhatsAppMessageMock).toHaveBeenCalledTimes(100);
  });

  it('cap exato por organização com empate de lastInteraction: não pula nem repete; resto no ciclo seguinte', async () => {
    const rows = ['lead-a', 'lead-b', 'lead-c'].map((id) =>
      leadRow({ id, contactId: `contact-${id}`, lastInteraction: OLD }),
    );
    leadCountMock.mockResolvedValue(3);
    paginate(rows);
    // Update real tiraria o lead da elegibilidade; o mock simula mutando lastInteraction.
    leadUpdateMock.mockImplementation(async (args: { where: { id: string } }) => {
      const row = rows.find((r) => r.id === args.where.id);
      if (row) row.lastInteraction = new Date();
      return {};
    });

    const first = await runDailyFollowUpScan({ maxProcessablePerOrganization: 2, pageSize: 2 });
    expect(first.sentCount).toBe(2);
    expect(sendWhatsAppMessageMock.mock.calls.map((c) => c[4].leadId)).toEqual([
      'lead-a',
      'lead-b',
    ]);

    sendWhatsAppMessageMock.mockClear();
    const second = await runDailyFollowUpScan({ maxProcessablePerOrganization: 2, pageSize: 2 });
    expect(second.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock.mock.calls.map((c) => c[4].leadId)).toEqual(['lead-c']);
  });

  it('bloqueio por consentimento/janela e falha de envio não consomem o cap', async () => {
    const rows = ['lead-consent', 'lead-window', 'lead-fail', 'lead-ok'].map((id, i) =>
      leadRow({
        id,
        contactId: `contact-${id}`,
        lastInteraction: new Date(OLD.getTime() + i * 1000),
      }),
    );
    leadCountMock.mockResolvedValue(4);
    paginate(rows);
    sendWhatsAppMessageMock
      .mockRejectedValueOnce(
        Object.assign(
          new Error(
            'Envio de WhatsApp bloqueado: destinatário não possui consentimento opt-in registrado.',
          ),
          { statusCode: 409 },
        ),
      )
      .mockRejectedValueOnce(
        Object.assign(
          new Error(
            'Envio de WhatsApp bloqueado: fora do horário comercial permitido para o destinatário.',
          ),
          { statusCode: 409 },
        ),
      )
      .mockRejectedValueOnce(new Error('transporte fora'))
      .mockResolvedValue(true);

    const result = await runDailyFollowUpScan({ maxProcessablePerOrganization: 1, pageSize: 2 });

    expect(result.skippedNoConsent).toBe(1);
    expect(result.skippedWindow).toBe(1);
    expect(result.leadFailures).toBe(1);
    expect(result.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock).toHaveBeenCalledTimes(4);
  });

  it('envio ok + update falho: sentCount não subconta e leadFailures registra', async () => {
    leadUpdateMock.mockRejectedValue(new Error('db fora'));

    const result = await runDailyFollowUpScan();

    expect(result.sentCount).toBe(1);
    expect(result.leadFailures).toBe(1);
  });

  it('página repetida (sobreposição) não gera segundo envio ao mesmo lead', async () => {
    leadFindManyMock.mockResolvedValue([leadRow()]);

    const result = await runDailyFollowUpScan({ pageSize: 1 });

    expect(result.sentCount).toBe(1);
    expect(sendWhatsAppMessageMock).toHaveBeenCalledTimes(1);
  });
});
