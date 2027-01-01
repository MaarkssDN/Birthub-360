/**
 * offlineSync.service.ts
 *
 * Gerenciador de sincronização offline-first para o app Android/Capacitor e PWA.
 * Responsável por enfileirar operações de criação e atualização de leads e notas
 * em ambiente offline, persistir de forma segura no dispositivo e conciliar
 * com a API do backend assim que a conectividade for restabelecida.
 */

import { api } from '../../lib/api.js';
import { createDefaultOfflineStorage } from './services/encryptedOfflineStorage.service.js';
import type { StorageAdapter } from './services/offlineStorageAdapter.js';
import { offlineScopeGuard } from './offlineScopeGuard.js';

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
  consentMethod?: string;
  textVersion?: string;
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
  /**
   * Dono (userId) da sessão que enfileirou o item (ID223/Sasha 88). Sync sob
   * sessão de outro dono NÃO envia o item (quarentena fail-closed); item
   * legado sem dono também não sai sob sessão identificada.
   */
  ownerId?: string;
  /** Escopo (tenant:usuário) que enfileirou; item de outro escopo nunca é enviado. */
  tenantScope?: string;
  meta?: Record<string, unknown>;
}

/**
 * Resolução explícita de um item em conflito (409). O reenvio só é permitido
 * com versão/ETag da entidade no servidor (precondição If-Match /
 * X-Entity-Version): sem isso o item permanece em `conflict`, visível e
 * preservado — nunca reenviado automaticamente nem descartado.
 */
export interface ConflictResolution {
  /** Versão atual da entidade no servidor, enviada como X-Entity-Version. */
  version?: string;
  /** ETag atual da entidade no servidor, enviado como If-Match. */
  etag?: string;
  /** Payload mesclado decidido explicitamente (merge manual), se houver. */
  payload?: unknown;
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
  storageKey?: string;
  idMapKey?: string;
  /**
   * Escopo de tenant/conta do dispositivo. Quando informado sem `storageKey`/`idMapKey`
   * explícitos, os nomes de storage padrão são namespacados por tenant
   * (`<chave>:<tenantId>`), impedindo que a fila pendente de uma organização seja
   * reenviada sob a sessão de outra conta no mesmo aparelho.
   */
  tenantId?: string;
}

const DEFAULT_STORAGE_KEY = 'birthhub_offline_sync_queue_v1';
const DEFAULT_ID_MAP_KEY = 'birthhub_offline_id_mappings_v1';
const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /authorization/i,
  /apiKey/i,
  /creditCard/i,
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
  for (const v of [
    e.status,
    e.statusCode,
    (e.response as Record<string, unknown> | undefined)?.status,
  ]) {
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
  private storageKey: string;
  private idMapKey: string;
  private tenantScope: string | undefined;
  private readonly explicitKeys: boolean;
  private persistChain: Promise<void> = Promise.resolve();
  /**
   * Geração do escopo: incrementada a cada troca/suspensão. Operações em voo
   * capturam a geração ao começar e, se ela mudar, não mutam fila/idMap do
   * novo escopo (retorno tardio nunca atinge o armazenamento de outra conta).
   */
  private scopeGeneration = 0;
  /** Serializa chamadas concorrentes de setTenantScope (última chamada vence). */
  private scopeChain: Promise<void> = Promise.resolve();
  /**
   * Suspenso = sessão pendente/sem organização/deslogada (setTenantScope(null)
   * ou suspendSync no logout): não enfileira nem sincroniza. Distinto de
   * "não ligado" (construção sem tenant, fila legada global em quarentena
   * assim que um escopo é ligado).
   */
  private suspended = false;
  /** Escopos já ligados nesta instância (fallback do expurgo sem listKeys). */
  private knownScopes = new Set<string>();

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
    // Isolamento multi-tenant: com tenantId e sem chaves explícitas, o storage da
    // fila é namespacado por tenant — mutações pendentes de uma conta nunca são
    // reenviadas sob a sessão de outra conta no mesmo dispositivo.
    this.tenantScope = options.tenantId;
    if (options.tenantId) this.knownScopes.add(options.tenantId);
    this.explicitKeys = Boolean(options.storageKey || options.idMapKey);
    const tenantSuffix = options.tenantId ? `:${options.tenantId}` : '';
    this.storageKey = options.storageKey || `${DEFAULT_STORAGE_KEY}${tenantSuffix}`;
    this.idMapKey = options.idMapKey || `${DEFAULT_ID_MAP_KEY}${tenantSuffix}`;

    this.networkProvider = new NetworkStatusProvider();
    this.ready = this.loadFromStorage().then(() => {
      this.emit({ type: 'queue_loaded', pendingCount: this.getPendingCount() });
    });

    this.unsubscribeNetwork = this.networkProvider.subscribe((online) => {
      this.emit({
        type: 'network_change',
        status: online ? 'online' : 'offline',
      });
      if (online && this.autoSync) {
        void this.sync();
      }
    });
  }

  /**
   * Carrega fila e mapeamentos de IDs a partir do armazenamento local seguro.
   */
  private async loadFromStorage(
    storageKey: string = this.storageKey,
    idMapKey: string = this.idMapKey,
    generation: number = this.scopeGeneration,
  ): Promise<void> {
    // Chaves e geração capturadas na chamada: se o escopo trocar durante a
    // leitura assíncrona, o resultado obsoleto é descartado em vez de
    // sobrescrever a fila do novo escopo.
    let loadedQueue: OfflineQueueItem[] = [];
    let backfilled = false;
    try {
      const rawQueue = await this.storage.getItem(storageKey);
      if (rawQueue && typeof rawQueue === 'string') {
        const parsed = JSON.parse(rawQueue);
        if (Array.isArray(parsed)) {
          // Backfill: itens enfileirados antes do versionamento de idempotencyKey
          // recebem uma chave estável agora, para que retries de filas legadas
          // também sejam deduplicados no servidor. A chave só é usada após
          // persistência confirmada (gate no syncQueue, antes do envio).
          for (const legacy of parsed) {
            if (legacy && typeof legacy === 'object' && !legacy.idempotencyKey) {
              legacy.idempotencyKey = generateIdempotencyKey();
              backfilled = true;
            }
          }
          loadedQueue = parsed;
        }
      }
    } catch (err) {
      console.warn(
        '[OfflineSync] Falha ao recuperar fila do storage local, reinicializando vazia:',
        err,
      );
      loadedQueue = [];
    }

    let loadedMap = new Map<string, string>();
    try {
      const rawMap = await this.storage.getItem(idMapKey);
      if (rawMap && typeof rawMap === 'string') {
        const parsed = JSON.parse(rawMap);
        if (parsed && typeof parsed === 'object') {
          loadedMap = new Map(Object.entries(parsed));
        }
      }
    } catch {
      loadedMap = new Map();
    }

    if (generation !== this.scopeGeneration) return;
    this.queue = loadedQueue;
    this.idMap = loadedMap;
    if (backfilled) {
      // Persiste o backfill na chave capturada; se falhar, o gate de
      // persistência antes do envio impede o uso de chave não durável.
      await this.persistQueue(storageKey, JSON.stringify(loadedQueue)).catch((err) => {
        console.warn('[OfflineSync] Falha ao persistir backfill de idempotencyKey:', err);
      });
    }
  }

  /**
   * Persiste fila de operações no armazenamento local. Chave e snapshot são
   * capturados na chamada: uma escrita enfileirada antes de uma troca de
   * escopo nunca grava a fila nova na chave antiga (nem vice-versa).
   */
  private persistQueue(
    storageKey: string = this.storageKey,
    snapshot: string = JSON.stringify(this.queue),
  ): Promise<void> {
    // Serializa escritas (sem sobrescrita fora de ordem) e PROPAGA falha:
    // quem enfileira só recebe sucesso se o item estiver persistido de verdade.
    const run = this.persistChain.then(async () => {
      await this.storage.setItem(storageKey, snapshot);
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
    // Serializado: trocas concorrentes (login/logout/troca de tenant em
    // sequência rápida) aplicam uma de cada vez, na ordem das chamadas; a
    // última é a vigente e nenhuma escrita antiga atinge o novo escopo.
    const run = this.scopeChain.then(() => this.applyTenantScope(scope));
    this.scopeChain = run.catch(() => undefined);
    return run;
  }

  private async applyTenantScope(scope: string | null): Promise<void> {
    const next = scope ?? undefined;
    if (next === this.tenantScope) {
      // Mesmo escopo: só atualiza o estado de suspensão (null suspende,
      // escopo válido retoma) sem recarregar nem perder a fila em memória.
      this.suspended = next === undefined;
      if (this.suspended) this.scopeGeneration++;
      await this.ready;
      return;
    }
    await this.ready;
    await this.persistChain;
    this.scopeGeneration++;
    const generation = this.scopeGeneration;
    this.tenantScope = next;
    if (next) this.knownScopes.add(next);
    this.suspended = next === undefined;
    if (!this.explicitKeys) {
      const suffix = next ? `:${next}` : '';
      this.storageKey = `${DEFAULT_STORAGE_KEY}${suffix}`;
      this.idMapKey = `${DEFAULT_ID_MAP_KEY}${suffix}`;
    }
    this.queue = [];
    this.idMap = new Map();
    this.ready = this.loadFromStorage(this.storageKey, this.idMapKey, generation);
    await this.ready;
    this.emit({ type: 'queue_loaded', pendingCount: this.getPendingCount() });
  }

  public getTenantScope(): string | undefined {
    return this.tenantScope;
  }

  /**
   * Suspende imediatamente enfileiramento e sincronização (início do logout),
   * invalidando operações em voo: um retorno tardio não muta fila/idMap.
   * Retomada só via setTenantScope com escopo válido da nova sessão.
   */
  public suspendSync(): void {
    this.suspended = true;
    this.scopeGeneration++;
  }

  public isSyncSuspended(): boolean {
    return this.suspended;
  }

  /**
   * Persiste mapeamento de IDs temporários no armazenamento local.
   * Chave e snapshot capturados na chamada (ver persistQueue).
   */
  private persistIdMap(
    idMapKey: string = this.idMapKey,
    snapshot: string = JSON.stringify(Object.fromEntries(this.idMap.entries())),
  ): Promise<void> {
    const run = this.persistChain.then(async () => {
      await this.storage.setItem(idMapKey, snapshot);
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
    meta?: Record<string, unknown>;
  }): Promise<OfflineQueueItem<T>> {
    await this.ready;
    if (offlineScopeGuard.isInvalidated() || this.suspended) {
      // Sessão pendente/deslogada/em transição (ID223) ou sem organização
      // confirmada: não enfileirar sem dono/escopo (item sem escopo cairia
      // em quarentena permanente ao ligar uma conta).
      throw new Error(
        'Fila offline suspensa (fechada): sessão em transição, encerrada ou sem organização confirmada. Operação não enfileirada.',
      );
    }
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
      ownerId: offlineScopeGuard.currentOwner() ?? undefined,
      tenantScope: this.tenantScope,
      meta: params.meta,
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
      void this.syncQueue();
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
  ): Promise<OfflineQueueItem> {
    await this.ready;
    const isTemp = leadId.startsWith('temp_') || this.queue.some((q) => q.temporaryId === leadId);

    return this.enqueue({
      type: 'UPDATE_LEAD',
      endpoint: `/api/leads/${leadId}`,
      method: 'PUT',
      payload: leadData,
      dependsOnTempId: isTemp ? leadId : undefined,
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
    await this.ready;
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
    await this.ready;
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
        if (parent && parent.status === 'failed') {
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
  public async syncQueue(): Promise<SyncResult> {
    await this.ready;
    if (offlineScopeGuard.isInvalidated() || this.suspended) {
      // Sessão pendente/deslogada/em transição (ID223) ou sem organização
      // confirmada: transporte fechado. Erro explícito (não indistinguível
      // de offline) para a UI/observabilidade saberem que foi a guarda.
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: this.getPendingCount(),
        errors: [{ id: 'sync', error: 'Sincronização suspensa: sessão sem escopo confirmado.' }],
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
    // Escopo/geração/chaves capturados: troca de tenant ou logout durante o
    // lote invalida a geração e o retorno tardio não muta o novo escopo.
    const generation = this.scopeGeneration;
    const storageKey = this.storageKey;
    const idMapKey = this.idMapKey;
    const scopeChanged = () => generation !== this.scopeGeneration || this.suspended;

    const pendingItems = this.queue.filter(
      (item) => item.status === 'pending' || item.status === 'syncing',
    );

    this.emit({ type: 'sync_start', count: pendingItems.length });

    try {
      for (const item of pendingItems) {
        // Logout/transição de sessão ou troca de escopo no meio do sync:
        // nenhum item novo sai sob sessão encerrada; o já enviado não é
        // recolhível. Isolamento entre contas (ID223/Sasha 88): item de
        // outro dono — ou legado sem dono — nunca sai sob a sessão vigente;
        // fica em quarentena (não é enviado nem apagado). O vínculo de
        // tenantScope logo abaixo cobre também troca de organização do
        // mesmo usuário.
        if (offlineScopeGuard.isInvalidated()) {
          break;
        }
        const sessionOwner = offlineScopeGuard.currentOwner();
        if (sessionOwner && item.ownerId !== sessionOwner) {
          continue;
        }
        // Verifica se a conexão caiu ou o escopo mudou no meio do processo
        if (!this.isOnline() || scopeChanged()) {
          break;
        }

        if (item.tenantScope !== this.tenantScope) {
          // Item de outro tenant/usuário (ou legado sem dono sob sessão com
          // escopo): quarentena — nunca enviar sob a sessão atual.
          errors.push({ id: item.id, error: 'Item em quarentena: escopo de tenant divergente.' });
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

        // Garante chave estável mesmo para itens legados que escaparam do
        // backfill e PERSISTE fila+chave antes do primeiro envio: replay
        // após falha/recarga reusa a mesma idempotencyKey (deduplicação no
        // servidor por organização da sessão + header). Sem persistência
        // confirmada, nada é enviado.
        if (!item.idempotencyKey) {
          item.idempotencyKey = generateIdempotencyKey();
        }
        item.status = 'syncing';
        processed++;
        try {
          await this.persistQueue(storageKey);
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          item.status = 'pending';
          item.lastError = `Persistência pré-envio falhou: ${error.message}`;
          failed++;
          errors.push({ id: item.id, error: item.lastError });
          this.emit({ type: 'item_failed', item, error });
          break;
        }
        if (scopeChanged()) break;

        try {
          const headers: Record<string, string> = {
            [IDEMPOTENCY_HEADER_NAME]: item.idempotencyKey,
          };
          // Precondições de resolução de conflito, quando decididas.
          const ifMatch = item.meta?.ifMatch;
          const entityVersion = item.meta?.entityVersion;
          if (typeof ifMatch === 'string' && ifMatch) headers['If-Match'] = ifMatch;
          if (typeof entityVersion === 'string' && entityVersion) {
            headers['X-Entity-Version'] = entityVersion;
          }
          const response = await this.apiClient.request({
            endpoint: resolvedEndpoint,
            method: item.method,
            body: resolvedPayload,
            headers,
          });

          if (scopeChanged()) {
            // Logout/troca de tenant durante a requisição: o item segue
            // persistido como 'syncing' no escopo anterior e será
            // reenviado com a mesma idempotencyKey ao voltar a ele.
            errors.push({
              id: item.id,
              error: 'Escopo alterado durante a sincronização; item preservado no escopo anterior.',
            });
            break;
          }

          // Confirmação local vinculada e durável ANTES de anunciar sucesso:
          // persiste idMap e depois a remoção da fila. Se qualquer escrita
          // falhar, o item volta a 'pending' com a mesma chave (replay
          // deduplicável), o lote para e nenhum sucesso falso é emitido.
          const realId = extractEntityId(response);
          const previousMappedId =
            item.temporaryId && realId ? this.idMap.get(item.temporaryId) : undefined;
          try {
            if (item.temporaryId && realId) {
              this.idMap.set(item.temporaryId, realId);
              await this.persistIdMap(idMapKey);
            }
            this.queue = this.queue.filter((q) => q.id !== item.id);
            await this.persistQueue(storageKey);
          } catch (err) {
            const error = err instanceof Error ? err : new Error(String(err));
            if (item.temporaryId && realId) {
              if (previousMappedId === undefined) this.idMap.delete(item.temporaryId);
              else this.idMap.set(item.temporaryId, previousMappedId);
            }
            item.status = 'pending';
            item.lastError = `Confirmação local não persistida: ${error.message}`;
            if (!this.queue.some((q) => q.id === item.id)) this.queue.push(item);
            failed++;
            errors.push({ id: item.id, error: item.lastError });
            this.emit({ type: 'item_failed', item, error });
            break;
          }

          item.status = 'synced';
          succeeded++;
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

      // Persiste transições de status do lote (failed/conflict/pending) na
      // chave capturada, aguardando e reportando falha — nunca engolida.
      if (!scopeChanged()) {
        try {
          await this.persistQueue(storageKey);
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          errors.push({ id: 'sync', error: `Persistência final da fila falhou: ${error.message}` });
        }
      }
    } finally {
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
  public async sync(): Promise<SyncResult> {
    return this.syncQueue();
  }

  /**
   * Reinicia itens que falharam de volta para 'pending' e reexecuta sincronização.
   */
  public async retryFailed(): Promise<SyncResult> {
    await this.ready;
    if (offlineScopeGuard.isInvalidated() || this.suspended) {
      // Sem sessão/escopo confirmado nada muta (nem failed→pending).
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: this.getPendingCount(),
        errors: [{ id: 'sync', error: 'Sincronização suspensa: sessão sem escopo confirmado.' }],
      };
    }
    for (const item of this.queue) {
      if (item.status === 'failed') {
        item.status = 'pending';
        item.retryCount = 0;
        item.lastError = undefined;
      }
    }
    await this.persistQueue();
    return this.syncQueue();
  }

  /**
   * Expurgo da fila offline (EXP-03 + ID223 + tenant):
   * - Sessão ativa identificada (guarda liberada com dono): remove somente
   *   os itens do dono vigente na fila corrente; itens em quarentena de
   *   outro dono/escopo e filas de outros escopos são preservados.
   * - Guarda invalidada (logout/transição): expurgo TOTAL determinístico —
   *   fila e idMap da chave global legada e de TODOS os escopos
   *   namespacados, independente de o efeito de sessão já ter rodado
   *   setTenantScope(null) antes do finally do logout. Enumera as chaves
   *   no adapter (listKeys) e soma os escopos conhecidos em memória como
   *   fallback para adaptadores sem enumeração. Quarentena impede envio,
   *   mas não é expurgo PII/LGPD: resíduo de outra conta não fica no aparelho.
   */
  public async clearQueue(): Promise<void> {
    const generation = offlineScopeGuard.currentToken();
    await this.ready;
    // Expurgo tardio da sessão anterior não pode apagar a fila da sessão
    // nova (ID223/Sasha 88): se a guarda já foi liberada para outra sessão
    // enquanto o expurgo aguardava, aborta — itens do dono anterior ficam
    // em quarentena pelo vínculo de dono/escopo no sync, sem vazar nem sumir.
    if (offlineScopeGuard.currentToken() !== generation && !offlineScopeGuard.isInvalidated()) {
      return;
    }
    const sessionOwner = offlineScopeGuard.currentOwner();
    if (!offlineScopeGuard.isInvalidated() && sessionOwner) {
      this.queue = this.queue.filter((item) => item.ownerId !== sessionOwner);
      await this.persistQueue();
      this.emit({ type: 'queue_cleared' });
      return;
    }
    // Invalida operações em voo. Aguarda a cadeia de escrita: persist em
    // voo não ressuscita a fila após o expurgo.
    this.scopeGeneration++;
    const keys = new Set<string>([this.storageKey, this.idMapKey]);
    if (!this.explicitKeys) {
      keys.add(DEFAULT_STORAGE_KEY);
      keys.add(DEFAULT_ID_MAP_KEY);
      for (const scope of this.knownScopes) {
        keys.add(`${DEFAULT_STORAGE_KEY}:${scope}`);
        keys.add(`${DEFAULT_ID_MAP_KEY}:${scope}`);
      }
      if (this.storage.listKeys) {
        // Prefixo exato (global ou global:escopo): nunca apaga chaves
        // vizinhas tipo `_v1_backup`/`_v10`. Falha de enumeração não aborta
        // o expurgo: valem os escopos conhecidos em memória.
        for (const prefix of [DEFAULT_STORAGE_KEY, DEFAULT_ID_MAP_KEY]) {
          try {
            for (const key of await this.storage.listKeys(prefix)) {
              if (key === prefix || key.startsWith(`${prefix}:`)) keys.add(key);
            }
          } catch {
            // Enumeração indisponível: fallback knownScopes acima.
          }
        }
      }
    }
    await this.persistChain;
    // Recheca o token após os awaits: login novo completo durante o
    // expurgo (adapter assíncrono) não pode ter a fila nova apagada.
    if (offlineScopeGuard.currentToken() !== generation && !offlineScopeGuard.isInvalidated()) {
      return;
    }
    // Expurgo invocado já sob sessão ativa identificada (ressalva Bianca
    // 106): remove só itens do dono vigente; itens de outro dono/legado em
    // quarentena e o idMap não são apagados por esta sessão. Expurgo total
    // continua sendo o do logout, com a guarda invalidada.
    const sessionOwner = offlineScopeGuard.currentOwner();
    if (sessionOwner) {
      this.queue = this.queue.filter((item) => item.ownerId !== sessionOwner);
      await this.persistQueue();
      this.emit({ type: 'queue_cleared' });
      return;
    }
    this.queue = [];
    this.idMap.clear();
    for (const key of keys) {
      if (offlineScopeGuard.currentToken() !== generation && !offlineScopeGuard.isInvalidated()) {
        return;
      }
      await this.storage.removeItem(key);
    }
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

  /**
   * Reenfileira um item em conflito somente após resolução explícita com
   * versão/ETag da entidade no servidor (precondição enviada no reenvio).
   * Sem versão/ETag, o conflito é preservado e nada é reenviado — sem
   * sobrescrever update concorrente nem duplicar create.
   */
  public async resolveConflict(id: string, resolution?: ConflictResolution): Promise<SyncResult> {
    await this.ready;
    if (offlineScopeGuard.isInvalidated() || this.suspended) {
      // Sem sessão/escopo confirmado nada muta: conflito segue preservado e
      // nenhuma precondição é gravada para envio futuro sem nova resolução.
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: this.getPendingCount(),
        errors: [{ id: 'sync', error: 'Sincronização suspensa: sessão sem escopo confirmado.' }],
      };
    }
    const item = this.queue.find((q) => q.id === id && q.status === 'conflict');
    if (!item) {
      return {
        processed: 0,
        succeeded: 0,
        failed: 0,
        remaining: this.getPendingCount(),
        errors: [],
      };
    }
    if (!resolution?.version && !resolution?.etag) {
      return {
        processed: 0,
        succeeded: 0,
        failed: 1,
        remaining: this.getPendingCount(),
        errors: [
          {
            id: item.id,
            error:
              'Conflito preservado: resolução exige versão/ETag atual da entidade no servidor.',
          },
        ],
      };
    }
    if (resolution.payload !== undefined) {
      item.payload = sanitizePayload(resolution.payload);
    }
    // Precondições são substituídas, não acumuladas: resolver só com
    // version não pode reter um If-Match velho de resolução anterior.
    const restMeta = { ...(item.meta ?? {}) };
    delete restMeta.ifMatch;
    delete restMeta.entityVersion;
    item.meta = {
      ...restMeta,
      ...(resolution.etag ? { ifMatch: resolution.etag } : {}),
      ...(resolution.version ? { entityVersion: resolution.version } : {}),
      conflictResolvedAt: Date.now(),
    };
    item.status = 'pending';
    item.retryCount = 0;
    item.lastError = undefined;
    await this.persistQueue();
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
export const offlineSyncService = new OfflineSyncService();
