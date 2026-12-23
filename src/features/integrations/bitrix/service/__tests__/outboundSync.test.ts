import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bitrixSyncFailuresTotal } from '../metrics.js';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const auditServiceMock = { log: vi.fn() };
vi.mock('@/lib/audit/audit.service', () => ({ AuditService: auditServiceMock }));

vi.mock('@/lib/enumMap', () => ({ fromPrismaLeadStatus: (s: string) => s }));

const prismaMock = {
  lead: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  bitrixConnection: { findFirst: vi.fn(), findMany: vi.fn() },
  bitrixSyncLog: { create: vi.fn(), findMany: vi.fn() },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

const clientMock = { callBitrix: vi.fn(), getConnectionWebhookUrl: vi.fn() };
vi.mock('../client.js', () => clientMock);

vi.mock('../customFields.js', () => ({
  resolveEnumMaps: vi.fn().mockResolvedValue(new Map()),
  buildOutboundCustomFieldsWithReport: vi.fn().mockReturnValue({ fields: {}, dropped: [] }),
}));

const WEBHOOK_URL = 'https://portal.bitrix24.com.br/rest/1/token/';
const baseLead = {
  id: 'lead-1',
  organizationId: 'org-1',
  status: 'Lead_Recebido',
  temperature: null,
  score: null,
  pic: null,
  qualification: null,
  bitrixLeadId: null as string | null,
  company: {
    tradeName: 'Empresa X',
    legalName: 'Empresa X LTDA',
    observations: null,
    phones: [],
    emails: [],
  },
  contact: { name: 'Fulano Silva', phone: '11999999999', email: 'fulano@empresax.com.br' },
};

beforeEach(() => {
  vi.clearAllMocks();
  bitrixSyncFailuresTotal.reset();
  prismaMock.bitrixSyncLog.create.mockResolvedValue({});
  prismaMock.lead.update.mockResolvedValue({});
  prismaMock.lead.updateMany.mockResolvedValue({ count: 1 }); // reivindica a corrida por padrão
  // PEND-170: resolvedor fail-closed — por padrão, conexão única da org e sem evidência de sync.
  prismaMock.bitrixConnection.findMany.mockResolvedValue([
    { id: 'conn-1', webhookUrl: WEBHOOK_URL, label: 'Portal' },
  ]);
  prismaMock.bitrixSyncLog.findMany.mockResolvedValue([]);
});

describe('syncLeadToBitrix — criação (P1-3, P2-2, P2-3 da auditoria)', () => {
  it('cria via crm.lead.add quando bitrixLeadId é nulo e não há duplicata no Bitrix, e grava bitrixSyncStatus=synced', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
    clientMock.callBitrix.mockImplementation(async (_url: string, method: string) => {
      if (method === 'crm.duplicate.findbycomm') return { result: {} };
      if (method === 'crm.lead.add') return { result: '999' };
      return { result: {} };
    });

    const { pushLeadToBitrix } = await import('../outboundSync.js');

    await pushLeadToBitrix('org-1', 'lead-1');

    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_URL,
      'crm.lead.add',
      expect.anything(),
      expect.anything(),
    );
    expect(prismaMock.lead.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bitrixLeadId: '999',
          bitrixSyncStatus: 'synced',
          bitrixSyncError: null,
        }),
      }),
    );
  });

  it('atualiza via crm.lead.update quando bitrixLeadId já existe, sem checar duplicidade nem reivindicar a trava de criação', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead, bitrixLeadId: '555' });
    clientMock.callBitrix.mockResolvedValue({ result: {} });
    clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    const result = await exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1');

    expect(result.bitrixLeadId).toBe('555');
    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_URL,
      'crm.lead.update',
      { id: '555', fields: expect.anything() },
      expect.anything(),
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalledWith(
      expect.anything(),
      'crm.duplicate.findbycomm',
      expect.anything(),
      expect.anything(),
    );
    // sem claim de criação: a única escrita é o status synced escopado por tenant
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'lead-1', organizationId: 'org-1' } }),
    );
  });

  it('P2-2 CORRIGIDO: reaproveita um Lead já existente no Bitrix (achado por e-mail/telefone via crm.duplicate.findbycomm) em vez de criar um duplicado', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
    clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
    clientMock.callBitrix.mockImplementation(async (_url: string, method: string) => {
      if (method === 'crm.duplicate.findbycomm') return { result: { LEAD: ['777'] } };
      return { result: {} };
    });

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    const result = await exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1');

    expect(result.bitrixLeadId).toBe('777');
    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_URL,
      'crm.lead.update',
      { id: '777', fields: expect.anything() },
      expect.anything(),
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalledWith(
      expect.anything(),
      'crm.lead.add',
      expect.anything(),
      expect.anything(),
    );
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ bitrixLeadId: '777', bitrixSyncStatus: 'synced' }),
      }),
    );
  });

  it('segue para crm.lead.add normalmente quando crm.duplicate.findbycomm falha (portal antigo/sem permissão) — dedup é best-effort, não bloqueante', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
    clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
    clientMock.callBitrix.mockImplementation(async (_url: string, method: string) => {
      if (method === 'crm.duplicate.findbycomm')
        throw new Error('Método não suportado por este webhook');
      if (method === 'crm.lead.add') return { result: '321' };
      return { result: {} };
    });

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    const result = await exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1');

    expect(result.bitrixLeadId).toBe('321');
  });

  it('P2-3 CORRIGIDO: se outra exportação concorrente já reivindicou a criação (updateMany conta 0), lança 409 em vez de arriscar criar um segundo Lead no Bitrix', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
    clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
    prismaMock.lead.updateMany.mockResolvedValue({ count: 0 }); // outra chamada já reivindicou

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    await expect(exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1')).rejects.toThrow(
      /já está sendo sincronizado/i,
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalledWith(
      expect.anything(),
      'crm.lead.add',
      expect.anything(),
      expect.anything(),
    );
  });

  it('P1-3 CORRIGIDO: em falha do Bitrix, grava bitrixSyncStatus=failed com o motivo em vez de deixar a falha só no log', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
    clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
    clientMock.callBitrix.mockImplementation(async (_url: string, method: string) => {
      if (method === 'crm.duplicate.findbycomm') return { result: {} };
      throw new Error('Bitrix24 aplicou limite de chamadas (HTTP 429).');
    });

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    await expect(exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1')).rejects.toThrow(
      /limite de chamadas/i,
    );

    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bitrixSyncStatus: 'failed',
          bitrixSyncError: expect.stringContaining('limite de chamadas'),
        }),
      }),
    );
    expect(prismaMock.bitrixSyncLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'failed' }),
      }),
    );

    // Handoff 10-para-06 (bloqueador #11): a falha também precisa incrementar o Counter
    // Prometheus consumido pelo alerta BitrixSyncFailuresHigh, não só o log/BitrixSyncLog.
    const metric = await bitrixSyncFailuresTotal.get();
    const point = metric.values.find(
      (v) => v.labels.tenant === 'org-1' && v.labels.entity === 'lead',
    );
    expect(point?.value).toBe(1);
  });

  it(
    'ONDA-021 P0-01/T07: o claim aceita ' +
      "'syncing'" +
      ' não-sincronizado OU syncing órfão mais velho que o TTL (recuperação de lead preso em 409)',
    async () => {
      prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
      clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
      clientMock.callBitrix.mockImplementation(async (_url: string, method: string) => {
        if (method === 'crm.duplicate.findbycomm') return { result: {} };
        if (method === 'crm.lead.add') return { result: '888' };
        return { result: {} };
      });

      const { exportLeadToBitrixNow, BITRIX_SYNCING_STALE_TTL_MS } = await import(
        '../outboundSync.js'
      );
      await exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1');

      expect(BITRIX_SYNCING_STALE_TTL_MS).toBe(15 * 60 * 1000);
      const updateManyCall = prismaMock.lead.updateMany.mock.calls[0]?.[0] as {
        where: { OR: unknown[] };
      };
      // O where precisa ter a cláusula OR de reclaim: sem ela um lead órfão em 'syncing'
      // nunca mais poderia ser exportado (count sempre 0 → 409 eterno).
      expect(updateManyCall.where.OR).toHaveLength(2);
      expect(updateManyCall.where.OR[1]).toEqual(
        expect.objectContaining({
          bitrixSyncStatus: 'syncing',
          updatedAt: expect.objectContaining({ lt: expect.any(Date) }),
        }),
      );
      const staleBefore = (
        updateManyCall.where.OR[1] as { updatedAt: { lt: Date } }
      ).updatedAt.lt.getTime();
      expect(Date.now() - staleBefore).toBeGreaterThanOrEqual(BITRIX_SYNCING_STALE_TTL_MS);
    },
  );

  it('ONDA-021 P0-01/T07: quando o reclaim atômico perde a corrida (count 0), o lead NÃO é duplicado no Bitrix — segue 409', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
    clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
    prismaMock.lead.updateMany.mockResolvedValue({ count: 0 });

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    await expect(exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1')).rejects.toThrow(
      /já está sendo sincronizado/i,
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalledWith(
      expect.anything(),
      'crm.lead.add',
      expect.anything(),
      expect.anything(),
    );
  });

  it('inclui STATUS_ID/ASSIGNED_BY_ID no payload quando overrides são passados (P3-2)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead, bitrixLeadId: '555' });
    clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
    clientMock.callBitrix.mockResolvedValue({ result: {} });

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    await exportLeadToBitrixNow('org-1', 'lead-1', 'conn-1', {
      statusId: 'NEW',
      assignedById: '42',
    });

    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_URL,
      'crm.lead.update',
      { id: '555', fields: expect.objectContaining({ STATUS_ID: 'NEW', ASSIGNED_BY_ID: '42' }) },
      expect.anything(),
    );
  });
});

describe('pushLeadToBitrix — automático', () => {
  it('relança o erro quando a sincronização falha (o worker BullMQ reagenda o retry)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead });
    clientMock.callBitrix.mockRejectedValue(new Error('Falha de rede'));

    const { pushLeadToBitrix } = await import('../outboundSync.js');
    await expect(pushLeadToBitrix('org-1', 'lead-1')).rejects.toThrow('Falha de rede');
  });

  it('não faz nada (sem lançar) quando a organização não tem conexão Bitrix', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([]);
    const { pushLeadToBitrix } = await import('../outboundSync.js');
    await expect(pushLeadToBitrix('org-1', 'lead-1')).resolves.toBeUndefined();
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });
});

describe('PEND-170 — resolução fail-closed de conexão multi-portal', () => {
  const CONN_2_URL = 'https://portal-dois.bitrix24.com.br/rest/1/token2/';
  const twoConnections = [
    { id: 'conn-1', webhookUrl: WEBHOOK_URL, label: 'Portal A' },
    { id: 'conn-2', webhookUrl: CONN_2_URL, label: 'Portal B' },
  ];

  it('exportLeadToBitrixNow sem connectionId usa a conexão da EVIDÊNCIA de sync do lead, não a mais antiga', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead, bitrixLeadId: '555' });
    // Duas conexões na org, mas o histórico prova que este lead vive no portal B (conn-2).
    prismaMock.bitrixConnection.findMany.mockResolvedValue(twoConnections);
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([{ connectionId: 'conn-2' }]);
    prismaMock.bitrixConnection.findFirst.mockResolvedValue({
      id: 'conn-2',
      webhookUrl: CONN_2_URL,
      label: 'Portal B',
    });
    clientMock.callBitrix.mockResolvedValue({ result: {} });

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    const result = await exportLeadToBitrixNow('org-1', 'lead-1');

    expect(result.bitrixLeadId).toBe('555');
    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      CONN_2_URL,
      'crm.lead.update',
      { id: '555', fields: expect.anything() },
      expect.anything(),
    );
  });

  it('exportLeadToBitrixNow recusa (409) quando há múltiplas conexões e nenhuma evidência — nenhum callBitrix', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead, bitrixLeadId: '555' });
    prismaMock.bitrixConnection.findMany.mockResolvedValue(twoConnections);
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([]);

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    await expect(exportLeadToBitrixNow('org-1', 'lead-1')).rejects.toThrow(
      /mais de uma conexão Bitrix24/i,
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });

  it('exportação em lote sem connectionId recusa quando há múltiplas conexões (fail-closed)', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue(twoConnections);

    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    await expect(exportLeadToBitrixNow('org-1')).rejects.toThrow(/mais de uma conexão Bitrix24/i);
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
    expect(prismaMock.lead.findMany).not.toHaveBeenCalled();
  });

  it('pushLeadToBitrix com conexão ambígua NÃO propaga para retry do BullMQ: marca failed e não chama o Bitrix', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue(twoConnections);
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([]);

    const { pushLeadToBitrix } = await import('../outboundSync.js');
    await expect(pushLeadToBitrix('org-1', 'lead-1')).resolves.toBeUndefined();

    expect(clientMock.callBitrix).not.toHaveBeenCalled();
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled(); // nem chegou a ler o lead p/ sync
    expect(prismaMock.lead.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead-1', organizationId: 'org-1' },
        data: expect.objectContaining({
          bitrixSyncStatus: 'failed',
          bitrixSyncError: expect.stringContaining('mais de uma conexão'),
        }),
      }),
    );
  });

  it('postCommentToBitrix propaga 409 quando o lead tem evidência de sync em DOIS portais', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      ...baseLead,
      bitrixLeadId: '555',
      bitrixDealId: null,
    });
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([
      { connectionId: 'conn-1' },
      { connectionId: 'conn-2' },
    ]);

    const { postCommentToBitrix } = await import('../outboundSync.js');
    await expect(postCommentToBitrix('org-1', 'lead-1', 'comentário')).rejects.toThrow(
      /mais de uma conexão Bitrix24/i,
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });

  it('exportação em lote tem teto por chamada e reporta remainingCount', async () => {
    prismaMock.lead.count.mockResolvedValue(1200);
    prismaMock.lead.findMany.mockResolvedValue([{ id: 'lead-1' }]);
    prismaMock.lead.findFirst.mockResolvedValue({ ...baseLead, bitrixLeadId: '777' });
    clientMock.callBitrix.mockResolvedValue({ result: true });
    const { exportLeadToBitrixNow } = await import('../outboundSync.js');
    const result = await exportLeadToBitrixNow('org-1');
    expect(prismaMock.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500, orderBy: { createdAt: 'asc' } }),
    );
    expect(result.exportedCount).toBe(1);
    expect(result.remainingCount).toBe(1199);
  });

  it('postComment concorrente com mesmo dedupRef posta uma vez só (trava check-then-add)', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({
      ...baseLead,
      bitrixLeadId: '555',
      bitrixDealId: null,
    });
    let adds = 0;
    clientMock.callBitrix.mockImplementation(async (_url: string, method: string) => {
      if (method === 'crm.timeline.comment.list') {
        await new Promise((r) => setTimeout(r, 20));
        return { result: [] };
      }
      if (method === 'crm.timeline.comment.add') {
        adds++;
        return { result: 1 };
      }
      return { result: {} };
    });
    const { postCommentToBitrix } = await import('../outboundSync.js');
    const [a, b] = await Promise.all([
      postCommentToBitrix('org-1', 'lead-1', 'oi', { dedupRef: 'ref-1' }),
      postCommentToBitrix('org-1', 'lead-1', 'oi', { dedupRef: 'ref-1' }),
    ]);
    expect(adds).toBe(1);
    expect(a.bitrixRecordId).toBe('555');
    expect(b.bitrixRecordId).toBe('555');
  });
});
