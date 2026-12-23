/**
 * ONDA-021 T05 — Auditoria READ-ONLY de contaminação histórica por discoverCnpjByName.
 *
 * Contexto: antes da correção (P0-02), `discoverCnpjByName` devolvia o primeiro CNPJ válido
 * de uma página de busca DuckDuckGo e `runEnrichment` gravava os dados cadastrais da empresa
 * ERRADA na `Company`, logando `EnrichmentLog{source:'BrasilAPI-CNPJ', dataOrigin:'confirmado'}`.
 *
 * Este script NÃO ESCREVE NADA. A varredura é POR TENANT: a única leitura cross-tenant é a
 * descoberta dos ids de Organization (model na allowlist de bypass, só o id, padrão aprovado
 * da regra Semgrep); Company/EnrichmentLog são lidos dentro de requestContext { tenantId }
 * e com filtro explícito de organizationId (via relação, no EnrichmentLog). Falha em um
 * tenant vira status 'partial-failure' e zero tenants descobertos vira
 * 'no-tenants-discovered', ambos com totais incompletos e exit 1 — nunca sucesso
 * com zero linhas.
 *
 * Uso: npx tsx scripts/audit-cnpj-discovery-contamination.ts
 * Saída: JSON em stdout.
 */
import 'dotenv/config';
import { requestContext } from '../src/lib/async-context.js';
import { prisma } from '../src/lib/prisma.js';
import {
  auditCnpjContaminationForAllTenants,
  auditCnpjContaminationForTenant,
} from './audit-cnpj-discovery-contamination.core.js';

async function main(): Promise<void> {
  const report = await auditCnpjContaminationForAllTenants({
    listTenantIds: async () => {
      const organizations = await requestContext.run({ bypassRls: true }, async () => {
        const rows = await prisma.organization.findMany({ select: { id: true } });
        return rows;
      });
      return organizations.map((organization) => organization.id);
    },
    auditTenant: (tenantId) =>
      requestContext.run({ tenantId }, async () =>
        auditCnpjContaminationForTenant(prisma, tenantId),
      ),
  });

  console.log(JSON.stringify(report, null, 2));
  // src/lib/prisma.ts abre conexões Redis de suporte (cache/rate-limit) que não são fechadas
  // por $disconnect — sem exit explícito o processo fica em loop de reconnect.
  process.exit(report.status === 'ok' ? 0 : 1);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
