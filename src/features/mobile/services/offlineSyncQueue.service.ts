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
  return JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
}

export class OfflineSyncQueueService {
  private queue: OfflineMutation[] = [];
  private sequence = 0;

  public enqueue(
    mutation: Omit<OfflineMutation, 'id' | 'timestamp' | 'persistence'>,
  ): OfflineMutation {
    const tenantId = requireNonEmpty(mutation.tenantId, 'tenantId');
    const idempotencyKey = requireNonEmpty(mutation.idempotencyKey, 'idempotencyKey');
    const action = requireNonEmpty(mutation.action, 'action');
    const endpoint = requireNonEmpty(mutation.endpoint, 'endpoint');

    const existing = this.queue.find(
      (item) => item.tenantId === tenantId && item.idempotencyKey === idempotencyKey,
    );
    if (existing) {
      return { ...existing, payload: clonePayload(existing.payload) };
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
