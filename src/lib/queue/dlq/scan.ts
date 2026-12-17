/**
 * Scan da DLQ (B2-15) — contrato de leitura com isolamento tenant.
 *
 * Decisão vigente de Marcelo: scan global da DLQ só com metadados agregados.
 * - Visão global: contagens por fila/escopo/janela. Nunca devolve tenant,
 *   payload, erro bruto, jobId ou qualquer identificador por organização.
 * - Detalhe: somente com organizationId explícito, filtrado por tenantId,
 *   paginado por cursor com teto. Sem organização, fail-closed.
 *
 * O cliente é injetado (subset do Prisma) para o contrato ser testável sem
 * singleton e para o chamador controlar contexto/RLS da transação.
 */

export interface DeadLetterScanClient {
  auditLog: {
    findMany(args: {
      where: Record<string, unknown>;
      select: Record<string, boolean>;
      orderBy?: Record<string, string>;
      take: number;
      cursor?: { id: string };
      skip?: number;
    }): Promise<Array<Record<string, unknown>>>;
  };
}

export interface DeadLetterGlobalAggregate {
  queue: string;
  scope: 'tenant' | 'system' | 'unknown';
  count: number;
}

export interface DeadLetterGlobalScan {
  total: number;
  truncated: boolean;
  byQueueAndScope: DeadLetterGlobalAggregate[];
}

export interface DeadLetterTenantEntry {
  id: string;
  jobId: string | null;
  timestamp: Date;
  queue: string | null;
  attempts: number | null;
  reprocessKey: string | null;
  lastError: string | null;
  data: unknown;
}

const GLOBAL_SCAN_ROW_CAP = 5_000;
const TENANT_PAGE_MAX = 100;

function parseDetails(details: unknown): Record<string, unknown> {
  if (typeof details !== 'string') return {};
  try {
    const parsed = JSON.parse(details);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function scanDeadLetterGlobal(
  client: DeadLetterScanClient,
  window: { since: Date; until?: Date },
): Promise<DeadLetterGlobalScan> {
  if (!(window.since instanceof Date) || Number.isNaN(window.since.getTime())) {
    throw new Error('scanDeadLetterGlobal: janela "since" válida é obrigatória');
  }
  // Só details+timestamp são lidos; tenantId/entityId nem são selecionados.
  const rows = await client.auditLog.findMany({
    where: {
      action: 'QUEUE_DEAD_LETTER',
      timestamp: { gte: window.since, ...(window.until ? { lt: window.until } : {}) },
    },
    select: { details: true, timestamp: true },
    take: GLOBAL_SCAN_ROW_CAP + 1,
  });

  const truncated = rows.length > GLOBAL_SCAN_ROW_CAP;
  const counts = new Map<string, DeadLetterGlobalAggregate>();
  for (const row of rows.slice(0, GLOBAL_SCAN_ROW_CAP)) {
    const details = parseDetails(row.details);
    const queue = typeof details.queue === 'string' ? details.queue : 'unknown';
    const scope =
      details.scope === 'tenant' || details.scope === 'system' ? details.scope : 'unknown';
    const key = `${queue}\0${scope}`;
    const entry = counts.get(key) ?? { queue, scope, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }

  const byQueueAndScope = [...counts.values()].sort((a, b) => b.count - a.count);
  return {
    total: byQueueAndScope.reduce((sum, e) => sum + e.count, 0),
    truncated,
    byQueueAndScope,
  };
}

export async function listDeadLetterForTenant(
  client: DeadLetterScanClient,
  input: { organizationId: string; cursor?: string; limit?: number },
): Promise<{ entries: DeadLetterTenantEntry[]; nextCursor: string | null }> {
  const organizationId = input.organizationId?.trim();
  if (!organizationId) {
    // Fail-closed: detalhe da DLQ sem tenant explícito é exatamente o
    // vazamento cross-tenant que a B2-15 veda.
    throw new Error('listDeadLetterForTenant: organizationId explícito é obrigatório');
  }
  const limit = Number.isFinite(input.limit)
    ? Math.min(TENANT_PAGE_MAX, Math.max(1, Math.floor(input.limit as number)))
    : 50;

  const rows = await client.auditLog.findMany({
    where: { action: 'QUEUE_DEAD_LETTER', tenantId: organizationId },
    select: { id: true, entityId: true, details: true, timestamp: true },
    orderBy: { timestamp: 'desc' },
    take: limit + 1,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  });

  const page = rows.slice(0, limit);
  const entries = page.map((row) => {
    const details = parseDetails(row.details);
    return {
      id: String(row.id),
      jobId: typeof row.entityId === 'string' ? row.entityId : null,
      timestamp: row.timestamp as Date,
      queue: typeof details.queue === 'string' ? details.queue : null,
      attempts: typeof details.attempts === 'number' ? details.attempts : null,
      reprocessKey: typeof details.reprocessKey === 'string' ? details.reprocessKey : null,
      lastError: typeof details.lastError === 'string' ? details.lastError : null,
      data: details.data,
    };
  });

  return {
    entries,
    nextCursor: rows.length > limit ? String(page[page.length - 1]?.id) : null,
  };
}
