import { Client } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import {
  LeadDeduplicationService,
  sortLeadsBySurvivorCriteria,
} from '../../src/features/crm/application/LeadDeduplicationService';
import { requestContext } from '../../src/lib/async-context';
import { prisma } from '../../src/lib/prisma';

/**
 * R1 do G4 (Silas) — Cora dedup em lote (cf897175 → 20ffcf49 → 6ba5591b).
 *
 * Prova, contra Postgres REAL (não mock), que a descoberta em lote/chunked de
 * LeadDeduplicationService devolve o mesmo resultado da versão anterior, não-lote
 * (1 findMany POR grupo, código de a3ae7131 reproduzido literalmente em
 * legacyPreview abaixo), em volume sintético que cruza a fronteira de chunk
 * (DEDUP_DISCOVERY_CHUNK_GROUPS = 500 → 1.100 grupos = 3 chunks: 500/500/100).
 *
 * Dados 100% sintéticos, org isolada por RUN_ID, sem rede externa.
 *
 * Empate em amount (ressalva explícita do parecer): nem a versão anterior nem a em
 * lote têm critério de desempate (ORDER BY "amount" DESC só). Em empate no topo, o
 * Postgres pode devolver qualquer um dos leads empatados primeiro — nas DUAS versões.
 * O contrato da versão anterior é "sobrevivente = um lead de maior amount"; é isso
 * que se prova no empate (sobrevivente do lote ∈ empatados no topo), e igualdade
 * exata do sobrevivente quando o topo é único. Também se exercita amount NULL: o
 * Postgres ordena NULL primeiro em DESC, então um lead sem amount vira sobrevivente
 * nas duas versões (comportamento herdado, idêntico — não alterado aqui).
 */

const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const DUP_GROUPS = 1100; // > 2 × chunk de 500: cruza duas fronteiras de chunk
const SINGLETON_CONTACTS = 40; // contatos com 1 lead só: não podem virar grupo
const CONTACTLESS_LEADS = 20; // leads sem contactId: fora do groupBy

const withRlsBypass = <T>(fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ bypassRls: true }, fn);
const asOrg = <T>(organizationId: string, fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ tenantId: organizationId }, fn);

const pad = (n: number) => String(n).padStart(5, '0');

type SeedLead = { id: string; contactId: string | null; amount: number | null };

/** Chave de ordenação equivalente a ORDER BY amount DESC do Postgres (NULLS FIRST). */
const pgDescKey = (amount: number | null) => (amount == null ? Number.NEGATIVE_INFINITY : amount);

/** Leads empatados no topo (os que o Postgres pode legitimamente devolver primeiro). */
function topSet(leads: Array<{ id: string; amount: number | null }>): Set<string> {
  const max = Math.max(...leads.map((l) => pgDescKey(l.amount)));
  return new Set(leads.filter((l) => pgDescKey(l.amount) === max).map((l) => l.id));
}

/**
 * Versão ANTERIOR (não-lote) do preview, reproduzida literalmente de
 * src/features/crm/application/LeadDeduplicationService.ts em a3ae7131:
 * groupBy + 1 findMany por grupo, orderBy amount desc.
 */
async function legacyPreview(organizationId: string) {
  return requestContext.run({ tenantId: organizationId }, async () => {
    const duplicates = await prisma.lead.groupBy({
      by: ['contactId'],
      where: { organizationId, contactId: { not: null } },
      having: { contactId: { _count: { gt: 1 } } },
    });
    const groups = [];
    for (const dup of duplicates) {
      if (!dup.contactId) continue;
      const rawLeads = await prisma.lead.findMany({
        where: { organizationId, contactId: dup.contactId },
        orderBy: { amount: 'desc' },
        select: {
          id: true,
          title: true,
          amount: true,
          currency: true,
          status: true,
          createdAt: true,
        },
      });
      if (rawLeads.length <= 1) continue;
      // FIX-DEDUP-46: critério determinístico (maior amount primeiro, NULL por último, createdAt asc, id asc).
      const leads = sortLeadsBySurvivorCriteria(rawLeads);
      const [survivor, ...duplicateLeads] = leads;
      groups.push({
        contactId: dup.contactId,
        survivorId: survivor.id,
        duplicateIds: duplicateLeads.map((l) => l.id),
        leads,
      });
    }
    return { groups };
  });
}

/**
 * Semeia a massa sintética numa org própria. Chamado DENTRO de cada teste: o afterEach global de
 * tests/helpers/integration-setup.ts (cleanDatabase) limpa os dados de negócio entre testes.
 */
async function seedSynthetic(tag: string) {
  const ORG = `test-lead-dedup-eq-${RUN_ID}-${tag}`;
  const seeded: SeedLead[] = [];
  let tieGroups = 0;
  let nullTopGroups = 0;
  // Gerador determinístico (seed fixa): mesma massa sintética em toda execução.
  let seed = 20261213;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  const contacts: Array<{ id: string; name: string; companyId: string; organizationId: string }> =
    [];
  const companyId = `company-${RUN_ID}-${tag}`;

  for (let g = 0; g < DUP_GROUPS; g++) {
    const contactId = `c-${RUN_ID}-${tag}-${pad(g)}`;
    contacts.push({
      id: contactId,
      name: `Contato Sintetico ${g}`,
      companyId,
      organizationId: ORG,
    });
    const size = 2 + Math.floor(rand() * 3); // 2..4 leads por grupo
    const amounts: Array<number | null> = Array.from({ length: size }, () =>
      Math.floor(rand() * 100000),
    );
    if (g % 7 === 0) {
      // Empate no topo: dois leads com o MESMO maior amount.
      const max = Math.max(...(amounts as number[]));
      amounts[0] = max;
      amounts[size - 1] = max;
      tieGroups++;
    } else if (g % 13 === 0) {
      // Grupo inteiro empatado.
      amounts.fill(5000);
      tieGroups++;
    } else if (g % 11 === 0) {
      // amount NULL (vai primeiro em DESC no Postgres).
      amounts[size - 1] = null;
      nullTopGroups++;
    }
    // Insere em ordem de id DECRESCENTE para que a ordem física não coincida com a de id.
    for (let i = size - 1; i >= 0; i--) {
      seeded.push({ id: `l-${RUN_ID}-${tag}-${pad(g)}-${i}`, contactId, amount: amounts[i] });
    }
  }
  for (let s = 0; s < SINGLETON_CONTACTS; s++) {
    const contactId = `cs-${RUN_ID}-${tag}-${pad(s)}`;
    contacts.push({ id: contactId, name: `Contato Unico ${s}`, companyId, organizationId: ORG });
    seeded.push({ id: `ls-${RUN_ID}-${tag}-${pad(s)}`, contactId, amount: 100 });
  }
  for (let n = 0; n < CONTACTLESS_LEADS; n++) {
    seeded.push({ id: `ln-${RUN_ID}-${tag}-${pad(n)}`, contactId: null, amount: 100 });
  }

  await withRlsBypass(() =>
    prisma.organization.create({
      data: { id: ORG, name: `Test Org (dedup equivalencia R1 ${tag})` },
    }),
  );
  // Linhas de tenant (Company/Contact/Lead/Note) sob o contexto da org: RLS de escrita exige
  // app.current_tenant_id (mesmo padrão de tests/integration/dealClosureGate.test.ts).
  await asOrg(ORG, async () => {
    await prisma.company.create({
      data: {
        id: companyId,
        legalName: 'Empresa Sintetica',
        tradeName: 'Empresa Sintetica',
        organizationId: ORG,
      },
    });
    await prisma.contact.createMany({ data: contacts });
    await prisma.lead.createMany({
      data: seeded.map((l) => ({
        id: l.id,
        organizationId: ORG,
        companyId,
        contactId: l.contactId,
        amount: l.amount,
        title: `Negocio ${l.id}`,
      })),
    });
    // 1 nota por lead: o merge tem que reatribuir as dos duplicados ao sobrevivente.
    await prisma.note.createMany({
      data: seeded.map((l) => ({
        id: `n-${l.id}`,
        leadId: l.id,
        content: 'nota sintetica',
        author: 'teste-r1',
      })),
    });
  });
  return { ORG, seeded, tieGroups, nullTopGroups };
}

const createdOrgs: string[] = [];
afterAll(async () => {
  await withRlsBypass(() => prisma.organization.deleteMany({ where: { id: { in: createdOrgs } } }));
});

describe('R1 — dedup em lote ≡ versão anterior não-lote (Postgres real, volume sintético)', () => {
  it('previewDuplicates (lote/chunked) devolve os mesmos grupos que a versão anterior', async () => {
    const { ORG, tieGroups, nullTopGroups } = await seedSynthetic('preview');
    createdOrgs.push(ORG);
    // A massa sintética exercita de fato empate e NULL no topo.
    expect(tieGroups).toBeGreaterThan(100);
    expect(nullTopGroups).toBeGreaterThan(30);
    const service = new LeadDeduplicationService();
    const batch = await service.previewDuplicates(ORG);
    const legacy = await legacyPreview(ORG);

    expect(batch.groups).toHaveLength(DUP_GROUPS);
    expect(legacy.groups).toHaveLength(DUP_GROUPS);
    expect(batch.groups.map((g) => g.contactId).sort()).toEqual(
      legacy.groups.map((g) => g.contactId).sort(),
    );

    const legacyByContact = new Map(legacy.groups.map((g) => [g.contactId, g]));
    let exactSurvivor = 0;
    let tieSurvivor = 0;
    for (const group of batch.groups) {
      const old = legacyByContact.get(group.contactId);
      expect(old).toBeDefined();
      if (!old) continue;
      const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
      // Mesmos leads, com os mesmos campos (id/title/amount/currency/status/createdAt).
      expect([...group.leads].sort(byId)).toEqual([...old.leads].sort(byId));
      // Mesma sequência de amount (ORDER BY amount DESC preservado; empates só permutam ids).
      expect(group.leads.map((l) => l.amount)).toEqual(old.leads.map((l) => l.amount));
      // Sobrevivente = primeiro; duplicados = todos os outros.
      expect(group.survivorId).toBe(group.leads[0].id);
      expect([...group.duplicateIds].sort()).toEqual(
        group.leads
          .map((l) => l.id)
          .filter((id) => id !== group.survivorId)
          .sort(),
      );

      const top = topSet(group.leads);
      if (top.size === 1) {
        expect(group.survivorId).toBe(old.survivorId);
        exactSurvivor++;
      } else {
        // Empate: contrato da versão anterior = algum lead de maior amount.
        expect(top.has(group.survivorId)).toBe(true);
        expect(top.has(old.survivorId)).toBe(true);
        tieSurvivor++;
      }
    }
    expect(exactSurvivor + tieSurvivor).toBe(DUP_GROUPS);
    expect(tieSurvivor).toBe(tieGroups);
    // Seed de ~3.400 linhas + 1.100 findMany do caminho legado: timeout explícito deste teste novo.
  }, 300000);

  it('deduplicateByEmail (lote/chunked) mescla exatamente o que a versão anterior mesclaria', async () => {
    const { ORG, seeded } = await seedSynthetic('merge');
    createdOrgs.push(ORG);
    const legacy = await legacyPreview(ORG);
    const expectedMerged = legacy.groups.reduce((acc, g) => acc + g.duplicateIds.length, 0);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail(ORG);
    expect(result).toEqual({ merged: expectedMerged });

    // Vivos (soft-delete filtra deletedAt) depois do merge.
    const alive = await asOrg(ORG, () =>
      prisma.lead.findMany({
        where: { organizationId: ORG },
        select: { id: true, contactId: true },
      }),
    );
    const aliveIds = new Set(alive.map((l) => l.id));
    // 1 sobrevivente por grupo + singletons + sem contato intocados.
    expect(alive).toHaveLength(DUP_GROUPS + SINGLETON_CONTACTS + CONTACTLESS_LEADS);
    for (const s of seeded.filter((l) => !l.id.startsWith(`l-${RUN_ID}`))) {
      expect(aliveIds.has(s.id)).toBe(true);
    }

    const notes = await asOrg(ORG, () =>
      prisma.note.findMany({
        where: { id: { in: seeded.map((l) => `n-${l.id}`) } },
        select: { id: true, leadId: true },
      }),
    );
    const noteLead = new Map(notes.map((n) => [n.id, n.leadId]));
    expect(notes).toHaveLength(seeded.length);

    for (const old of legacy.groups) {
      const groupIds = old.leads.map((l) => l.id);
      const survivors = groupIds.filter((id) => aliveIds.has(id));
      expect(survivors).toHaveLength(1);
      const [survivor] = survivors;
      const top = topSet(old.leads);
      if (top.size === 1) expect(survivor).toBe(old.survivorId);
      else expect(top.has(survivor)).toBe(true);
      // Notas de TODOS os leads do grupo apontam para o sobrevivente.
      for (const id of groupIds) expect(noteLead.get(`n-${id}`)).toBe(survivor);
    }

    // Soft-delete, não hard-delete: as linhas dos duplicados continuam no banco com deletedAt.
    const adminUrl = process.env.BOOTSTRAP_SUPERUSER_URL ?? process.env.DIRECT_URL;
    expect(
      adminUrl,
      'BOOTSTRAP_SUPERUSER_URL/DIRECT_URL necessário p/ conferir soft-delete',
    ).toBeTruthy();
    const client = new Client({ connectionString: adminUrl });
    await client.connect();
    try {
      const { rows } = await client.query<{ total: string; deleted: string }>(
        'SELECT count(*) AS total, count("deletedAt") AS deleted FROM "Lead" WHERE "organizationId" = $1',
        [ORG],
      );
      expect(Number(rows[0].total)).toBe(seeded.length);
      expect(Number(rows[0].deleted)).toBe(expectedMerged);
    } finally {
      await client.end();
    }
    // Merge sequencial (~23 chamadas com transação RLS própria por grupo × 1.100 grupos) é
    // trabalho real e longo; timeout explícito deste teste novo, não afrouxa nenhum existente.
  }, 900000);
});
