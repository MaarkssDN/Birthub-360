import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../../../lib/async-context.js';

// DEM-20261211 / B-10 (handoff 13-para-08): a varredura de anonimização automática não pode mais
// ler `Lead` sob bypass de RLS. Só `Organization` é lida sob bypass; `Lead` e `Contact` são lidos
// dentro do tenant de cada organização. Este teste usa o `requestContext` real e um Prisma falso
// que simula a RLS de tenant (só devolve linhas da organização do contexto ativo) e registra o
// contexto em que cada leitura aconteceu.

type Store = { tenantId?: string; bypassRls?: boolean } | undefined;

interface FakeLead {
  id: string;
  organizationId: string;
  contactId: string | null;
}
interface FakeContact {
  id: string;
  organizationId: string;
  name: string;
}

const db = vi.hoisted(() => ({
  organizations: [] as Array<{ id: string }>,
  leads: [] as FakeLead[],
  contacts: [] as FakeContact[],
  leadReads: [] as Array<{ store: Store; where: any; orderBy?: any; returnedOrgs: string[] }>,
  contactReads: [] as Array<{ store: Store }>,
  organizationReads: [] as Array<{ store: Store }>,
}));

const { eraseDataSubjectMock, getStore } = vi.hoisted(() => ({
  eraseDataSubjectMock: vi.fn(),
  getStore: { fn: (() => undefined) as () => Store },
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    organization: {
      findMany: async () => {
        const store = getStore.fn();
        db.organizationReads.push({ store: store ? { ...store } : undefined });
        if (!store?.bypassRls) return [];
        return db.organizations.map((o) => ({ id: o.id }));
      },
    },
    lead: {
      findMany: async (args: any) => {
        const store = getStore.fn();
        // RLS simulada: fora de um tenant nada é visível; sob bypass, tudo (como hoje, com Lead no
        // allowlist) — o teste prova que o worker não usa esse caminho.
        const visible = store?.bypassRls
          ? db.leads
          : db.leads.filter((l) => l.organizationId === store?.tenantId);
        const rows = visible.filter(
          (l) => !args?.where?.organizationId || l.organizationId === args.where.organizationId,
        );
        db.leadReads.push({
          store: store ? { ...store } : undefined,
          where: args?.where,
          orderBy: args?.orderBy,
          returnedOrgs: rows.map((r) => r.organizationId),
        });
        return rows.map((r) => ({ id: r.id, contactId: r.contactId }));
      },
    },
    contact: {
      // Leitura em lote (FIX-QUERY-INDICES-3-20261215): 1 findMany por organização com
      // id IN (...), em vez de 1 findFirst por lead. RLS simulada pelo tenant do contexto.
      findMany: async (args: any) => {
        const store = getStore.fn();
        db.contactReads.push({ store: store ? { ...store } : undefined });
        const ids: string[] = args.where.id.in;
        return db.contacts
          .filter(
            (c) =>
              c.organizationId === store?.tenantId &&
              ids.includes(c.id) &&
              c.name === args.where.name,
          )
          .map((c) => ({ id: c.id }));
      },
    },
  },
}));

vi.mock('../../../../shared/services/dataSubjectErasure.service.js', () => ({
  ANONYMIZED_CONTACT_NAME: '[titular anonimizado — LGPD]',
  eraseDataSubject: (...args: unknown[]) => eraseDataSubjectMock(...args),
}));

vi.mock('../../../../lib/queue/redis.js', () => ({ connection: {}, queuesEnabled: false }));
vi.mock('../../../../lib/queue/metrics.js', () => ({
  registerQueueForMetrics: vi.fn(),
  recordQueueDlqMessage: vi.fn(),
  recordQueueJobCompleted: vi.fn(),
}));
vi.mock('../../../../lib/queue/deadLetter.js', () => ({
  isFinalAttempt: vi.fn(),
  recordDeadLetter: vi.fn(),
}));

import { runAutoAnonymizeSweep } from '../autoAnonymizeDisqualified.worker.js';

const ORG_A = 'org-a';
const ORG_B = 'org-b';

function seedTwoTenants() {
  db.organizations = [{ id: ORG_A }, { id: ORG_B }];
  db.leads = [
    { id: 'lead-a1', organizationId: ORG_A, contactId: 'contact-a1' },
    { id: 'lead-a2', organizationId: ORG_A, contactId: 'contact-a2' },
    { id: 'lead-b1', organizationId: ORG_B, contactId: 'contact-b1' },
    { id: 'lead-b-sem-contato', organizationId: ORG_B, contactId: null },
  ];
  db.contacts = [
    { id: 'contact-a1', organizationId: ORG_A, name: 'Titular A1' },
    // Já anonimizado numa rodada anterior: não deve ser reprocessado.
    { id: 'contact-a2', organizationId: ORG_A, name: '[titular anonimizado — LGPD]' },
    { id: 'contact-b1', organizationId: ORG_B, name: 'Titular B1' },
  ];
}

describe('runAutoAnonymizeSweep — descoberta por tenant, sem bypass em Lead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getStore.fn = () => requestContext.getStore() as Store;
    db.leadReads = [];
    db.contactReads = [];
    db.organizationReads = [];
    seedTwoTenants();
    eraseDataSubjectMock.mockResolvedValue({});
  });

  it('processa os leads elegíveis de A e de B, cada um sob o próprio tenant', async () => {
    const result = await runAutoAnonymizeSweep();

    expect(result).toEqual({ anonymizedCount: 2, failedOrganizationIds: [] });
    expect(eraseDataSubjectMock).toHaveBeenCalledTimes(2);
    expect(eraseDataSubjectMock).toHaveBeenCalledWith({
      organizationId: ORG_A,
      contactId: 'contact-a1',
    });
    expect(eraseDataSubjectMock).toHaveBeenCalledWith({
      organizationId: ORG_B,
      contactId: 'contact-b1',
    });
  });

  it('nunca lê Lead nem Contact sob bypass; só Organization usa bypass', async () => {
    await runAutoAnonymizeSweep();

    expect(db.organizationReads).toHaveLength(1);
    expect(db.organizationReads[0]?.store?.bypassRls).toBe(true);

    expect(db.leadReads.map((r) => r.store?.tenantId)).toEqual([ORG_A, ORG_B]);
    for (const read of db.leadReads) {
      expect(read.store?.bypassRls).toBeFalsy();
      expect(read.where.organizationId).toBe(read.store?.tenantId);
      expect(read.where.status).toEqual({ in: ['Negocios_Perdidos'] });
      expect(read.where.updatedAt.lte).toBeInstanceOf(Date);
    }
    expect(db.contactReads.length).toBeGreaterThan(0);
    for (const read of db.contactReads) {
      expect(read.store?.bypassRls).toBeFalsy();
      expect(read.store?.tenantId).toBeTruthy();
    }
  });

  it('nenhum dado de A aparece no escopo de B (e vice-versa)', async () => {
    await runAutoAnonymizeSweep();

    for (const read of db.leadReads) {
      expect(read.returnedOrgs.every((org) => org === read.store?.tenantId)).toBe(true);
    }
    const contactsErasedForB = eraseDataSubjectMock.mock.calls
      .map(([target]) => target as { organizationId: string; contactId: string })
      .filter((t) => t.organizationId === ORG_B)
      .map((t) => t.contactId);
    expect(contactsErasedForB).toEqual(['contact-b1']);
  });

  it('erro em A não impede B, e A aparece em failedOrganizationIds', async () => {
    eraseDataSubjectMock.mockImplementation(async (target: { organizationId: string }) => {
      if (target.organizationId === ORG_A) throw new Error('falha simulada em A');
      return {};
    });

    const result = await runAutoAnonymizeSweep();

    expect(result).toEqual({ anonymizedCount: 1, failedOrganizationIds: [ORG_A] });
    expect(eraseDataSubjectMock).toHaveBeenCalledWith({
      organizationId: ORG_B,
      contactId: 'contact-b1',
    });
  });

  it('segunda rodada não reprocessa contatos já anonimizados', async () => {
    await runAutoAnonymizeSweep();
    // Simula o efeito real de eraseDataSubject na primeira rodada.
    for (const c of db.contacts) c.name = '[titular anonimizado — LGPD]';
    eraseDataSubjectMock.mockClear();

    const second = await runAutoAnonymizeSweep();

    expect(second).toEqual({ anonymizedCount: 0, failedOrganizationIds: [] });
    expect(eraseDataSubjectMock).not.toHaveBeenCalled();
  });

  it('falha ao listar organizações é propagada (o job falha e o BullMQ registra)', async () => {
    getStore.fn = () => {
      throw new Error('banco fora');
    };
    await expect(runAutoAnonymizeSweep()).rejects.toThrow('banco fora');
  });
});

describe('runAutoAnonymizeSweep — lote e ordem estável (FIX-QUERY-INDICES-3-20261215)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getStore.fn = () => requestContext.getStore() as Store;
    db.leadReads = [];
    db.contactReads = [];
    db.organizationReads = [];
  });

  it('busca leads com orderBy estável e checa contatos anonimizados em 1 leitura por organização', async () => {
    seedTwoTenants();
    eraseDataSubjectMock.mockResolvedValue({});

    await runAutoAnonymizeSweep();

    for (const read of db.leadReads) {
      expect(read.orderBy).toEqual([{ updatedAt: 'asc' }, { id: 'asc' }]);
    }
    // 2 organizações = 2 leituras de contato em lote, não 1 por lead.
    expect(db.contactReads).toHaveLength(2);
  });

  it('contato repetido em vários leads é apagado uma única vez', async () => {
    db.organizations = [{ id: ORG_A }];
    db.leads = [
      { id: 'lead-1', organizationId: ORG_A, contactId: 'contact-x' },
      { id: 'lead-2', organizationId: ORG_A, contactId: 'contact-x' },
      { id: 'lead-3', organizationId: ORG_A, contactId: 'contact-x' },
    ];
    db.contacts = [{ id: 'contact-x', organizationId: ORG_A, name: 'Titular X' }];
    eraseDataSubjectMock.mockClear();
    eraseDataSubjectMock.mockResolvedValue({});

    const result = await runAutoAnonymizeSweep();

    expect(eraseDataSubjectMock).toHaveBeenCalledTimes(1);
    expect(result.anonymizedCount).toBe(1);
  });
});
