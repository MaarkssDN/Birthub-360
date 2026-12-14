import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONTACT_RELATIONS,
  DedupExecutorError,
  executeContactMerge,
  expireDedupJournals,
  ignoreContactGroup,
  previewContactDuplicates,
  revertContactMerge,
} from '../contactDedupExecutor.js';

/**
 * Fatia 1b passo 4 — executor de contato com fake em memória (sintético).
 * Prova de integração sob RLS real fica para CI/PG descartável (Nilo).
 */

type Row = Record<string, unknown>;

const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && 'lt' in (value as Row)) {
      return new Date(row[key] as string) < new Date((value as Row).lt as string);
    }
    return row[key] === value;
  });

const makeDelegate = (rows: Row[], seq: { n: number }) => ({
  findMany: async ({ where = {}, take }: { where?: Row; take?: number } = {}) => {
    const found = rows.filter((r) => matches(r, where));
    return take ? found.slice(0, take) : found;
  },
  findFirst: async ({ where = {} }: { where?: Row } = {}) =>
    rows.find((r) => matches(r, where)) ?? null,
  create: async ({ data }: { data: Row }) => {
    const row = { id: `id-${++seq.n}`, createdAt: new Date(), updatedAt: new Date(), ...data };
    rows.push(row);
    return row;
  },
  update: async ({ where, data }: { where: Row; data: Row }) => {
    const row = rows.find((r) => matches(r, where));
    if (!row) throw new Error('not found');
    Object.assign(row, data);
    return row;
  },
  updateMany: async ({ where, data }: { where: Row; data: Row }) => {
    let count = 0;
    for (const row of rows) {
      if (matches(row, where)) {
        Object.assign(row, data);
        count++;
      }
    }
    return { count };
  },
});

const makeDb = () => {
  const seq = { n: 0 };
  const tables: Record<string, Row[]> = {
    contact: [
      {
        id: 'c1',
        organizationId: 'org-1',
        companyId: 'co-1',
        name: 'Ana Lima',
        email: 'ana@exemplo.com',
        emailIndex: 'h-email',
        phone: null,
        whatsapp: null,
        phoneE164Index: null,
        whatsappE164Index: null,
        bitrixContactId: null,
        aiProcessingConsent: true,
        deletedAt: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
      {
        id: 'c2',
        organizationId: 'org-1',
        companyId: 'co-1',
        name: 'Ana Lima',
        email: 'ana@exemplo.com',
        emailIndex: 'h-email',
        phone: '(16) 99999-0000',
        whatsapp: null,
        phoneE164Index: 'h-e164',
        whatsappE164Index: null,
        bitrixContactId: 'bitrix-123',
        aiProcessingConsent: false,
        deletedAt: null,
        createdAt: new Date('2026-01-03'),
        updatedAt: new Date('2026-01-04'),
      },
      {
        id: 'c9',
        organizationId: 'org-2',
        companyId: 'co-9',
        name: 'Ana Lima',
        email: 'ana@exemplo.com',
        emailIndex: 'h-email',
        phone: null,
        whatsapp: null,
        phoneE164Index: null,
        whatsappE164Index: null,
        bitrixContactId: null,
        aiProcessingConsent: null,
        deletedAt: null,
        createdAt: new Date('2026-01-01'),
        updatedAt: new Date('2026-01-02'),
      },
    ],
    lead: [{ id: 'l1', organizationId: 'org-1', contactId: 'c2' }],
    note: [{ id: 'n1', contactId: 'c2' }],
    attachment: [],
    crmCommercialDocument: [],
    whatsAppMessage: [{ id: 'w1', organizationId: 'org-1', contactId: 'c2' }],
    copilotoConversation: [],
    decisionMaker: [],
    activity: [],
    timelineEvent: [],
    dedupMergeJournal: [],
    dedupMovedRelation: [],
    dedupExternalAlias: [],
    dedupIgnore: [],
  };
  const db: Record<string, unknown> = {};
  for (const [name, rows] of Object.entries(tables)) db[name] = makeDelegate(rows, seq);
  return { db, tables };
};

const baseInput = (db: unknown) => ({
  organizationId: 'org-1',
  survivorId: 'c1',
  duplicateId: 'c2',
  actorId: 'user-1',
  idempotencyKey: 'plan-1:c1:c2',
  expectedUpdatedAt: {
    survivor: new Date('2026-01-02').toISOString(),
    duplicate: new Date('2026-01-04').toISOString(),
  },
  reasons: ['EMAIL' as const],
  db,
});

describe('CONTACT_RELATIONS cobre todas as FKs p/ Contact do schema', () => {
  it('relação nova sem entrada no executor falha aqui (Pietro)', () => {
    const schema = readFileSync('prisma/schema.prisma', 'utf8');
    const modelsWithContactFk = [...schema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)]
      .filter(
        ([, , body]) => /contactId\s+String\??/.test(body) && /Contact\??\s+@relation/.test(body),
      )
      .map(([, name]) => name.charAt(0).toLowerCase() + name.slice(1))
      .sort();
    const covered = CONTACT_RELATIONS.map((r) => r.delegate).sort();
    expect(covered).toEqual(modelsWithContactFk);
  });
});

describe('previewContactDuplicates', () => {
  it('agrupa por e-mail no tenant, sem misturar org-2, com planHash e expiração', async () => {
    const { db } = makeDb();
    const { groups, truncated } = await previewContactDuplicates('org-1', { db });
    expect(truncated).toBe(false);
    expect(groups).toHaveLength(1);
    expect(groups[0].memberIds).toEqual(['c1', 'c2']);
    expect(groups[0].tier).toBe('A');
    expect(groups[0].preselected).toBe(true);
    expect(groups[0].planHash).toHaveLength(64);
    expect(new Date(groups[0].expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('grupo ignorado some da prévia', async () => {
    const { db } = makeDb();
    const before = await previewContactDuplicates('org-1', { db });
    await ignoreContactGroup({
      organizationId: 'org-1',
      memberIds: before.groups[0].memberIds,
      strongKeys: before.groups[0].strongKeys,
      db,
    });
    const after = await previewContactDuplicates('org-1', { db });
    expect(after.groups).toHaveLength(0);
  });
});

describe('executeContactMerge + revertContactMerge', () => {
  it('move vínculos, resgata campos, consentimento restritivo vence, alias e soft-delete', async () => {
    const { db, tables } = makeDb();
    const journal = await executeContactMerge(baseInput(db));
    expect(journal.status).toBe('EXECUTED');
    expect(journal.revertExpiresAt).toBeTruthy();
    expect(tables.lead[0].contactId).toBe('c1');
    expect(tables.note[0].contactId).toBe('c1');
    expect(tables.whatsAppMessage[0].contactId).toBe('c1');
    const survivor = tables.contact.find((c) => c.id === 'c1')!;
    expect(survivor.phone).toBe('(16) 99999-0000');
    expect(survivor.bitrixContactId).toBe('bitrix-123');
    expect(survivor.aiProcessingConsent).toBe(false);
    const duplicate = tables.contact.find((c) => c.id === 'c2')!;
    expect(duplicate.deletedAt).toBeTruthy();
    expect(duplicate.deleteReason).toBe(`dedup:${journal.id}`);
    expect(tables.dedupExternalAlias).toHaveLength(1);
    expect(tables.dedupExternalAlias[0].active).toBe(true);
    // snapshot cifrado, sem PII em claro
    expect(String(journal.duplicateBeforeEnc)).not.toContain('ana@exemplo.com');
    expect(tables.dedupMovedRelation).toHaveLength(3);

    // idempotência: mesma chave devolve o mesmo journal, sem duplicar
    const again = await executeContactMerge(baseInput(db));
    expect(again.id).toBe(journal.id);
    expect(tables.dedupMergeJournal).toHaveLength(1);

    // relação nova no sobrevivente não volta na reversão
    tables.lead.push({ id: 'l2', organizationId: 'org-1', contactId: 'c1' });
    const revert = await revertContactMerge({ organizationId: 'org-1', journalId: journal.id, db });
    expect(revert.status).toBe('REVERTED');
    expect(tables.lead.find((l) => l.id === 'l1')!.contactId).toBe('c2');
    expect(tables.lead.find((l) => l.id === 'l2')!.contactId).toBe('c1');
    expect(duplicate.deletedAt).toBeNull();
    expect(survivor.phone).toBeNull();
    expect(tables.dedupExternalAlias[0].active).toBe(false);
  });

  it('R2 ida-e-volta: todos os vínculos de contato voltam; deal/atividade/timeline/dono acompanham o lead intactos', async () => {
    const { db, tables } = makeDb();
    // Deal neste schema é o Lead (bitrixDealId); atividade e timeline são
    // FK do Lead, não do Contact — acompanham o lead sem serem movidas.
    // Dono é Lead.owner (string), também não é vínculo de contato.
    Object.assign(tables.lead[0], { owner: 'vendedor-a', bitrixDealId: 'deal-1' });
    tables.activity.push({ id: 'a1', organizationId: 'org-1', leadId: 'l1', owner: 'vendedor-a' });
    tables.timelineEvent.push({ id: 't1', leadId: 'l1', type: 'activity' });
    tables.attachment.push({ id: 'at1', organizationId: 'org-1', contactId: 'c2' });
    tables.crmCommercialDocument.push({ id: 'doc1', organizationId: 'org-1', contactId: 'c2' });
    tables.copilotoConversation.push({ id: 'cv1', organizationId: 'org-1', contactId: 'c2' });
    tables.decisionMaker.push({ id: 'dm1', organizationId: 'org-1', contactId: 'c2' });

    const journal = await executeContactMerge(baseInput(db));
    // Journal cobre exatamente os 7 tipos de CONTACT_RELATIONS, 1 linha cada.
    expect(tables.dedupMovedRelation).toHaveLength(CONTACT_RELATIONS.length);
    expect(tables.dedupMovedRelation.map((r) => r.relationType).sort()).toEqual(
      CONTACT_RELATIONS.map((r) => r.type).sort(),
    );
    for (const relation of CONTACT_RELATIONS) {
      expect(tables[relation.delegate][0].contactId).toBe('c1');
    }
    // Deal/atividade/timeline/dono não foram tocados pelo merge.
    expect(tables.lead[0]).toMatchObject({ owner: 'vendedor-a', bitrixDealId: 'deal-1' });
    expect(tables.activity[0]).toMatchObject({ leadId: 'l1', owner: 'vendedor-a' });
    expect(tables.timelineEvent[0].leadId).toBe('l1');

    // Vínculos novos criados no sobrevivente depois do merge não voltam.
    tables.lead.push({ id: 'l2', organizationId: 'org-1', contactId: 'c1', owner: 'vendedor-b' });
    tables.note.push({ id: 'n2', contactId: 'c1' });
    tables.activity.push({ id: 'a2', organizationId: 'org-1', leadId: 'l2', owner: 'vendedor-b' });

    const revert = await revertContactMerge({ organizationId: 'org-1', journalId: journal.id, db });
    expect(revert.status).toBe('REVERTED');
    for (const relation of CONTACT_RELATIONS) {
      expect(tables[relation.delegate][0].contactId).toBe('c2');
    }
    expect(tables.dedupMovedRelation.every((r) => r.revertedAt)).toBe(true);
    // Estado final = anterior ao merge, sem perda nem troca de dono.
    expect(tables.lead[0]).toMatchObject({
      contactId: 'c2',
      owner: 'vendedor-a',
      bitrixDealId: 'deal-1',
    });
    expect(tables.activity[0]).toMatchObject({ leadId: 'l1', owner: 'vendedor-a' });
    expect(tables.timelineEvent[0].leadId).toBe('l1');
    expect(tables.lead.find((l) => l.id === 'l2')!.contactId).toBe('c1');
    expect(tables.note.find((n) => n.id === 'n2')!.contactId).toBe('c1');
    expect(tables.activity.find((a) => a.id === 'a2')!.leadId).toBe('l2');
    const duplicate = tables.contact.find((c) => c.id === 'c2')!;
    expect(duplicate.deletedAt).toBeNull();
    expect(duplicate.phone).toBe('(16) 99999-0000');
    expect(tables.contact.find((c) => c.id === 'c1')!.phone).toBeNull();
    expect(tables.dedupExternalAlias[0].active).toBe(false);
  });

  it('TOCTOU: updatedAt divergente recusa sem criar journal', async () => {
    const { db, tables } = makeDb();
    await expect(
      executeContactMerge({
        ...baseInput(db),
        expectedUpdatedAt: {
          survivor: '2026-01-01T00:00:00.000Z',
          duplicate: '2026-01-04T00:00:00.000Z',
        },
      }),
    ).rejects.toMatchObject({ code: 'PLAN_STALE' });
    expect(tables.dedupMergeJournal).toHaveLength(0);
  });

  it('cross-tenant: contato de outra org é NOT_FOUND; journal de outra org idem', async () => {
    const { db } = makeDb();
    await expect(
      executeContactMerge({ ...baseInput(db), duplicateId: 'c9' }),
    ).rejects.toBeInstanceOf(DedupExecutorError);
    const journal = await executeContactMerge(baseInput(db));
    await expect(
      revertContactMerge({ organizationId: 'org-2', journalId: journal.id, db }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('DecisionMaker em empresa distinta bloqueia', async () => {
    const { db, tables } = makeDb();
    tables.contact.find((c) => c.id === 'c2')!.companyId = 'co-2';
    tables.decisionMaker.push({ id: 'dm1', organizationId: 'org-1', contactId: 'c2' });
    await expect(executeContactMerge(baseInput(db))).rejects.toMatchObject({
      code: 'CROSS_COMPANY_DECISION_MAKER',
    });
  });

  it('campo editado pós-merge gera REVERT_CONFLICT sem sobrescrever', async () => {
    const { db, tables } = makeDb();
    const journal = await executeContactMerge(baseInput(db));
    tables.contact.find((c) => c.id === 'c1')!.phone = '(16) 91111-2222';
    const revert = await revertContactMerge({ organizationId: 'org-1', journalId: journal.id, db });
    expect(revert.status).toBe('REVERT_CONFLICT');
    expect(tables.contact.find((c) => c.id === 'c1')!.phone).toBe('(16) 91111-2222');
  });

  it('expiração expurga snapshot e mantém metadado', async () => {
    const { db, tables } = makeDb();
    const journal = await executeContactMerge(baseInput(db));
    const later = new Date(Date.now() + 31 * 86_400_000);
    const { expired } = await expireDedupJournals({ organizationId: 'org-1', db, now: later });
    expect(expired).toBe(1);
    const row = tables.dedupMergeJournal.find((j) => j.id === journal.id)!;
    expect(row.status).toBe('EXPIRED');
    expect(row.duplicateBeforeEnc).toBeNull();
    expect(row.snapshotPurgedAt).toBeTruthy();
  });
});
