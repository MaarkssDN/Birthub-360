import { randomUUID } from 'node:crypto';
import { callBitrix } from './client.js';
import { logger } from '../../../../lib/logger.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { bitrixSyncFailuresTotal } from './metrics.js';

export class BitrixPaginationError extends AppError {
  constructor(
    message: string,
    public readonly method: string,
    public readonly pageStart: number,
  ) {
    super(message, 502);
  }
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  pagesProcessed: number;
  exhausted: boolean;
}

/**
 * Executa chamadas paginadas à API do Bitrix24 garantindo tratamento robusto de paginação (start/next/total).
 * Lança exceções explícitas (BitrixPaginationError) em caso de resposta truncada ou falha de estrutura,
 * evitando falhas silenciosas na extração/sincronização.
 */
export async function callBitrixPaginated<T>(
  webhookUrl: string,
  method: string,
  baseParams: Record<string, unknown> = {},
  options: {
    maxPages?: number;
    maxItems?: number;
    correlationId?: string;
  } = {},
): Promise<PaginatedResult<T>> {
  const maxPages = options.maxPages || 50;
  const maxItems = options.maxItems || 2500;
  const allItems: T[] = [];

  let start = 0;
  let pagesProcessed = 0;
  let total = 0;
  let exhausted = false;

  while (pagesProcessed < maxPages && allItems.length < maxItems) {
    pagesProcessed++;
    const params = { ...baseParams, start };

    try {
      const response = await callBitrix<{ result: T[]; next?: number; total?: number }>(
        webhookUrl,
        method,
        params,
        { correlationId: options.correlationId },
      );

      if (!response || !Array.isArray(response.result)) {
        bitrixSyncFailuresTotal.inc({ tenant: 'unknown', entity: method });
        throw new BitrixPaginationError(
          `Retorno inválido ou nulo na paginação de ${method} (start=${start}).`,
          method,
          start,
        );
      }

      allItems.push(...response.result);
      total = response.total ?? allItems.length;

      if (response.next !== undefined && response.next > start) {
        start = response.next;
      } else {
        exhausted = true;
        break;
      }
    } catch (err: any) {
      if (err instanceof BitrixPaginationError) throw err;
      logger.error(
        { err, method, start, pagesProcessed },
        '[BitrixPaginated] Falha durante a paginação do Bitrix24.',
      );
      bitrixSyncFailuresTotal.inc({ tenant: 'unknown', entity: method });
      throw new BitrixPaginationError(
        `Falha na página start=${start} do método ${method}: ${err.message}`,
        method,
        start,
      );
    }
  }

  return {
    items: allItems,
    total,
    pagesProcessed,
    exhausted,
  };
}

// ── Trava de Idempotência em Memória com TTL ──────────────────────────────────────────────
// Cada aquisição devolve um token de posse: só o dono libera a trava. Sem isso, uma execução
// que estourasse o TTL liberava no `finally` a trava da execução seguinte (que já tinha
// readquirido após a expiração), abrindo a porta para uma terceira execução concorrente.
const syncLocks = new Map<string, { token: string; acquiredAt: number }>();
const LOCK_TTL_MS = 60_000; // 60s lock window

function sweepExpiredLocks(now: number): void {
  if (syncLocks.size < 512) return;
  for (const [key, lock] of syncLocks) {
    if (now - lock.acquiredAt >= LOCK_TTL_MS) syncLocks.delete(key);
  }
}

/**
  Tenta adquirir a trava de idempotência para um evento/registro do Bitrix.
  Retorna o token de posse, ou `null` se já estiver sendo processado.
 */
export function acquireBitrixSyncLock(
  organizationId: string,
  entityType: 'lead' | 'deal' | 'contact',
  entityId: string,
): string | null {
  const lockKey = `bitrix:${organizationId}:${entityType}:${entityId}`;
  const now = Date.now();
  sweepExpiredLocks(now);
  const existing = syncLocks.get(lockKey);

  if (existing && now - existing.acquiredAt < LOCK_TTL_MS) {
    logger.info(
      { organizationId, entityType, entityId },
      '[BitrixSyncLock] Execução duplicada/concorrente ignorada (lock ativo).',
    );
    return null;
  }

  const token = randomUUID();
  syncLocks.set(lockKey, { token, acquiredAt: now });
  return token;
}

/**
  Libera a trava de idempotência — somente se `token` ainda for o dono atual.
 */
export function releaseBitrixSyncLock(
  organizationId: string,
  entityType: 'lead' | 'deal' | 'contact',
  entityId: string,
  token: string,
): void {
  const lockKey = `bitrix:${organizationId}:${entityType}:${entityId}`;
  if (syncLocks.get(lockKey)?.token === token) syncLocks.delete(lockKey);
}
