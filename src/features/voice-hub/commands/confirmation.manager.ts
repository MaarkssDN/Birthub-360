/**
 * Voice Command Confirmation Manager
 * Squad 60 — Tito (Comandos de Voz e Ações)
 *
 * Confirmação ativa obrigatória (B-07) para comandos críticos:
 * - confirmação tem TTL e expira;
 * - token é de uso único (consume remove atomicamente via getDel no store);
 * - cancelamento explícito não executa nada;
 * - confirmação expirada/inexistente NUNCA executa.
 * Store compartilhável (Redis em produção) para multi-instância; memória
 * local como padrão/testes.
 */

import { randomUUID } from 'node:crypto';
import type { VoiceCommandPayload } from './command.processor.js';

export interface PendingVoiceConfirmation {
  confirmationId: string;
  command: VoiceCommandPayload;
  createdAt: string;
  expiresAt: string;
}

export type ConfirmationConsumeResult =
  | { status: 'found'; pending: PendingVoiceConfirmation }
  | { status: 'not_found' }
  | { status: 'expired'; pending: PendingVoiceConfirmation };

export interface VoiceConfirmationStore {
  set(pending: PendingVoiceConfirmation, ttlMs: number): Promise<void>;
  get(confirmationId: string): Promise<PendingVoiceConfirmation | undefined>;
  /** Leitura + remoção atômica (uso único mesmo entre instâncias). */
  getDel(confirmationId: string): Promise<PendingVoiceConfirmation | undefined>;
  del(confirmationId: string): Promise<boolean>;
  size(): Promise<number>;
}

export class InMemoryVoiceConfirmationStore implements VoiceConfirmationStore {
  private readonly pending = new Map<string, PendingVoiceConfirmation>();
  async set(pending: PendingVoiceConfirmation): Promise<void> {
    this.pending.set(pending.confirmationId, pending);
  }
  async get(id: string) {
    return this.pending.get(id);
  }
  async getDel(id: string) {
    const pending = this.pending.get(id);
    this.pending.delete(id);
    return pending;
  }
  async del(id: string) {
    return this.pending.delete(id);
  }
  async size() {
    return this.pending.size;
  }
}

export class VoiceCommandConfirmationManager {
  private readonly store: VoiceConfirmationStore;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly maxPending: number;

  constructor(options?: {
    ttlMs?: number;
    now?: () => number;
    maxPending?: number;
    store?: VoiceConfirmationStore;
  }) {
    this.ttlMs = options?.ttlMs ?? 120_000;
    this.now = options?.now ?? Date.now;
    this.maxPending = options?.maxPending ?? 1_000;
    this.store = options?.store ?? new InMemoryVoiceConfirmationStore();
  }

  async create(command: VoiceCommandPayload): Promise<PendingVoiceConfirmation> {
    if ((await this.store.size()) >= this.maxPending) {
      throw new Error('Limite de confirmações de voz pendentes atingido.');
    }
    const confirmationId = `vconf-${randomUUID()}`;
    const pending: PendingVoiceConfirmation = {
      confirmationId,
      command,
      createdAt: new Date(this.now()).toISOString(),
      expiresAt: new Date(this.now() + this.ttlMs).toISOString(),
    };
    await this.store.set(pending, this.ttlMs);
    return pending;
  }

  async consume(confirmationId: string): Promise<ConfirmationConsumeResult> {
    const pending = await this.store.getDel(confirmationId);
    if (!pending) return { status: 'not_found' };
    if (new Date(pending.expiresAt).getTime() <= this.now()) {
      return { status: 'expired', pending };
    }
    return { status: 'found', pending };
  }

  async cancel(confirmationId: string): Promise<boolean> {
    return this.store.del(confirmationId);
  }

  async peek(confirmationId: string): Promise<PendingVoiceConfirmation | undefined> {
    const pending = await this.store.get(confirmationId);
    if (!pending) return undefined;
    if (new Date(pending.expiresAt).getTime() <= this.now()) {
      await this.store.del(confirmationId);
      return undefined;
    }
    return pending;
  }
}
