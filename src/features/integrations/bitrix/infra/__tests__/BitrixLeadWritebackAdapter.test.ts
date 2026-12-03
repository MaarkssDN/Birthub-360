import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BitrixLeadWritebackAdapter } from '../BitrixLeadWritebackAdapter.js';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { prismaMock, clientMock } = vi.hoisted(() => ({
  prismaMock: {
    bitrixConnection: { findFirst: vi.fn(), findMany: vi.fn() },
    bitrixSyncLog: { findMany: vi.fn() },
  },
  clientMock: { callBitrix: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../../service/client.js', () => clientMock);

const ORG_A = 'org-tenant-a';
const ORG_B = 'org-tenant-b';
const CONN_A1 = 'conn-a-1';
const CONN_A2 = 'conn-a-2';
const WEBHOOK_A1 = 'https://portal-a1.bitrix24.com.br/rest/1/tokenA1/';
const WEBHOOK_A2 = 'https://portal-a2.bitrix24.com.br/rest/1/tokenA2/';
const WEBHOOK_B1 = 'https://portal-b1.bitrix24.com.br/rest/1/tokenB1/';

const FIELDS = { UF_CRM_123: 'valor de teste' };

function conn(id: string, webhookUrl: string, organizationId = ORG_A) {
  return { id, webhookUrl, organizationId };
}

beforeEach(() => {
  vi.clearAllMocks();
  clientMock.callBitrix.mockResolvedValue({ result: true });
  prismaMock.bitrixSyncLog.findMany.mockResolvedValue([]);
});

describe('BitrixLeadWritebackAdapter — resolução fail-closed de conexão (ONDA-027/PEND-137)', () => {
  it('org com UMA conexão e sem evidência de sync: usa a única conexão (associação inequívoca)', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([conn(CONN_A1, WEBHOOK_A1)]);

    const adapter = new BitrixLeadWritebackAdapter();
    await adapter.updateLeadFields(ORG_A, 'bx-lead-1', FIELDS);

    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_A1,
      'crm.lead.update',
      { id: 'bx-lead-1', fields: FIELDS },
      expect.objectContaining({ correlationId: expect.any(String) }),
    );
    // Nem consulta evidência por registro quando... na verdade consulta — o que importa é o resultado.
    expect(prismaMock.bitrixSyncLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: ORG_A,
          entityType: 'lead',
          bitrixRecordId: 'bx-lead-1',
        }),
      }),
    );
  });

  it('org com MÚLTIPLAS conexões e sem evidência nem connectionId: RECUSA — nunca escolhe a mais antiga', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([
      conn(CONN_A1, WEBHOOK_A1),
      conn(CONN_A2, WEBHOOK_A2),
    ]);

    const adapter = new BitrixLeadWritebackAdapter();
    await expect(adapter.updateLeadFields(ORG_A, 'bx-lead-1', FIELDS)).rejects.toThrow(
      /múltiplas conexões|inequivocamente/,
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });

  it('evidência de sync aponta para UMA conexão: usa exatamente ela mesmo com múltiplas conexões na org', async () => {
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([{ connectionId: CONN_A2 }]);
    prismaMock.bitrixConnection.findFirst.mockResolvedValue(conn(CONN_A2, WEBHOOK_A2));

    const adapter = new BitrixLeadWritebackAdapter();
    await adapter.updateLeadFields(ORG_A, 'bx-lead-9', FIELDS);

    expect(prismaMock.bitrixConnection.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: CONN_A2, organizationId: ORG_A } }),
    );
    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_A2,
      'crm.lead.update',
      expect.anything(),
      expect.anything(),
    );
  });

  it('evidência de sync em MAIS DE UMA conexão: RECUSA por ambiguidade', async () => {
    prismaMock.bitrixSyncLog.findMany.mockResolvedValue([
      { connectionId: CONN_A1 },
      { connectionId: CONN_A2 },
    ]);

    const adapter = new BitrixLeadWritebackAdapter();
    await expect(adapter.updateLeadFields(ORG_A, 'bx-lead-1', FIELDS)).rejects.toThrow(
      /ambiguidade|mais de uma conexão/,
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });

  it('connectionId explícito válido: usa a conexão informada', async () => {
    prismaMock.bitrixConnection.findFirst.mockResolvedValue(conn(CONN_A2, WEBHOOK_A2));

    const adapter = new BitrixLeadWritebackAdapter();
    await adapter.updateLeadFields(ORG_A, 'bx-lead-1', FIELDS, { connectionId: CONN_A2 });

    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_A2,
      'crm.lead.update',
      expect.anything(),
      expect.anything(),
    );
    // Com connectionId explícito, evidência de sync nem é consultada.
    expect(prismaMock.bitrixSyncLog.findMany).not.toHaveBeenCalled();
  });

  it('connectionId explícito de OUTRO tenant: RECUSA — nunca cai para a conexão do próprio tenant', async () => {
    // O findFirst filtra por { id, organizationId } — a conexão do tenant B não é encontrada
    // quando consultada no contexto do tenant A.
    prismaMock.bitrixConnection.findFirst.mockResolvedValue(null);

    const adapter = new BitrixLeadWritebackAdapter();
    await expect(
      adapter.updateLeadFields(ORG_A, 'bx-lead-1', FIELDS, {
        connectionId: 'conn-de-outro-tenant',
      }),
    ).rejects.toThrow(/não existe ou não pertence/);
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });

  it('TENANT A×B: writeback da org A com connectionId da org B é recusado; writeback da org B usa o portal da org B', async () => {
    // Org A pede explicitamente a conexão da org B → findFirst com {id: CONN_B?, org A} → null.
    prismaMock.bitrixConnection.findFirst.mockImplementation(async (args: any) => {
      const { id, organizationId } = args?.where ?? {};
      if (id === 'conn-b-1' && organizationId === ORG_B) return conn('conn-b-1', WEBHOOK_B1, ORG_B);
      return null;
    });
    // Org B sem connectionId, com conexão única → caminho inequívoco.
    prismaMock.bitrixConnection.findMany.mockImplementation(async (args: any) => {
      if (args?.where?.organizationId === ORG_B) return [conn('conn-b-1', WEBHOOK_B1, ORG_B)];
      return [];
    });

    const adapter = new BitrixLeadWritebackAdapter();

    await expect(
      adapter.updateLeadFields(ORG_A, 'bx-lead-1', FIELDS, { connectionId: 'conn-b-1' }),
    ).rejects.toThrow(/não existe ou não pertence/);
    expect(clientMock.callBitrix).not.toHaveBeenCalled();

    await adapter.updateContactFields(ORG_B, 'bx-contact-7', FIELDS);
    expect(clientMock.callBitrix).toHaveBeenCalledWith(
      WEBHOOK_B1,
      'crm.contact.update',
      { id: 'bx-contact-7', fields: FIELDS },
      expect.anything(),
    );
  });

  it('COMPANY/CONTACT não consultam evidência de sync (bitrixRecordId do log só tem ids de lead/deal) — múltiplas conexões = recusa', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([
      conn(CONN_A1, WEBHOOK_A1),
      conn(CONN_A2, WEBHOOK_A2),
    ]);

    const adapter = new BitrixLeadWritebackAdapter();
    await expect(adapter.updateCompanyFields(ORG_A, 'bx-company-3', FIELDS)).rejects.toThrow(
      /múltiplas conexões|inequivocamente/,
    );
    expect(prismaMock.bitrixSyncLog.findMany).not.toHaveBeenCalled();
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });

  it('org sem nenhuma conexão Bitrix: erro explícito 409', async () => {
    prismaMock.bitrixConnection.findMany.mockResolvedValue([]);

    const adapter = new BitrixLeadWritebackAdapter();
    await expect(adapter.updateLeadFields(ORG_A, 'bx-lead-1', FIELDS)).rejects.toThrow(
      /Nenhuma conexão Bitrix24 configurada/,
    );
    expect(clientMock.callBitrix).not.toHaveBeenCalled();
  });
});
