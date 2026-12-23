import type { Company, Prisma } from '@prisma/client';
import { generateEmbedding } from '../../../lib/ai/gateway.js';
import { logger } from '../../../lib/logger.js';
import { prisma, withRlsContext } from '../../../lib/prisma.js';
import { hasVectorSupport, noteVectorSupportLost } from '../../knowledge/vector-support.js';

// Um ou dois "vizinhos" não são sinal, são ruído — sem um mínimo de empresas já ganhas no tenant,
// devolvemos null em vez de fingir confiança que não existe (cold start).
const MIN_REFERENCE_COMPANIES = 3;
const TOP_K_MATCHES = 5;

export interface LookalikeMatch {
  companyId: string;
  tradeName: string;
  similarity: number;
}

export interface LookalikeScoreResult {
  score: number;
  matches: LookalikeMatch[];
}

type CompanyProfileFields = Pick<
  Company,
  | 'tradeName'
  | 'segment'
  | 'cnae'
  | 'city'
  | 'state'
  | 'size'
  | 'employeeCount'
  | 'technologies'
  | 'keywords'
>;

/**
 * Texto determinístico do perfil firmográfico — os mesmos campos reais já usados em
 * `computeFitScore`/`leadQualification.ts` (nunca inventados), servindo de base pro embedding.
 */
export function buildCompanyProfileText(company: CompanyProfileFields): string {
  const parts = [
    company.tradeName,
    company.segment && `Segmento: ${company.segment}`,
    company.cnae && `CNAE: ${company.cnae}`,
    (company.city || company.state) &&
      `Localização: ${[company.city, company.state].filter(Boolean).join(', ')}`,
    company.size &&
      `Porte: ${company.size}${company.employeeCount ? ` (~${company.employeeCount} funcionários)` : ''}`,
    company.technologies?.length
      ? `Tecnologias: ${company.technologies.slice(0, 10).join(', ')}`
      : null,
    company.keywords?.length ? `Palavras-chave: ${company.keywords.slice(0, 10).join(', ')}` : null,
  ].filter(Boolean);
  return parts.join(' | ');
}

/**
 * Gera (ou regenera) o embedding do perfil firmográfico desta empresa e grava no banco.
 *
 * `$executeRaw` não passa pela extensão `$allOperations` de `src/lib/prisma.ts` (RLS/tenant
 * scoping) — roda via `withRlsContext` (seta `app.current_tenant_id` na transação; sem isso a
 * policy de RLS de "Company" com FORCE ROW LEVEL SECURITY afeta zero linhas sempre, mesmo com o
 * WHERE certo) e mantém o filtro explícito de `organizationId` como defesa em profundidade, igual
 * ao padrão já usado em `src/lib/ai/vectorStore.ts`.
 */
export async function updateCompanyProfileEmbedding(
  companyId: string,
  organizationId: string,
): Promise<boolean> {
  if (!companyId?.trim() || !organizationId?.trim()) return false;
  try {
    const company = await prisma.company.findFirst({ where: { id: companyId, organizationId } });
    if (!company) return false;

    const text = buildCompanyProfileText(company);
    if (!text.trim()) return false;

    // Banco sem pgvector: nem paga o embedding — não há cast ::vector que o grave.
    // Cache compartilhado com a Base de Conhecimento (vector-support): a perda da
    // extensão detectada aqui invalida lá, e vice-versa.
    if (!(await hasVectorSupport())) return false;

    const vector = await generateEmbedding(text);
    if (!vector?.length || !vector.every((v) => Number.isFinite(v))) return false;
    const vectorString = `[${vector.join(',')}]`;

    const affected = await withRlsContext(
      (tx) => tx.$executeRaw`
            UPDATE "Company"
            SET "profileEmbedding" = ${vectorString}::vector
            WHERE id = ${companyId} AND "organizationId" = ${organizationId}
        `,
    );
    // Zero linhas afetadas (tenant divergente/RLS) não é sucesso.
    return affected === 1;
  } catch (error: any) {
    // Extensão removida com o processo vivo: invalida o cache compartilhado na hora,
    // senão cada enriquecimento repaga embedding e repete o cast condenado até o TTL.
    noteVectorSupportLost(error);
    logger.error({ err: error, companyId }, 'Falha ao gerar embedding de perfil da empresa');
    return false;
  }
}

interface LookalikeRow {
  id: string;
  tradeName: string;
  similarity: number;
}

/**
 * Mede a semelhança firmográfica desta empresa com empresas do mesmo tenant que já fecharam
 * negócio ("Negócios Ganhos"), por distância de cosseno entre embeddings — sem treinar nenhum
 * modelo, mesma técnica que `VectorSearchService` já usa pra busca semântica na Base de
 * Conhecimento. Devolve `null` quando não há histórico de vitórias suficiente pra ser um sinal
 * confiável (tenant novo, ou nenhuma empresa ganha ainda tem embedding — ver limitação no
 * comentário do módulo).
 *
 * Limitação conhecida: só empresas que já passaram por `enrichCompany` têm `profileEmbedding`
 * gravado. Negócios ganhos antes desta feature (ou nunca reenriquecidos depois de ganhos) não
 * entram no pool de comparação até serem enriquecidos de novo — não há backfill automático.
 */
export async function computeLookalikeScore(
  companyId: string,
  organizationId: string,
): Promise<LookalikeScoreResult | null> {
  if (!companyId?.trim() || !organizationId?.trim()) return null;

  try {
    // Se o embedding atual não foi gravado, não pontuar sobre embedding antigo (falso sucesso).
    const embedded = await updateCompanyProfileEmbedding(companyId, organizationId);
    if (!embedded) return null;

    // Ambos os SELECTs abaixo rodam via withRlsContext pelo mesmo motivo de
    // updateCompanyProfileEmbedding acima: $queryRaw não passa pela extensão $allOperations
    // (RLS/tenant scoping), então sem contexto de tenant a policy de "Company" devolveria
    // sempre zero linhas, mesmo com o filtro explícito de organizationId já presente aqui.
    const [target] = await withRlsContext(
      (tx) => tx.$queryRaw<Array<{ profileEmbedding: string | null }>>`
            SELECT "profileEmbedding"::text as "profileEmbedding" FROM "Company"
            WHERE id = ${companyId} AND "organizationId" = ${organizationId}
        `,
    );
    if (!target?.profileEmbedding) return null;

    const matches = await withRlsContext(
      (tx) => tx.$queryRaw<LookalikeRow[]>`
            SELECT DISTINCT ON (c.id) c.id, c."tradeName",
                1 - (c."profileEmbedding" <=> ${target.profileEmbedding}::vector) as similarity
            FROM "Company" c
            INNER JOIN "Lead" l ON l."companyId" = c.id
            WHERE c."organizationId" = ${organizationId}
              AND c.id != ${companyId}
              AND c."profileEmbedding" IS NOT NULL
              AND l."organizationId" = ${organizationId}
              AND l.status = 'Negócios Ganhos'
            ORDER BY c.id, similarity DESC
        `,
    );

    const validMatches = matches.filter((m) => Number.isFinite(m.similarity));
    if (validMatches.length < MIN_REFERENCE_COMPANIES) return null;

    // Desempate determinístico por id: mesma entrada, mesma saída, independente da ordem do banco.
    const top = [...validMatches]
      .sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id))
      .slice(0, TOP_K_MATCHES);
    const avgSimilarity = top.reduce((sum, m) => sum + m.similarity, 0) / top.length;
    const score = Math.round(Math.max(0, Math.min(1, avgSimilarity)) * 100);

    const result: LookalikeScoreResult = {
      score,
      matches: top.map((m) => ({
        companyId: m.id,
        tradeName: m.tradeName,
        similarity: Math.round(m.similarity * 100) / 100,
      })),
    };

    const updated = await prisma.company.updateMany({
      where: { id: companyId, organizationId },
      data: {
        lookalikeScore: result.score,
        lookalikeTopMatches: result.matches as unknown as Prisma.InputJsonValue,
      },
    });
    if (updated.count !== 1) return null;

    return result;
  } catch (error: any) {
    // Idem updateCompanyProfileEmbedding: perda provada invalida o cache compartilhado;
    // erro qualquer não invalida (noteVectorSupportLost só age com prova do objeto).
    noteVectorSupportLost(error);
    logger.error({ err: error, companyId }, 'Falha ao calcular lookalike score');
    return null;
  }
}
