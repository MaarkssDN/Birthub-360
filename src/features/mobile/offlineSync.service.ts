/**
 * offlineSync.service.ts
 *
 * Gerenciador de sincronização offline-first para o app Android/Capacitor e PWA.
 * Responsável por enfileirar operações de criação e atualização de leads e notas
 * em ambiente offline, persistir de forma segura no dispositivo e conciliar
 * com a API do backend assim que a conectividade for restabelecida.
 */

import { api } from '../../lib/api.js';
import {
  isFieldMeetingConsentMethod,
  isFieldMeetingConsentTextVersion,
  MAX_FIELD_MEETING_AUDIO_BYTES,
  MAX_FIELD_MEETING_DURATION_MS,
  MAX_FIELD_MEETING_NOTES_CHARS,
  MAX_FIELD_MEETING_TITLE_CHARS,
  MIN_FIELD_MEETING_DURATION_MS,
  normalizeFieldMeetingAudioMimeType,
  normalizeFieldMeetingParticipantNames,
  parseFieldMeetingTimestamp,
} from './fieldMeetingConsent.js';
import { createDefaultOfflineStorage } from './services/encryptedOfflineStorage.service.js';
import type { StorageAdapter } from './services/offlineStorageAdapter.js';

export { LocalStorageAdapter, type StorageAdapter } from './services/offlineStorageAdapter.js';

export type OfflineOperationType =
  | 'CREATE_LEAD'
  | 'UPDATE_LEAD'
  | 'CREATE_NOTE'
  | 'FIELD_MEETING_AUDIO'
  | 'GENERIC_MUTATION';

export interface FieldMeetingAudioPayload {
  title: string;
  leadId?: string;
  audioData: string; // Base64 do áudio gravado em campo
  audioMimeType: string;
  audioSizeBytes: number;
  durationMs?: number;
  recordedAt?: string;
  consentGranted: boolean;
  consentGrantedAt: string;
  consentMethod?: string;
  textVersion?: string;
  /** Nomes dos participantes que consentiram (evidência LGPD). */
  participantNames: string[];
  meetingNotes?: string;
}

export type OfflineOperationStatus = 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict';

export interface OfflineQueueItem<TPayload = unknown> {
  id: string;
  /**
   * Chave de idempotência estável da operação (UUID gerado no enqueue e persistido).
   * Reenviada em TODOS os retries e reconexões via header `X-Idempotency-Key`,
   * permitindo que o backend deduplique efeitos colaterais de mutações ambíguas.
   * Opcional apenas para compatibilidade com filas persistidas antes desta versão
   * (itens legados recebem backfill no load).
   */
  idempotencyKey?: string;
  type: OfflineOperationType;
  endpoint: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  payload: TPayload;
  timestamp: number;
  status: OfflineOperationStatus;
  retryCount: number;
  maxRetries: number;
  lastError?: string;
  temporaryId?: string;
  dependsOnTempId?: string;
  /** Escopo (tenant:usuário) que enfileirou; item de outro escopo nunca é enviado. */
  tenantScope?: string;
  /** Versão base do registro no servidor (optimistic lock via If-Match). */
  baseVersion?: string;
  /** Epoch ms antes do qual o item não deve ser reenviado (backoff). */
  nextRetryAt?: number;
  meta?: Record<string, unknown>;
}

export interface SyncResult {
  processed: number;
  succeeded: number;
  failed: number;
  remaining: number;
  errors: Array<{ id: string; error: string }>;
}

export interface OfflineSyncStats {
  total: number;
  pending: number;
  syncing: number;
  failed: number;
  conflict: number;
  isOnline: boolean;
}

export type NetworkStatus = 'online' | 'offline';

export type SyncEvent =
  | { type: 'enqueued'; item: OfflineQueueItem }
  | { type: 'network_change'; status: NetworkStatus }
  | { type: 'sync_start'; count: number }
  | { type: 'item_synced'; item: OfflineQueueItem; response: unknown }
  | { type: 'item_failed'; item: OfflineQueueItem; error: Error }
  | { type: 'sync_completed'; result: SyncResult }
  | { type: 'queue_cleared' }
  | { type: 'queue_loaded'; pendingCount: number };

export type SyncEventListener = (event: SyncEvent) => void;

export interface ApiClientAdapter {
  request<T = unknown>(params: {
    endpoint: string;
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    /** Headers HTTP adicionais propagados à requisição (ex.: X-Idempotency-Key). */
    headers?: Record<string, string>;
  }): Promise<T>;
}

export interface OfflineSyncServiceOptions {
  storage?: StorageAdapter;
  apiClient?: ApiClientAdapter;
  autoSync?: boolean;
  maxRetries?: number;
  /** Teto de itens na fila (fail-closed no enqueue). Padrão 1000. */
  maxQueueItems?: number;
  storageKey?: string;
  idMapKey?: string;
  /**
   * Escopo de tenant/conta do dispositivo. Quando informado sem `storageKey`/`idMapKey`
   * explícitos, os nomes de storage padrão são namespacados por tenant
   * (`<chave>:<tenantId>`), impedindo que a fila pendente de uma organização seja
   * reenviada sob a sessão de outra conta no mesmo aparelho.
   */
  tenantId?: string;
  /**
   * Fail-closed: sem escopo de tenant/usuário vinculado via `setTenantScope`,
   * nada é enfileirado nem sincronizado. O singleton de produção usa isto para
   * nunca reenviar áudio de uma conta sob a sessão de outra no mesmo aparelho.
   */
  requireTenantScope?: boolean;
  /** TTL de retenção local do áudio de campo na fila (default 7 dias). */
  queueTtlMs?: number;
}

/** Retenção local máxima do áudio de campo pendente/falho no aparelho. */
export const DEFAULT_OFFLINE_AUDIO_QUEUE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const DEFAULT_STORAGE_KEY = 'birthhub_offline_sync_queue_v1';
const DEFAULT_ID_MAP_KEY = 'birthhub_offline_id_mappings_v1';
const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /authorization/i,
  /apiKey/i,
  /creditCard/i,
  /private_?key/i,
  /passwd/i,
  /bearer/i,
  /cookie/i,
  /credential/i,
  /\bcvv\b/i,
  /\bcvc\b/i,
  /(^|_)pin($|_)/i,
];

/**
 * Sanitiza objetos recursivamente para evitar persistência indevida de credenciais/PII sensível.
 */
export function sanitizePayload<T>(data: T): T {
  if (data === null || data === undefined || typeof data !== 'object') {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizePayload(item)) as unknown as T;
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(data as Record<string, unknown>)) {
    const isSensitive = SENSITIVE_KEY_PATTERNS.some((p) => p.test(key));
    if (isSensitive) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof val === 'object' && val !== null) {
      sanitized[key] = sanitizePayload(val);
    } else {
      sanitized[key] = val;
    }
  }
  return sanitized as T;
}

/**
 * Gera identificador temporário para registros criados localmente antes da sincronização.
 */
export function generateTemporaryId(prefix = 'temp'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  const timestamp = Date.now().toString(36);
  const randomStr = Math.random().toString(36).substring(2, 9);
  return `${prefix}_${timestamp}_${randomStr}`;
}

/**
 * Nome do header HTTP de idempotência exigido pelo contrato do outbox mobile.
 * O backend deve deduplicar por (organizationId derivado da sessão, valor do header).
 */
export const IDEMPOTENCY_HEADER_NAME = 'X-Idempotency-Key';

/** Backoff exponencial com jitter, teto de 5 min: 1s,2s,4s,... + até 1s. */
export function computeBackoffMs(retryCount: number): number {
  const base = Math.min(1000 * 2 ** Math.max(0, retryCount - 1), 300_000);
  return base + Math.floor(Math.random() * 1000);
}

/**
 * Gera chave de idempotência opaca e estável para uma operação do outbox.
 * UUID v4 quando disponível; fallback com timestamp+random para runtimes antigos.
 * A chave NÃO contém tenant/usuário: o escopo multi-tenant é resolvido no servidor
 * a partir da sessão autenticada que acompanha a requisição.
 */
export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `idem_${crypto.randomUUID()}`;
  }
  const timestamp = Date.now().toString(36);
  const randomStr = Math.random().toString(36).substring(2, 12);
  return `idem_${timestamp}_${randomStr}`;
}

/**
 * Adaptador padrão de chamadas à API via cliente centralizado da aplicação.
 */
export const defaultApiClient: ApiClientAdapter = {
  async request<T = unknown>({
    endpoint,
    method,
    body,
    headers,
  }: {
    endpoint: string;
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    headers?: Record<string, string>;
  }): Promise<T> {
    const options = headers && Object.keys(headers).length > 0 ? { headers } : undefined;
    switch (method) {
      case 'POST':
        return api.post<T>(endpoint, body, options);
      case 'PUT':
        return api.put<T>(endpoint, body, options);
      case 'PATCH':
        return api.patch<T>(endpoint, body, options);
      case 'DELETE':
        return api.delete<T>(endpoint, options);
      default:
        throw new Error(`Método HTTP não suportado: ${method}`);
    }
  },
};

/**
 * Extrai o ID retornado na resposta do backend para vincular mapeamento de IDs temporários.
 */
export function extractEntityId(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const obj = response as Record<string, unknown>;
  if (typeof obj.id === 'string' && obj.id) return obj.id;
  if (
    obj.data &&
    typeof obj.data === 'object' &&
    typeof (obj.data as Record<string, unknown>).id === 'string'
  ) {
    return (obj.data as Record<string, unknown>).id as string;
  }
  if (
    obj.lead &&
    typeof obj.lead === 'object' &&
    typeof (obj.lead as Record<string, unknown>).id === 'string'
  ) {
    return (obj.lead as Record<string, unknown>).id as string;
  }
  if (
    obj.note &&
    typeof obj.note === 'object' &&
    typeof (obj.note as Record<string, unknown>).id === 'string'
  ) {
    return (obj.note as Record<string, unknown>).id as string;
  }
  return undefined;
}

/**
 * Verifica se um erro retornado é transitório de rede ou permanente de validação/cliente.
 */
export function extractHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as Record<string, unknown>;
  for (const v of [e.status, e.statusCode, (e.response as Record<string, unknown> | undefined)?.status]) {
    if (typeof v === 'number') return v;
  }
  const m = String(e.message ?? '').match(/status\s+(\d{3})/i);
  return m ? Number(m[1]) : undefined;
}

export function isConflictError(error: unknown): boolean {
  return extractHttpStatus(error) === 409;
}

export function isTransientNetworkError(error: unknown): boolean {
  if (!error) return false;
  const status = extractHttpStatus(error);
  if (status !== undefined) return status === 408 || status === 429 || status >= 500;
  const message = error instanceof Error ? error.message : String(error);
  const transientPatterns = [
    /não foi possível conectar ao servidor/i,
    /demorou demais para responder/i,
    /failed to fetch/i,
    /networkerror/i,
    /network error/i,
    /connection refused/i,
    /timeout/i,
    /econnrefused/i,
    /enotfound/i,
    /status 502/i,
    /status 503/i,
    /status 504/i,
  ];
  return transientPatterns.some((pattern) => pattern.test(message));
}

/**
 * Provedor de status de rede com suporte a listeners e override em testes.
 */
export class NetworkStatusProvider {
  private listeners = new Set<(isOnline: boolean) => void>();
  private forcedState: boolean | null = null;
  private onlineHandler?: () => void;
  private offlineHandler?: () => void;

  constructor() {
    this.initListeners();
  }

  private initListeners() {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.onlineHandler = () => this.notify(true);
      this.offlineHandler = () => this.notify(false);
      window.addEventListener('online', this.onlineHandler);
      window.addEventListener('offline', this.offlineHandler);
    }
  }

  public isOnline(): boolean {
    if (this.forcedState !== null) {
      return this.forcedState;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  }

  public setForcedState(state: boolean | null): void {
    const prev = this.isOnline();
    this.forcedState = state;
    const current = this.isOnline();
    if (prev !== current) {
      this.notify(current);
    }
  }

  public subscribe(listener: (isOnline: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(online: boolean): void {
    for (const listener of this.listeners) {
      try {
        listener(online);
      } catch (err) {
        console.error('[OfflineSync] Erro no listener de conectividade:', err);
      }
    }
  }

  public destroy(): void {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (this.onlineHandler) window.removeEventListener('online', this.onlineHandler);
      if (this.offlineHandler) window.removeEventListener('offline', this.offlineHandler);
    }
    this.listeners.clear();
  }
}

/**
 * Serviço central de sincronização offline-first para o cliente mobile e PWA.
 */
export class OfflineSyncService {
  private storage: StorageAdapter;
  private apiClient: ApiClientAdapter;
  private autoSync: boolean;
  private maxRetries: number;
  private maxQueueItems: number;
  private storageKey: string;
  private idMapKey: string;
  private tenantScope: string | undefined;
  private readonly explicitKeys: boolean;
  private persistChain: Promise<void> = Promise.resolve();
  private tenantScope: string | null;
  private readonly requireTenantScope: boolean;
  private readonly queueTtlMs: number;
  private readonly explicitStorageKeys: boolean;
  private scopeReady: Promise<void> | null = null;

  private queue: OfflineQueueItem[] = [];
  private idMap = new Map<string, string>();
  private listeners = new Set<SyncEventListener>();
  private networkProvider: NetworkStatusProvider;
  private syncLock = false;
  private unsubscribeNetwork?: () => void;
  /**
   * Promessa resolvida quando a fila e os mapeamentos de ID foram recuperados
   * do storage (possivelmente de forma assíncrona/criptografada). Todos os
   * métodos públicos que leem ou mutam a fila devem aguardar `ready`.
   */
  public ready: Promise<void>;

  constructor(options: OfflineSyncServiceOptions = {}) {
    this.storage = options.storage || createDefaultOfflineStorage();
    this.apiClient = options.apiClient || defaultApiClient;
    this.autoSync = options.autoSync ?? true;
    this.maxRetries = options.maxRetries ?? 3;
    this.maxQueueItems = options.maxQueueItems ?? 1000;
    // Isolamento multi-tenant: com tenantId e sem chaves explícitas, o storage da
    // fila é namespacado por tenant — mutações pendentes de uma conta nunca são
    // reenviadas sob a sessão de outra conta no mesmo dispositivo.
    this.tenantScope = options.tenantId;
    this.explicitKeys = Boolean(options.storageKey || options.idMapKey);
    const tenantSuffix = options.tenantId ? `:${options.tenantId}` : '';
    this.tenantScope = options.tenantId?.trim() || null;
    this.requireTenantScope = options.requireTenantScope ?? false;
    this.queueTtlMs = options.queueTtlMs ?? DEFAULT_OFFLINE_AUDIO_QUEUE_TTL_MS;
    this.explicitStorageKeys = Boolean(options.storageKey || options.idMapKey);
    const tenantSuffix = this.tenantScope ? `:${this.tenantScope}` : '';
    this.storageKey = options.storageKey || `${DEFAULT_STORAGE_KEY}${tenantSuffix}`;
    this.idMapKey = options.idMapKey || `${DEFAULT_ID_MAP_KEY}${tenantSuffix}`;

    this.networkProvider = new NetworkStatusProvider();
    this.ready = this.loadFromStorage().then(async () => {
      // Retenção LGPD na inicialização: failed >30d não fica no aparelho
      // esperando chamada manual — expurga assim que a fila carrega.
      await this.purgeExpiredFailedInternal();
      this.emit({ type: 'queue_loaded', pendingCount: this.getPendingCount() });
    });

    this.unsubscribeNetwork = this.networkProvider.subscribe((online) => {
      this.emit({
        type: 'network_change',
        status: online ? 'online' : 'offline',
      });
      if (online && this.autoSync) {
        void this.sync({ respectBackoff: true });
      }
    });
  }

  private whenReady(): Promise<void> {
    return this.scopeReady ?? this.ready;
  }

  public getTenantScope(): string | null {
    return this.tenantScope;
  }

  /**
   * Vincula a fila ao escopo tenant+usuário da sessão atual. Trocar de escopo
   * troca as chaves de storage (fila da conta anterior fica isolada na chave
   * dela, nunca é carregada nem sincronizada sob a nova sessão).
   */
  public async setTenantScope(scope: string | null): Promise<void> {
    const normalized = scope?.trim() || null;
    if (normalized === this.tenantScope) {
      await this.whenReady();
      return;
    }
    await this.whenReady();
    await this.persistQueue();
    await this.persistIdMap();
    this.tenantScope = normalized;
    if (!this.explicitStorageKeys) {
      const suffix = normalized ? `:${normalized}` : '';
      this.storageKey = `${DEFAULT_STORAGE_KEY}${suffix}`;
      this.idMapKey = `${DEFAULT_ID_MAP_KEY}${suffix}`;
    }
    this.queue = [];
    this.idMap = new Map();
    this.scopeReady = this.loadFromStorage().then(() => {
      this.emit({ type: 'queue_loaded', pendingCount: this.getPendingCount() });
    });
    await this.scopeReady;
  }

  private assertTenantScopeForWrite(): void {
    if (this.requireTenantScope && !this.tenantScope) {
      throw new Error('Fila offline sem escopo de tenant/usuário vinculado; operação recusada.');
    }
  }

  /**
   * Retenção local: áudio de campo pendente/falho expira após o TTL e é
   * removido do aparelho, em vez de ficar retido indefinidamente.
   */
  public purgeExpiredAudioQueue(now: number = Date.now()): number {
    const cutoff = now - this.queueTtlMs;
    const before = this.queue.length;
    this.queue = this.queue.filter(
      (item) => item.type !== 'FIELD_MEETING_AUDIO' || item.timestamp >= cutoff,
    );
    const removed = before - this.queue.length;
    if (removed > 0) void this.persistQueue();
    return removed;
  }

  /**
   * Carrega fila e mapeamentos de IDs a partir do armazenamento local seguro.
   */
  private async loadFromStorage(): Promise<void> {
    try {
      const rawQueue = await this.storage.getItem(this.storageKey);
      if (rawQueue && typeof rawQueue === 'string') {
        const parsed = JSON.parse(rawQueue);
        if (Array.isArray(parsed)) {
          // Backfill: itens enfileirados antes do versionamento de idempotencyKey
          // recebem uma chave estável agora (persistida abaixo), para que retries
          // de filas legadas também sejam deduplicados no servidor.
          for (const legacy of parsed) {
            if (legacy && typeof legacy === 'object' && !legacy.idempotencyKey) {
              legacy.idempotencyKey = generateIdempotencyKey();
            }
          }
          this.queue = parsed;
          // Migração: itens gravados antes do carimbo de escopo, dentro do
          // storage já namespacado deste tenant, pertencem a este escopo.
          if (this.tenantScope) {
            for (const item of this.queue) {
              if (item && typeof item === 'object' && !item.meta?.tenantScope) {
                item.meta = { ...(item.meta ?? {}), tenantScope: this.tenantScope };
              }
            }
          }
          this.purgeExpiredAudioQueue();
          void this.persistQueue();
        }
      }
    } catch (err) {
      // Fila corrompida NÃO some em silêncio: o conteúdo bruto vai para
      // quarentena namespacada (recuperável/auditável) antes de zerar.
      console.warn('[OfflineSync] Fila local corrompida; movendo para quarentena:', err);
      try {
        const raw = await this.storage.getItem(this.storageKey);
        if (raw) {
          await this.storage.setItem(`${this.storageKey}:quarantine:${Date.now()}`, raw);
        }
      } catch { /* quarentena best-effort; fila segue vazia e visível */ }
      this.queue = [];
    }

    try {
      const rawMap = await this.storage.getItem(this.idMapKey);
      if (rawMap && typeof rawMap === 'string') {
        const parsed = JSON.parse(rawMap);
        if (parsed && typeof parsed === 'object') {
          this.idMap = new Map(Object.entries(parsed));
        }
      }
    } catch {
      this.idMap = new Map();
    }
  }

  /**
   * Persiste fila de operações no armazenamento local.
   */
  private persistQueue(): Promise<void> {
    // Serializa escritas (sem sobrescrita fora de ordem) e PROPAGA falha:
    // quem enfileira só recebe sucesso se o item estiver persistido de verdade.
    const run = this.persistChain.then(async () => {
      await this.storage.setItem(this.storageKey, JSON.stringify(this.queue));
    });
    this.persistChain = run.catch(() => undefined);
    return run;
  }

  /**
   * Liga a fila ao escopo da sessão atual (tenant:usuário). Trocar de escopo
   * recarrega a fila namespacada daquele escopo; a fila legada global e as de
   * outros escopos ficam em quarentena no aparelho, nunca reenviadas sob
   * outra conta. Sem escopo (null), o sync fica bloqueado para itens com dono.
   */
  public async setTenantScope(scope: string | null): Promise<void> {
    const next = scope ?? undefined;
    if (next === this.tenantScope) { await this.ready; return; }
    await this.ready;
    await this.persistChain;
    this.tenantScope = next;
    if (!this.explicitKeys) {
      const suffix = next ? `:${next}` : '';
      this.storageKey = `${DEFAULT_STORAGE_KEY}${suffix}`;
      this.idMapKey = `${DEFAULT_ID_MAP_KEY}${suffix}`;
    }
    this.queue = [];
    this.idMap = new Map();
    this.ready = this.loadFromStorage();
    await this.ready;
    // Mesmo expurgo de retenção ao ligar a fila de outro escopo.
    await this.purgeExpiredFailedInternal();
    this.emit({ type: 'queue_loaded', pendingCount: this.getPendingCount() });
  }

  public getTenantScope(): string | undefined {
    return this.tenantScope;
  }

  /**
   * Persiste mapeamento de IDs temporários no armazenamento local.
   */
  private persistIdMap(): Promise<void> {
    const run = this.persistChain.then(async () => {
      await this.storage.setItem(this.idMapKey, JSON.stringify(Object.fromEntries(this.idMap.entries())));
    });
    this.persistChain = run.catch(() => undefined);
    return run;
  }

  /**
   * Emite eventos para inscritos.
   */
  private emit(event: SyncEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error('[OfflineSync] Erro em listener de sincronização:', err);
      }
    }
  }

  /**
   * Retorna se a aplicação possui conectividade com a rede no momento.
   */
  public isOnline(): boolean {
    return this.networkProvider.isOnline();
  }

  /**
   * Define manualmente o status de conectividade (útil para testes unitários ou simulação de modo avião).
   */
  public setOnlineState(online: boolean | null): void {
    this.networkProvider.setForcedState(online);
  }

  /**
   * Adiciona uma operação genérica na fila offline.
   */
  public async enqueue<T = unknown>(params: {
    type: OfflineOperationType;
    endpoint: string;
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    payload: T;
    temporaryId?: string;
    dependsOnTempId?: string;
    baseVersion?: string;
    meta?: Record<string, unknown>;
  }): Promise<OfflineQueueItem<T>> {
    await this.ready;
    if (this.queue.length >= this.maxQueueItems) {
      // Fila sem teto cresce até estourar quota/memória e derrubar TODAS as
      // mutações pendentes. Fail-closed visível: quem chamou sabe que não
      // enfileirou e pode avisar o usuário/sincronizar antes de tentar de novo.
      throw new Error(
        `OFFLINE_QUEUE_FULL: fila offline cheia (${this.queue.length}/${this.maxQueueItems}); sincronize antes de enfileirar mais operações.`,
      );
    }
    await this.whenReady();
    this.assertTenantScopeForWrite();
    this.purgeExpiredAudioQueue();
    const item: OfflineQueueItem<T> = {
      id: generateTemporaryId('op'),
      // Chave estável gerada UMA vez no enqueue: persiste com o item e é reenviada
      // em todos os retries/reconexões, garantindo deduplicação no backend.
      idempotencyKey: generateIdempotencyKey(),
      type: params.type,
      endpoint: params.endpoint,
      method: params.method,
      payload: sanitizePayload(params.payload),
      timestamp: Date.now(),
      status: 'pending',
      retryCount: 0,
      maxRetries: this.maxRetries,
      temporaryId: params.temporaryId,
      dependsOnTempId: params.dependsOnTempId,
      tenantScope: this.tenantScope,
      baseVersion: params.baseVersion,
      meta: params.meta,
      meta: { ...(params.meta ?? {}), tenantScope: this.tenantScope ?? undefined },
    };

    this.queue.push(item as OfflineQueueItem);
    try {
      await this.persistQueue();
    } catch (err) {
      // Verdade de sync: sem persistência confirmada, nada foi enfileirado.
      this.queue = this.queue.filter((q) => q.id !== item.id);
      throw err;
    }
    this.emit({ type: 'enqueued', item: item as OfflineQueueItem });

    // Se estiver online e autoSync ativo, dispara sincronização imediatamente
    if (this.isOnline() && this.autoSync) {
      void this.syncQueue({ respectBackoff: true });
    }

    return item;
  }

  /**
   * Enfileira criação offline de lead.
   */
  public async enqueueCreateLead(
    leadData: Record<string, unknown>,
    tempId?: string,
  ): Promise<OfflineQueueItem> {
    const assignedTempId = tempId || generateTemporaryId('temp_lead');
    return this.enqueue({
      type: 'CREATE_LEAD',
      endpoint: '/api/leads',
      method: 'POST',
      payload: leadData,
      temporaryId: assignedTempId,
      meta: { entity: 'lead' },
    });
  }

  /**
   * Enfileira atualização offline de lead existente ou previamente criado offline.
   */
  public async enqueueUpdateLead(
    leadId: string,
    leadData: Record<string, unknown>,
    baseVersion?: string,
  ): Promise<OfflineQueueItem> {
    await this.whenReady();
    const isTemp = leadId.startsWith('temp_') || this.queue.some((q) => q.temporaryId === leadId);

    return this.enqueue({
      type: 'UPDATE_LEAD',
      endpoint: `/api/leads/${leadId}`,
      method: 'PUT',
      payload: leadData,
      dependsOnTempId: isTemp ? leadId : undefined,
      baseVersion,
      meta: { entity: 'lead', leadId },
    });
  }

  /**
   * Enfileira criação offline de nota associada a um lead.
   */
  public async enqueueCreateNote(
    leadId: string,
    noteData: { content: string; author: string },
  ): Promise<OfflineQueueItem> {
    await this.whenReady();
    const isTemp = leadId.startsWith('temp_') || this.queue.some((q) => q.temporaryId === leadId);

    return this.enqueue({
      type: 'CREATE_NOTE',
      endpoint: `/api/leads/${leadId}/notes`,
      method: 'POST',
      payload: noteData,
      dependsOnTempId: isTemp ? leadId : undefined,
      meta: { entity: 'note', leadId },
    });
  }

  /**
   * Enfileira gravação nativa de áudio de reunião presencial de campo (Capacidade 6 - Mobile).
   */
  public async enqueueFieldMeetingAudio(
    payload: FieldMeetingAudioPayload,
    tempId?: string,
  ): Promise<OfflineQueueItem<FieldMeetingAudioPayload>> {
    await this.whenReady();
    if (!payload.consentGranted) {
      throw new Error('Áudio de campo sem consentimento do titular não entra na fila.');
    }
    if (
      !payload.title?.trim() ||
      payload.title.trim().length > MAX_FIELD_MEETING_TITLE_CHARS ||
      (payload.meetingNotes?.length ?? 0) > MAX_FIELD_MEETING_NOTES_CHARS
    ) {
      throw new Error('Título/anotações da reunião de campo fora dos limites.');
    }
    if (!payload.leadId?.trim()) {
      throw new Error('Áudio de campo exige lead vinculado ao titular (LGPD).');
    }
    if (
      !isFieldMeetingConsentMethod(payload.consentMethod || 'FIELD_VERBAL_CONSENT') ||
      !isFieldMeetingConsentTextVersion(payload.textVersion || 'v1.0') ||
      !parseFieldMeetingTimestamp(payload.consentGrantedAt) ||
      !parseFieldMeetingTimestamp(payload.recordedAt) ||
      !normalizeFieldMeetingParticipantNames(payload.participantNames)
    ) {
      throw new Error('Consentimento do áudio de campo inválido ou incompleto.');
    }
    if (
      !payload.audioData ||
      !normalizeFieldMeetingAudioMimeType(payload.audioMimeType) ||
      payload.audioSizeBytes <= 0 ||
      payload.audioSizeBytes > MAX_FIELD_MEETING_AUDIO_BYTES ||
      !payload.durationMs ||
      payload.durationMs < MIN_FIELD_MEETING_DURATION_MS ||
      payload.durationMs > MAX_FIELD_MEETING_DURATION_MS
    ) {
      throw new Error('Áudio de campo fora dos limites/formato permitidos.');
    }
    const isTemp =
      payload.leadId &&
      (payload.leadId.startsWith('temp_') ||
        this.queue.some((q) => q.temporaryId === payload.leadId));

    const assignedTempId = tempId || generateTemporaryId('temp_meeting_audio');

    return this.enqueue<FieldMeetingAudioPayload>({
      type: 'FIELD_MEETING_AUDIO',
      endpoint: '/api/mobile/field-meetings/sync',
      method: 'POST',
      payload,
      temporaryId: assignedTempId,
      dependsOnTempId: isTemp ? payload.leadId : undefined,
      meta: { entity: 'field_meeting_audio', leadId: payload.leadId },
    });
  }

  /**
   * Resolve dependências de IDs temporários no endpoint e payload antes da requisição.
   */
  private resolveTemporaryIds(item: OfflineQueueItem): {
    resolvedEndpoint: string;
    resolvedPayload: unknown;
    blocked: boolean;
    blockReason?: string;
  } {
    let endpoint = item.endpoint;
    let payload = item.payload;

    // Se o item depende de um ID temporário, verifica se já foi resolvido
    if (item.dependsOnTempId) {
      const realId = this.idMap.get(item.dependsOnTempId);
      if (realId) {
        endpoint = endpoint.replaceAll(item.dependsOnTempId, realId);
      } else {
        // Verifica se a operação pai falhou definitivamente
        const parent = this.queue.find((q) => q.temporaryId === item.dependsOnTempId);
        if (parent && (parent.status === 'failed' || parent.status === 'conflict')) {
          // Pai em conflito também é terminal para o dependente: sem isso o
          // filho fica 'pending' bloqueado para sempre, invisível como falha.
          return {
            resolvedEndpoint: endpoint,
            resolvedPayload: payload,
            blocked: true,
            blockReason: 'Operação cancelada: a criação da entidade dependente falhou.',
          };
        }
        // Ainda está pendente ou não resolvido
        return {
          resolvedEndpoint: endpoint,
          resolvedPayload: payload,
          blocked: true,
          blockReason: 'Aguardando sincronização da entidade dependente.',
        };
      }
    }

    // Varre outros IDs mapeados conhecidos que possam estar no endpoint
    for (const [tempId, realId] of this.idMap.entries()) {
      if (endpoint.includes(tempId)) {
        endpoint = endpoint.replaceAll(tempId, realId);
      }
    }

    // Se o payload for um objeto, substitui referências a IDs temporários
    if (payload && typeof payload === 'object') {
      const serialized = JSON.stringify(payload);
      let replaced = serialized;
      for (const [tempId, realId] of this.idMap.entries()) {
        if (replaced.includes(tempId)) {
          replaced = replaced.replaceAll(tempId, realId);
        }
      }
      try {
        payload = JSON.parse(replaced);
      } catch {
        // Mantém payload original se parse falhar
      }
    }

    return {
      resolvedEndpoint: endpoint,
      resolvedPayload: payload,
      blocked: false,
    };
  }

  /**
   * Executa a sincronização completa da fila pendente contra o backend.
   */
  public async syncQueue(options: { respectBackoff?: boolean } = {}): Promise<SyncResult> {
    await this.ready;
  public async syncQueue(): Promise<SyncResult> {
    await this.whenReady();
    this.purgeExpiredAudioQueue();
    if (this.requireTenantScope && !this.tenantScope) {
      // Sem sessão vinculada, nada sai do aparelho (fail-closed).
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: this.getPendingCount(),
        errors: [],
      };
    }
    if (!this.isOnline()) {
      const pendingCount = this.getPendingCount();
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: pendingCount,
        errors: [],
      };
    }

    if (this.syncLock) {
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: this.getPendingCount(),
        errors: [],
      };
    }

    this.syncLock = true;
    let processed = 0;
    let succeeded = 0;
    let failed = 0;
    const errors: Array<{ id: string; error: string }> = [];

    const pendingItems = this.queue.filter(
      (item) => item.status === 'pending' || item.status === 'syncing',
    );

    this.emit({ type: 'sync_start', count: pendingItems.length });

    try {
      for (const item of pendingItems) {
        // Verifica se a conexão caiu no meio do processo
        if (!this.isOnline()) {
          break;
        }

        if (options.respectBackoff && item.nextRetryAt && item.nextRetryAt > Date.now()) {
          continue; // backoff vigente: não consome retry nem reenvia cedo
        }
        if (item.tenantScope !== this.tenantScope) {
          // Item de outro tenant/usuário (ou legado sem dono sob sessão com
          // escopo): quarentena — nunca enviar sob a sessão atual.
          errors.push({ id: item.id, error: 'Item em quarentena: escopo de tenant divergente.' });
        const itemScope = item.meta?.tenantScope;
        if (typeof itemScope === 'string' && itemScope !== this.tenantScope) {
          // Item de outra conta/tenant: nunca enviar sob a sessão atual.
          item.status = 'failed';
          item.lastError = 'Item de outro escopo de tenant/usuário; sincronização recusada.';
          failed++;
          errors.push({ id: item.id, error: item.lastError });
          this.emit({ type: 'item_failed', item, error: new Error(item.lastError) });
          continue;
        }

        const { resolvedEndpoint, resolvedPayload, blocked, blockReason } =
          this.resolveTemporaryIds(item);

        if (blocked) {
          if (blockReason?.includes('Operação cancelada')) {
            item.status = 'failed';
            item.lastError = blockReason;
            failed++;
            errors.push({ id: item.id, error: blockReason });
            this.emit({ type: 'item_failed', item, error: new Error(blockReason) });
          }
          continue;
        }

        item.status = 'syncing';
        processed++;

        try {
          // Garante chave estável mesmo para itens legados que escaparam do backfill
          // (ex.: fila injetada em testes/memória antes do load).
          if (!item.idempotencyKey) {
            item.idempotencyKey = generateIdempotencyKey();
          }
          const response = await this.apiClient.request({
            endpoint: resolvedEndpoint,
            method: item.method,
            body: resolvedPayload,
            headers: {
              [IDEMPOTENCY_HEADER_NAME]: item.idempotencyKey,
              ...(item.baseVersion ? { 'If-Match': item.baseVersion } : {}),
            },
          });

          item.status = 'synced';
          succeeded++;

          // Extrai o ID retornado caso tenha sido gerado no backend
          const realId = extractEntityId(response);
          if (item.temporaryId && realId) {
            this.idMap.set(item.temporaryId, realId);
            // Teto do mapa temp->real (LRU simples por ordem de inserção):
            // sem isso ele cresce para sempre no aparelho.
            while (this.idMap.size > 500) {
              const oldest = this.idMap.keys().next().value;
              if (oldest === undefined) break;
              this.idMap.delete(oldest);
            }
            void this.persistIdMap().catch(() => undefined);
          }

          this.emit({ type: 'item_synced', item, response });
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          item.lastError = error.message;

          if (isConflictError(error)) {
            // 409: edição concorrente no servidor. Preserva o item como
            // conflito visível/resolvível — não descarta nem sobrescreve.
            item.status = 'conflict';
            failed++;
            errors.push({ id: item.id, error: error.message });
            this.emit({ type: 'item_failed', item, error });
          } else if (isTransientNetworkError(error)) {
            item.retryCount++;
            if (item.retryCount >= item.maxRetries) {
              item.status = 'failed';
              failed++;
              errors.push({ id: item.id, error: error.message });
            } else {
              item.status = 'pending';
              item.nextRetryAt = Date.now() + computeBackoffMs(item.retryCount);
            }
            this.emit({ type: 'item_failed', item, error });
            // Erro de rede: interrompe lote para evitar consumir retries enquanto a conexão estiver instável
            break;
          } else {
            // Erro permanente da requisição (ex.: 400 Bad Request / 422 validação)
            item.status = 'failed';
            failed++;
            errors.push({ id: item.id, error: error.message });
            this.emit({ type: 'item_failed', item, error });
          }
        }
      }
    } finally {
      // Remove operações sincronizadas com sucesso da fila ativa
      this.queue = this.queue.filter((item) => item.status !== 'synced');
      void this.persistQueue().catch(() => undefined);
      this.syncLock = false;
    }

    const remaining = this.getPendingCount();
    const result: SyncResult = {
      processed,
      succeeded,
      failed,
      remaining,
      errors,
    };

    this.emit({ type: 'sync_completed', result });
    return result;
  }

  /**
   * Alias de conveniência para syncQueue()
   */
  public async sync(options: { respectBackoff?: boolean } = {}): Promise<SyncResult> {
    return this.syncQueue(options);
  }

  /**
   * Reinicia itens que falharam de volta para 'pending' e reexecuta sincronização.
   */
  public async retryFailed(): Promise<SyncResult> {
    await this.whenReady();
    for (const item of this.queue) {
      if (item.status === 'failed') {
        item.status = 'pending';
        item.retryCount = 0;
        item.lastError = undefined;
        item.nextRetryAt = undefined;
      }
    }
    await this.persistQueue();
    return this.syncQueue();
  }

  /**
   * Limpa todas as operações e mapeamentos da fila offline.
   */
  public async clearQueue(): Promise<void> {
    await this.whenReady();
    this.queue = [];
    this.idMap.clear();
    await this.persistChain;
    await this.storage.removeItem(this.storageKey);
    await this.storage.removeItem(this.idMapKey);
    await Promise.all([
      this.storage.removeItem(this.storageKey),
      this.storage.removeItem(this.idMapKey),
    ]);
    this.emit({ type: 'queue_cleared' });
  }

  /**
   * Retorna cópia da fila inteira.
   */
  public getQueue(): OfflineQueueItem[] {
    return [...this.queue];
  }

  /**
   * Retorna itens com status 'pending'.
   */
  public getPendingItems(): OfflineQueueItem[] {
    return this.queue.filter((item) => item.status === 'pending');
  }

  /**
   * Retorna itens com status 'failed'.
   */
  public getFailedItems(): OfflineQueueItem[] {
    return this.queue.filter((item) => item.status === 'failed');
  }

  public getConflictItems(): OfflineQueueItem[] {
    return this.queue.filter((item) => item.status === 'conflict');
  }

  /** Dead-letter local: itens failed/conflict aguardando decisão humana. */
  public getDeadLetterItems(): OfflineQueueItem[] {
    return this.queue.filter((item) => item.status === 'failed' || item.status === 'conflict');
  }

  /**
   * Expurga itens failed mais velhos que maxAgeMs (retenção LGPD da fila):
   * payload com PII não fica cifrado no aparelho indefinidamente. Conflitos
   * NÃO são expurgados — exigem resolução explícita. Retorna qtd removida.
   */
  public async purgeExpiredFailed(maxAgeMs = 30 * 24 * 60 * 60 * 1000): Promise<number> {
    await this.ready;
    return this.purgeExpiredFailedInternal(maxAgeMs);
  }

  /** Núcleo do expurgo, sem aguardar `ready` (chamado dentro da cadeia dele). */
  private async purgeExpiredFailedInternal(
    maxAgeMs = 30 * 24 * 60 * 60 * 1000,
  ): Promise<number> {
    const cutoff = Date.now() - maxAgeMs;
    const before = this.queue.length;
    this.queue = this.queue.filter(
      (item) => !(item.status === 'failed' && item.timestamp < cutoff),
    );
    const removed = before - this.queue.length;
    if (removed > 0) await this.persistQueue();
    return removed;
  }

  /** Reenfileira um item em conflito após resolução explícita do usuário. */
  public async resolveConflict(id: string): Promise<SyncResult> {
    await this.ready;
    const item = this.queue.find((q) => q.id === id && q.status === 'conflict');
    if (item) {
      item.status = 'pending';
      item.retryCount = 0;
      item.lastError = undefined;
      await this.persistQueue();
    }
    return this.syncQueue();
  }

  /**
   * Retorna quantidade de itens pendentes de envio.
   */
  public getPendingCount(): number {
    return this.queue.filter((item) => item.status === 'pending' || item.status === 'syncing')
      .length;
  }

  /**
   * Retorna estatísticas agregadas de sincronização.
   */
  public getStats(): OfflineSyncStats {
    return {
      total: this.queue.length,
      pending: this.queue.filter((i) => i.status === 'pending').length,
      syncing: this.queue.filter((i) => i.status === 'syncing').length,
      failed: this.queue.filter((i) => i.status === 'failed').length,
      conflict: this.queue.filter((i) => i.status === 'conflict').length,
      isOnline: this.isOnline(),
    };
  }

  /**
   * Registra listener para eventos do ciclo de vida de sincronização.
   */
  public subscribe(listener: SyncEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Libera recursos e listeners associados.
   */
  public destroy(): void {
    if (this.unsubscribeNetwork) {
      this.unsubscribeNetwork();
    }
    this.networkProvider.destroy();
    this.listeners.clear();
  }
}

/**
 * Instância singleton exportada para uso geral na aplicação.
 */
export const offlineSyncService = new OfflineSyncService({ requireTenantScope: true });
