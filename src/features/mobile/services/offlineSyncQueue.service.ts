/**
 * Fila de mutações offline SOMENTE EM MEMÓRIA — Mobile Capacitor.
 *
 * Verdade operacional: esta fila NÃO persiste (some no reload/fechamento do
 * app) e NÃO sincroniza sozinha. A fila offline real do produto é
 * `offlineSync.service.ts` (cifrada, namespacada por tenant). Este módulo
 * existe apenas como buffer transitório em memória; quem precisar de
 * durabilidade deve usar o serviço real, nunca este.
 *
 * Correções de tenant/idempotência: toda mutação exige `tenantId` e
 * `idempotencyKey`; reenfileirar a mesma chave no mesmo tenant devolve o
 * item existente (sem duplicar), e leitura/limpeza são escopadas por
 * tenant — uma conta nunca enxerga nem apaga a fila de outra no aparelho.
 */

export interface OfflineMutation {
  id: string;
  tenantId: string;
  idempotencyKey: string;
  action: string;
  endpoint: string;
  payload: Record<string, unknown>;
  timestamp: number;
  /** Sempre `memory-only`: explícito para ninguém presumir persistência. */
  persistence: 'memory-only';
}

function requireNonEmpty(value: string, field: string): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) {
    throw new Error(`${field} é obrigatório e não pode ser vazio na fila offline em memória.`);
  }
  return clean;
}

function clonePayload(payload: Record<string, unknown>): Record<string, unknown> {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    serialized = undefined;
  }
  if (serialized === undefined) {
    throw new Error(
      'payload da mutação offline deve ser JSON serializável (sem circular/BigInt/função).',
    );
  }
  return JSON.parse(serialized) as Record<string, unknown>;
}

/** Endpoint de replay é sempre caminho relativo da própria API. */
function requireRelativeEndpoint(endpoint: string): string {
  const clean = requireNonEmpty(endpoint, 'endpoint');
  const hasControlChar = [...clean].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);
  if (!clean.startsWith('/') || clean.startsWith('//') || clean.includes('\\') || hasControlChar) {
    throw new Error(
      'endpoint da mutação offline deve ser caminho relativo "/api/..." (sem host absoluto).',
    );
  }
  return clean;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/** Teto por tenant: buffer em memória não cresce sem limite no aparelho. */
export const OFFLINE_QUEUE_MAX_PER_TENANT = 500;

export class OfflineSyncQueueService {
  private queue: OfflineMutation[] = [];
  private sequence = 0;

  public enqueue(
    mutation: Omit<OfflineMutation, 'id' | 'timestamp' | 'persistence'>,
  ): OfflineMutation {
    const tenantId = requireNonEmpty(mutation.tenantId, 'tenantId');
    const idempotencyKey = requireNonEmpty(mutation.idempotencyKey, 'idempotencyKey');
    const action = requireNonEmpty(mutation.action, 'action');
    const endpoint = requireRelativeEndpoint(mutation.endpoint);

    const existing = this.queue.find(
      (item) => item.tenantId === tenantId && item.idempotencyKey === idempotencyKey,
    );
    if (existing) {
      // Mesma chave de idempotência com conteúdo DIFERENTE não é replay: é
      // colisão. Devolver o item antigo em silêncio fingiria que a nova
      // mutação foi enfileirada.
      const sameContent =
        existing.action === action &&
        existing.endpoint === endpoint &&
        stableStringify(existing.payload) === stableStringify(clonePayload(mutation.payload ?? {}));
      if (!sameContent) {
        throw new Error(
          `idempotencyKey "${idempotencyKey}" já usada no tenant com ação/endpoint/payload diferentes.`,
        );
      }
      return { ...existing, payload: clonePayload(existing.payload) };
    }

    const tenantCount = this.queue.reduce(
      (count, item) => (item.tenantId === tenantId ? count + 1 : count),
      0,
    );
    if (tenantCount >= OFFLINE_QUEUE_MAX_PER_TENANT) {
      throw new Error(
        `fila offline em memória cheia para o tenant (${OFFLINE_QUEUE_MAX_PER_TENANT} itens); sincronize ou limpe antes de enfileirar.`,
      );
    }

    this.sequence += 1;
    const item: OfflineMutation = {
      tenantId,
      idempotencyKey,
      action,
      endpoint,
      payload: clonePayload(mutation.payload ?? {}),
      id: `mut-${tenantId}-${this.sequence}-${idempotencyKey}`,
      timestamp: Date.now(),
      persistence: 'memory-only',
    };
    this.queue.push(item);
    return { ...item, payload: clonePayload(item.payload) };
  }

  public getQueue(tenantId: string): OfflineMutation[] {
    const cleanTenantId = requireNonEmpty(tenantId, 'tenantId');
    return this.queue
      .filter((item) => item.tenantId === cleanTenantId)
      .map((item) => ({ ...item, payload: clonePayload(item.payload) }));
  }

  /** Limpa somente a fila do tenant informado; devolve quantos itens saíram. */
  public clear(tenantId: string): number {
    const cleanTenantId = requireNonEmpty(tenantId, 'tenantId');
    const before = this.queue.length;
    this.queue = this.queue.filter((item) => item.tenantId !== cleanTenantId);
    return before - this.queue.length;
  }
}

export const offlineSyncQueue = new OfflineSyncQueueService();
