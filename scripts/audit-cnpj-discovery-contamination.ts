/**
 * ONDA-021 T05 — Auditoria READ-ONLY de contaminação histórica por discoverCnpjByName.
 *
 * Contexto: antes da correção (P0-02), `discoverCnpjByName` devolvia o primeiro CNPJ válido
 * de uma página de busca DuckDuckGo e `runEnrichment` gravava os dados cadastrais da empresa
 * ERRADA na `Company`, logando `EnrichmentLog{source:'BrasilAPI-CNPJ', dataOrigin:'confirmado'}`.
 *
 * Este script NÃO ESCREVE NADA. Ele:
 *   1. conta os eventos de descoberta ('CNPJ-Discovery') por status/dataOrigin;
 *   2. conta os enriquecimentos 'BrasilAPI-CNPJ' confirmados;
 *   3. cruza os dois conjuntos → empresas cujo CNPJ veio de busca-por-nome E foi marcado
 *      'confirmado' (suspeitos de contaminação);
 *   4. para cada suspeito, recalcula a similaridade de nome entre a empresa e a razão social
 *      devolvida pela Receita (rawData do log) usando a MESMA função do código corrigido
 *      (scoreCompanyNameMatch) — amostra verificável para saneamento futuro.
 *
 * Uso: npx tsx scripts/audit-cnpj-discovery-contamination.ts
 * Saída: JSON em stdout.
 */
import 'dotenv/config';
import { prisma } from '../src/lib/prisma.js';
import { requestContext } from '../src/lib/async-context.js';
import { scoreCompanyNameMatch } from '../src/features/prospecting/services/enrichment/cnpjDiscovery.js';

const SAMPLE_SIZE = 25;

interface RawCnpjData {
  razao_social?: string;
  nome_fantasia?: string;
  [key: string]: unknown;
}

async function main(): Promise<void> {
  const report = await requestContext.run({ bypassRls: true }, async () => {
    // 1) Eventos de descoberta por nome ( marcador introduzido/emitido pelo fluxo de enrichment )
    const discoveryLogs = await prisma.enrichmentLog.findMany({
      where: { source: 'CNPJ-Discovery' },
      select: { companyId: true, field: true, status: true, dataOrigin: true, createdAt: true },
    });
    const discoveryByState = new Map<string, number>();
    for (const log of discoveryLogs) {
      // O estado da descoberta vai em rawData? Não — vai em `dataOrigin`/field; o estado
      // detalhado ('ambiguo','divergente'...) é gravado no rawData do log CNPJ-Discovery.
      const key = `${log.field}|${log.status}|${log.dataOrigin ?? 'null'}`;
      discoveryByState.set(key, (discoveryByState.get(key) ?? 0) + 1);
    }

    // 2) Todos os enriquecimentos BrasilAPI-CNPJ com sucesso
    const cnpjLogs = await prisma.enrichmentLog.findMany({
      where: { source: 'BrasilAPI-CNPJ', field: 'dados-cadastrais', status: 'success' },
      select: {
        companyId: true,
        dataOrigin: true,
        appliedToCompany: true,
        createdAt: true,
        rawData: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    const cnpjByOrigin = new Map<string, number>();
    for (const log of cnpjLogs) {
      const key = `${log.dataOrigin ?? 'null'}|applied=${log.appliedToCompany ?? 'null'}`;
      cnpjByOrigin.set(key, (cnpjByOrigin.get(key) ?? 0) + 1);
    }

    // 3) Cruzamento: empresa tem log de descoberta E log BrasilAPI-CNPJ 'confirmado'
    const discoveryCompanyIds = new Set(discoveryLogs.map((l) => l.companyId));
    const confirmedCnpjCompanyIds = new Set(
      cnpjLogs.filter((l) => l.dataOrigin === 'confirmado').map((l) => l.companyId),
    );
    const suspectCompanyIds = [...discoveryCompanyIds].filter((id) =>
      confirmedCnpjCompanyIds.has(id),
    );

    // 4) Amostra verificável: empresa × razão social da Receita × score de similaridade
    const companies = await prisma.company.findMany({
      where: { id: { in: suspectCompanyIds.slice(0, SAMPLE_SIZE) } },
      select: {
        id: true,
        organizationId: true,
        legalName: true,
        tradeName: true,
        cnpj: true,
      },
    });
    const latestCnpjLogByCompany = new Map<string, (typeof cnpjLogs)[number]>();
    for (const log of cnpjLogs) {
      if (!latestCnpjLogByCompany.has(log.companyId)) {
        latestCnpjLogByCompany.set(log.companyId, log);
      }
    }

    const sample = companies.map((company) => {
      const log = latestCnpjLogByCompany.get(company.id);
      const raw = (log?.rawData ?? null) as RawCnpjData | null;
      const receiptNames = [raw?.razao_social, raw?.nome_fantasia].filter(
        (n): n is string => typeof n === 'string' && n.length > 0,
      );
      const scores = receiptNames.flatMap((receiptName) => [
        scoreCompanyNameMatch(company.tradeName || '', receiptName),
        scoreCompanyNameMatch(company.legalName || '', receiptName),
      ]);
      const bestScore = scores.length > 0 ? Math.max(...scores) : null;
      return {
        companyId: company.id,
        organizationId: company.organizationId,
        companyTradeName: company.tradeName,
        companyLegalName: company.legalName,
        companyCnpj: company.cnpj,
        receiptRazaoSocial: raw?.razao_social ?? null,
        receiptNomeFantasia: raw?.nome_fantasia ?? null,
        identityScore: bestScore,
        // Mesmos limiares do código corrigido (cnpjDiscovery.ts): >=0.6 confirmado, <0.34 divergente.
        classification:
          bestScore == null
            ? 'sem-dados-receita'
            : bestScore >= 0.6
              ? 'identidade-provavel-ok'
              : bestScore < 0.34
                ? 'SUSPEITO-FORTE-divergente'
                : 'ambiguo-revisar',
      };
    });

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        enrichmentDiscoveryEvents: discoveryLogs.length,
        enrichmentCnpjSuccessEvents: cnpjLogs.length,
        cnpjEventsByOrigin: Object.fromEntries(cnpjByOrigin),
        discoveryEventsByKey: Object.fromEntries(discoveryByState),
        companiesWithDiscoveryAndConfirmedCnpj: suspectCompanyIds.length,
      },
      sampleSize: sample.length,
      sample,
      caveats: [
        'O marcador CNPJ-Discovery só existe em eventos de discovery logados pelo fluxo atual; contaminações anteriores à introdução do log podem não ter marcador — a contagem é um PISO, não o total.',
        'scoreCompanyNameMatch é heurística de similaridade de nomes; a amostra deve ser revisada por humano antes de qualquer saneamento.',
        'Nenhuma escrita foi executada — somente leituras.',
      ],
    };
  });

  console.log(JSON.stringify(report, null, 2));
  // src/lib/prisma.ts abre conexões Redis de suporte (cache/rate-limit) que não são fechadas
  // por $disconnect — sem exit explícito o processo fica em loop de reconnect.
  process.exit(0);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
