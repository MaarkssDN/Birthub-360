import { EMBEDDING_DIMENSIONS } from '../../lib/ai/embedding-identity.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';

/**
 * Suporte vetorial real exige extensão pgvector E coluna DocumentChunk.vector do tipo
 * vector(768). Só o resultado positivo é memorizado: falha transitória ou schema ainda não
 * migrado não pode desligar a busca semântica até o próximo restart.
 */
let cachedReady: Promise<boolean> | null = null;

async function detect(): Promise<boolean> {
  try {
    // biome-ignore lint/plugin/no-prisma-tx-escape: leitura de catálogo sem tenant, sem dado de domínio
    const rows = await prisma.$queryRaw<Array<{ present: boolean; column_type: string | null }>>`
            SELECT
              EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS present,
              (
                SELECT format_type(a.atttypid, a.atttypmod)
                FROM pg_attribute a
                JOIN pg_class c ON c.oid = a.attrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = current_schema()
                  AND c.relname = 'DocumentChunk'
                  AND a.attname = 'vector'
                  AND NOT a.attisdropped
              ) AS column_type
        `;
    const present = rows[0]?.present === true;
    const expectedType = `vector(${EMBEDDING_DIMENSIONS})`;
    const ready = present && rows[0]?.column_type === expectedType;
    if (!ready) {
      logger.warn(
        { pgvector: present, columnType: rows[0]?.column_type ?? null, expectedType },
        'Busca semântica indisponível: pgvector/coluna vetorial não conferem; usando palavra-chave.',
      );
    }
    return ready;
  } catch (err: any) {
    logger.error({ err }, 'Falha ao verificar suporte a pgvector');
    return false;
  }
}

export function hasVectorSupport(): Promise<boolean> {
  if (!cachedReady) {
    cachedReady = detect().then((ready) => {
      if (!ready) cachedReady = null;
      return ready;
    });
  }
  return cachedReady;
}

/** Usado nos testes para reavaliar a capacidade. */
export function resetVectorSupportCache(): void {
  cachedReady = null;
}
