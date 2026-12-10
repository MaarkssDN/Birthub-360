import { config } from 'dotenv';
import path from 'path';
import { Client } from 'pg';

// Load test environment variables before Prisma initializes
config({ path: path.resolve(process.cwd(), '.env.test') });

// O default da factory em NODE_ENV=test usa repositório in-memory. A captura pública
// de lead precisa gravar ConsentAuditRecord de verdade para o teste de integração
// asserir a âncora LGPD no banco. Definido aqui (setupFile) para valer antes do
// singleton ser criado no primeiro import.
if (!process.env.CONSENT_CHAIN_USE_PRISMA) {
  process.env.CONSENT_CHAIN_USE_PRISMA = '1';
}

// Seatbelt: se .env.test não existir (ou estiver desatualizado) — por exemplo, alguém rodando
// `vitest run -c vitest.integration.config.ts` direto, sem passar pelo `pretest:integration` que
// prepara o arquivo — DATABASE_URL cai de volta pro que já estiver no processo, que numa máquina
// de dev normalmente aponta pro banco de desenvolvimento de verdade ("prospectordb"). O afterAll()
// abaixo faz `prisma.organization.deleteMany()` SEM where; rodar isso contra o banco de dev real
// apaga todas as organizações e, por causa do ON DELETE CASCADE em BitrixConnection/BitrixSyncRule
// (diferente do ON DELETE SET NULL em Company/Contact/Lead), destrói silenciosamente toda conexão
// Bitrix24 salva. Recusar rodar fora de um banco cujo nome sinalize claramente "teste" é mais
// seguro do que confiar que .env.test sempre vai existir e estar correto.
const databaseUrl = process.env.DATABASE_URL ?? '';
if (!/\/[\w-]*test[\w-]*(\?|$)/i.test(databaseUrl)) {
  throw new Error(
    `Testes de integração recusaram rodar: DATABASE_URL não aponta para um banco de teste isolado ` +
      `(esperado um nome de banco contendo "test", ex: "prospectordb_test"; recebido "${databaseUrl || '(vazio)'}"). ` +
      `Rode via "npm run test:integration" (que prepara .env.test automaticamente) em vez de invocar o vitest direto.`,
  );
}

import { vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';

// Mock meilisearch completely so Prisma triggers won't fail
vi.mock('../../src/lib/search/index.js', () => ({
  meili: {
    index: () => ({
      addDocuments: vi.fn().mockResolvedValue({}),
      updateDocuments: vi.fn().mockResolvedValue({}),
      deleteDocuments: vi.fn().mockResolvedValue({}),
    }),
  },
}));

import { prisma } from '../../src/lib/prisma';
import { requestContext } from '../../src/lib/async-context';

// REMED-06 v5: prospector_app não tem DELETE em Organization. Os testes limpam org por
// id fixo antes de recriar; sem o DELETE a suíte quebra no primeiro deleteMany. O fallback
// usa o owner do cluster de teste (o mesmo papel do bootstrap), só quando o app recebe 42501.
// Testes que provam o REVOKE usam SQL cru, não este método.
const originalOrgDeleteMany = prisma.organization.deleteMany.bind(prisma.organization);
const originalOrgDelete = prisma.organization.delete.bind(prisma.organization);

function testOwnerDatabaseUrl(appUrl: string): string | null {
  if (process.env.MIGRATOR_DATABASE_URL) return process.env.MIGRATOR_DATABASE_URL;
  if (process.env.DIRECT_URL) return process.env.DIRECT_URL;
  const replacements: Array<[string, string]> = [
    ['prospector_app:ci_app_test_pass', 'prospector_migrator:ci_migrator_test_pass'],
    ['prospector_app:ci_app_test_pass', 'prospector:prospector_test_pass'],
    ['prospector_app:prospector_app_pass', 'prospector_migrator:prospector_migrator_pass'],
    ['prospector_app:prospector_app_pass', 'prospector:prospector_test_pass'],
  ];
  for (const [from, to] of replacements) {
    if (appUrl.includes(from)) return appUrl.replace(from, to);
  }
  return null;
}

function isOrgDeleteDenied(error: unknown): boolean {
  return /permission denied for table "?Organization"?|42501/.test(String((error as Error)?.message ?? error));
}

// Onda 6 / MEL-44: trava explícita da limpeza global. Os caminhos que apagam linhas de TODAS
// as orgs (deleteMany sem where e cleanDatabase) rodam na conexão owner (BYPASSRLS), cuja URL
// pode vir de MIGRATOR_DATABASE_URL/DIRECT_URL e não da DATABASE_URL checada no topo do arquivo.
// Antes de qualquer DELETE global, o nome do banco da URL efetivamente usada tem que terminar
// em "_test" (ex.: prospectordb_test); senão aborta sem tocar em nada.
function databaseNameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}

function assertGlobalCleanupTarget(url: string, operation: string): void {
  const dbName = databaseNameOf(url);
  if (!/_test$/i.test(dbName)) {
    throw new Error(
      `${operation} abortada: o banco alvo da conexão owner não termina em "_test" ` +
        `(recebido "${dbName || '(vazio)'}"). A limpeza global só roda em banco de teste descartável.`,
    );
  }
}

async function deleteOrganizationsAsOwner(args?: {
  where?: { id?: string | { in?: string[] } };
}): Promise<{ count: number }> {
  const url = testOwnerDatabaseUrl(databaseUrl);
  if (!url) {
    throw new Error('prospector_app sem DELETE em Organization e sem URL de owner para limpar o banco de teste');
  }
  const where = args?.where;
  let targetIds: string[] = [];
  if (typeof where?.id === 'string') {
    targetIds = [where.id];
  } else if (where?.id && Array.isArray(where.id.in)) {
    targetIds = where.id.in;
  } else if (where && Object.keys(where).length > 0) {
    throw new Error('organization.deleteMany: filtro não suportado no fallback de owner');
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    // Permite bypass de RLS na conexão do owner para operações administrativas de teste
    await client.query(`SELECT set_config('app.bypass_rls', 'on', false)`).catch(() => {});

    // Se nenhum filtro foi fornecido, é o caminho global — o caso quente é o
    // `prisma.organization.deleteMany()` sem where do afterAll abaixo. Onda 6 / MEL-44: a
    // versão anterior descobria todos os ids e rodava ~30 DELETEs POR org (milhares de queries
    // no banco de teste compartilhado, que acumulava ~100 orgs de worktrees paralelos) — estourava
    // o hookTimeout de 30s. Como o papel owner tem BYPASSRLS, o mesmo conjunto de deletes sai
    // em ~30 queries globais com a mesma semântica, sempre preservando a organização de baseline
    // de compliance (BT360-DT-0071).
    //
    // Exceção: ConsentAuditRecord/ConsentAuditChainHead têm trigger append-only que exige
    // `app.lgpd_chain_retention_org` = organizationId DA LINHA (migration
    // 20261021000000_lgpd_chain_restrict_org_no_app_delete) — GUC único não cobre orgs
    // diferentes numa passada global. Por isso essas duas tabelas continuam por org, mas só
    // para orgs que realmente têm registro de consentimento.
    const isGlobalCleanup = targetIds.length === 0;
    if (isGlobalCleanup) {
      assertGlobalCleanupTarget(url, 'Limpeza global de Organization');
      const consentOrgs = await client.query<{ organizationId: string }>(
        `SELECT DISTINCT "organizationId" FROM "ConsentAuditRecord" WHERE "organizationId" != 'compliance-baseline-org'
         UNION
         SELECT DISTINCT "organizationId" FROM "ConsentAuditChainHead" WHERE "organizationId" != 'compliance-baseline-org'`,
      );
      for (const { organizationId: orgId } of consentOrgs.rows) {
        await client.query(`SELECT set_config('app.lgpd_chain_retention_org', $1, false)`, [orgId]);
        await client.query(`DELETE FROM "ConsentAuditRecord" WHERE "organizationId" = $1`, [orgId]);
        await client.query(`DELETE FROM "ConsentAuditChainHead" WHERE "organizationId" = $1`, [orgId]);
      }
    } else {
      // Mesmo com filtro explícito, nunca deleta compliance-baseline-org no harness padrão
      targetIds = targetIds.filter((id) => id !== 'compliance-baseline-org');
    }

    // Para cada organização, limpa as tabelas com FK RESTRICT ou triggers de retenção.
    // As tabelas abaixo têm FK organizationId → Organization ON DELETE RESTRICT (TAREFA-SANEAMENTO-014)
    // ou relações filhas (ex.: AccountSignal, DecisionMaker, IntelligenceEvidence) que referenciam
    // snapshots com ON DELETE RESTRICT: sem deletar os filhos em ordem reversa, o DELETE falha com FK violation.
    const RESTRICT_FK_TABLES = [
      'AccountSignal',
      'DecisionMaker',
      'IntelligenceEvidence',
      // AccountRecommendation referencia AccountScore (ON DELETE RESTRICT) — precisa sair antes.
      'AccountRecommendation',
      'AccountScore',
      'EconomicRelationship',
      'AccountIntelligenceSnapshot',
      'CadenceRun',
      'AIGuardrailEvent',
      'AgentExecution',
      'AgentMemoryRecord',
      'RoleMemoryRecord',
      'OrganizationMemoryRecord',
      'LeadStageHistory',
      'DealClosureEvent',
      'ForecastSnapshot',
      'CopilotoDealHealthSnapshot',
      'CopilotoConsentRecord',
      'OrganizationAiConsent',
      'OptOutRecord',
      'CallLog',
      'VoiceCallLog',
      'ThreeCXCallEvent',
      'BitrixSyncLog',
      'ExternalCrmSyncLog',
      'DomainEventOutbox',
      'DomainEventConsumption',
      'ProspectingSearchExecution',
      'FlywheelApproachRecord',
    ];
    if (!isGlobalCleanup) {
      // Caminho filtrado (delete de org(s) específica(s)): mantém o loop por org — volume baixo.
      for (const orgId of targetIds) {
        // Seta a flag LGPD oficial (ADR-006 / migration 20261021000000) para permitir DELETE na cadeia desta org
        await client.query(`SELECT set_config('app.lgpd_chain_retention_org', $1, false)`, [orgId]);
        await client.query(`DELETE FROM "ConsentAuditRecord" WHERE "organizationId" = $1`, [orgId]);
        await client.query(`DELETE FROM "ConsentAuditChainHead" WHERE "organizationId" = $1`, [orgId]);
        for (const table of RESTRICT_FK_TABLES) {
          await client.query(`DELETE FROM "${table}" WHERE "organizationId" = $1`, [orgId]);
        }
        // Activity.organizationId e Activity/TimelineEvent.leadId são ON DELETE RESTRICT
        // (schema.prisma): a cascata Organization→Lead não consegue removê-los e o DELETE
        // final falha com FK violation (23503). TimelineEvent não tem organizationId —
        // resolve via leadId dos Leads do tenant.
        await client.query(
          `DELETE FROM "TimelineEvent" WHERE "leadId" IN (SELECT id FROM "Lead" WHERE "organizationId" = $1)`,
          [orgId],
        );
        await client.query(`DELETE FROM "Activity" WHERE "organizationId" = $1`, [orgId]);
        await client.query(`DELETE FROM "user" WHERE "organizationId" = $1`, [orgId]);
      }

      const deleted = await client.query('DELETE FROM "Organization" WHERE id = ANY($1::text[])', [targetIds]);
      return { count: deleted.rowCount ?? 0 };
    }

    // Caminho global (deleteMany sem where): uma query por tabela, sem loop por org, sempre
    // fora da organização de baseline de compliance.
    const KEEP = 'compliance-baseline-org';
    for (const table of RESTRICT_FK_TABLES) {
      await client.query(`DELETE FROM "${table}" WHERE "organizationId" != $1`, [KEEP]);
    }
    await client.query(
      `DELETE FROM "TimelineEvent" WHERE "leadId" IN (SELECT id FROM "Lead" WHERE "organizationId" != $1)`,
      [KEEP],
    );
    await client.query(`DELETE FROM "Activity" WHERE "organizationId" != $1`, [KEEP]);
    await client.query(`DELETE FROM "user" WHERE "organizationId" != $1`, [KEEP]);
    const deleted = await client.query('DELETE FROM "Organization" WHERE id != $1', [KEEP]);
    return { count: deleted.rowCount ?? 0 };
  } finally {
    await client.end();
  }
}

prisma.organization.deleteMany = (async (args?: { where?: { id?: string | { in?: string[] } } }) => {
  try {
    return await originalOrgDeleteMany(args as never);
  } catch (error) {
    if (!isOrgDeleteDenied(error)) throw error;
    return deleteOrganizationsAsOwner(args);
  }
}) as typeof prisma.organization.deleteMany;

prisma.organization.delete = (async (args: { where: { id?: string; [key: string]: unknown } }) => {
  try {
    return await originalOrgDelete(args as never);
  } catch (error) {
    if (!isOrgDeleteDenied(error)) throw error;
    if (typeof args?.where?.id === 'string') {
      await deleteOrganizationsAsOwner({ where: { id: args.where.id } });
      return { id: args.where.id } as never;
    }
    throw error;
  }
}) as typeof prisma.organization.delete;

// Roda fora de qualquer request HTTP, então não há tenantId nem sessão do Better Auth por trás
// dessas queries — sem bypassRls elas seriam bloqueadas pelas mesmas policies de FORCE ROW LEVEL
// SECURITY que protegem Organization/User em produção (ver src/lib/async-context.ts).
const withRlsBypass = <T>(fn: () => Promise<T>): Promise<T> =>
  requestContext.run({ bypassRls: true }, fn);

// Onda 6 / MEL-44 (agente 14): a versão anterior iterava TODAS as organizações do banco e rodava
// 7 `deleteMany` por org via Prisma+RLS — ~700 queries sequenciais (cada uma ainda abrindo
// transação com set_config de tenant). Como worktrees da mesma onda compartilham o mesmo
// `prospectordb_test`, o número de orgs acumuladas cresce sem teto e o beforeAll/afterEach/
// afterAll estourava o hookTimeout de 30s — todos os testes do arquivo apareciam como "skipped"
// (reproduzido em capability-engine/import-agent-catalog/backfill-*: 51 testes skipped, hooks
// timeout 30s, banco com 98 orgs).
//
// A limpeza global abaixo é semanticamente idêntica — o loop antigo já apagava todas as linhas
// de todas as orgs — mas roda na conexão owner (`testOwnerDatabaseUrl`, papel
// `prospector_migrator`, que tem BYPASSRLS — ver scripts/db/create-app-role.sql), então um DELETE
// por tabela resolve tudo em ~7 queries, independente do número de orgs. O `set_config` de
// bypass fica como cinto-e-suspensório para ambientes cujo papel owner não tenha BYPASSRLS mas
// cujas policies ainda honrem `app.bypass_rls` (as que fecharam bypass no ITEM-02 são cobertas
// pelo atributo BYPASSRLS do papel, não pelo GUC).
//
// Ordem preserva a do loop antigo (filhos antes dos pais). As tabelas fora desta lista não são
// tocadas — mesmo comportamento anterior.
const CLEANUP_TABLES = [
  'TimelineEvent',
  'Activity',
  'Note',
  'PublicLeadConsent',
  'Lead',
  'Contact',
  'Company',
] as const;

let cleanupClientPromise: Promise<Client> | null = null;
const getCleanupClient = (): Promise<Client> => {
  cleanupClientPromise ??= (async () => {
    const url = testOwnerDatabaseUrl(databaseUrl);
    if (!url) {
      throw new Error(
        'Limpeza de integração exige URL de owner (MIGRATOR_DATABASE_URL/DIRECT_URL) ' +
          'com papel BYPASSRLS — sem ela o DELETE global violaria a RLS de tenant.',
      );
    }
    assertGlobalCleanupTarget(url, 'Limpeza global de integração');
    const client = new Client({ connectionString: url });
    await client.connect();
    await client.query(`SELECT set_config('app.bypass_rls', 'on', false)`);
    return client;
  })();
  return cleanupClientPromise;
};

const cleanDatabase = async () => {
  const client = await getCleanupClient();
  for (const table of CLEANUP_TABLES) {
    await client.query(`DELETE FROM "${table}"`);
  }
};

const seedDatabase = async () =>
  withRlsBypass(async () => {
    // Add default test organization to resolve foreign key constraints
    const exists = await prisma.organization.findUnique({ where: { id: 'test-org-id' } });
    if (!exists) {
      await prisma.organization.create({
        data: { id: 'test-org-id', name: 'Test Org' },
      });
    }
  });

beforeAll(async () => {
  await seedDatabase();
  await cleanDatabase();
});

// A maioria dos testes de integração chama use-cases/repositórios direto (sem passar pelo
// Express), então não há authenticateToken pra popular o requestContext com o tenant, como
// acontece numa requisição real. enterWith (ao contrário de run) não precisa de um callback
// envolvendo o teste inteiro — aplica o tenant padrão pro resto da execução do teste atual, o
// suficiente pra RLS deixar passar as queries tenant-scoped que esses testes exercitam. Testes que
// precisam de outro tenant ou de bypass (ex.: tests/integration/tenant-isolation-db001.test.ts)
// sobrescrevem isso explicitamente com requestContext.run(...).
beforeEach(() => {
  requestContext.enterWith({ tenantId: 'test-org-id' });
});

afterEach(async () => {
  await cleanDatabase();
});

afterAll(async () => {
  await cleanDatabase();
  await withRlsBypass(async () => {
    try {
      await prisma.user.deleteMany();
    } catch (error) {
      void error;
    }
    // REMED-06 v5 (#35): prospector_app não tem mais DELETE em Organization (offboarding só como
    // migrator — ADR-006). As orgs de teste ficam no banco descartável de teste; o cleanDatabase()
    // acima já limpou os dados de negócio por tenant. Qualquer outro erro continua quebrando.
    try {
      await prisma.organization.deleteMany();
    } catch (error) {
      if (!/permission denied for table Organization|42501/.test(String((error as Error)?.message ?? error))) throw error;
    }
  });
  // Fecha a conexão owner da limpeza global (getCleanupClient) — sem isto o Client do pg fica
  // aberto e o worker do Vitest não termina limpo no fim da suíte.
  if (cleanupClientPromise) {
    const client = await cleanupClientPromise;
    await client.end();
  }
  await prisma.$disconnect();
});
