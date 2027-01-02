// Roteador único de sincronização Bitrix24 (59 Ruy, Squad 50).
//
// Problema que resolve: a mesma intenção (ex.: empurrar um lead, puxar por
// regra, ler para importar) podia entrar por caminhos paralelos — nativo,
// adapter do conector chamado direto, filas chamando serviço direto — sem
// lock comum, sem idempotência comum e com falha podendo sumir (ex.:
// getRecord do adapter devolve null em erro). Dois caminhos ao mesmo tempo
// = sync duplicado/concorrente no mesmo registro.
//
// Contrato:
// - Quem chama declara uma INTENÇÃO (rota + conexão + entidade). Só este
//   roteador executa, delegando à porta registrada para a rota (a
//   implementação canônica da tabela em routes.ts continua sendo dos donos).
// - Rota mutante exige `idempotencyKey`. Intenção repetida em voo (mesma
//   chave, ou mesma conexão+rota+entidade) é COALESCIDA: executa uma vez,
//   todos recebem o mesmo resultado marcado `coalesced: true`.
// - Execuções da mesma conexão+rota são SERIALIZADAS (fila por chave): o
//   tick, o botão manual e o webhook não rodam a mesma rota em paralelo na
//   mesma conexão. Conexões/rotas diferentes seguem em paralelo.
// - Falha NUNCA é silenciosa: porta que lança, rota sem porta, intenção
//   inválida e resultado parcial viram resultado tipado `failed`/`partial`
//   + aviso ao observer (métrica/log/alerta de quem integra). Parcial nunca
//   é promovido a sucesso — o veredito de completude é do C62/C63 (PR #1515),
//   aqui ele só é respeitado, não recalculado.
// - Sem segredo aqui: intenção carrega ids e payload de negócio, nunca
//   credencial; a porta resolve a credencial da conexão como já faz hoje.

import { getBitrixSyncRoute, isBitrixSyncRouteId, type BitrixSyncRouteId } from './routes.js';

export interface BitrixSyncIntent<TPayload = unknown> {
  route: BitrixSyncRouteId;
  organizationId: string;
  connectionId: string;
  /** Entidade alvo p/ coalescência/serialização fina (ex.: lead local, regra, 'deal:42'). */
  entityKey?: string;
  /** Obrigatória em rota mutante. Quem chama gera (ex.: id do job/evento). */
  idempotencyKey?: string;
  payload?: TPayload;
}

/** O que a porta (implementação canônica) devolve. `partial` = fez parte. */
export type BitrixSyncPortOutcome<TData = unknown> =
  | { status: 'success'; data?: TData }
  | { status: 'partial'; data?: TData; reason: string; resumable?: boolean };

export type BitrixSyncPort = (intent: BitrixSyncIntent) => Promise<BitrixSyncPortOutcome>;

export interface BitrixSyncObserver {
  onFailure?(event: BitrixSyncResult): void;
  onPartial?(event: BitrixSyncResult): void;
  onCoalesced?(event: { route: BitrixSyncRouteId; connectionId: string; entityKey?: string }): void;
}

export interface BitrixSyncResult<TData = unknown> {
  status: 'success' | 'partial' | 'failed';
  route: BitrixSyncRouteId;
  organizationId: string;
  connectionId: string;
  entityKey?: string;
  idempotencyKey?: string;
  /** true quando esta chamada reaproveitou uma execução idêntica em voo. */
  coalesced: boolean;
  data?: TData;
  /** Presente em partial/failed — motivo legível, sem segredo. */
  reason?: string;
  resumable?: boolean;
  startedAt: string;
  finishedAt: string;
}

export interface BitrixUnifiedSyncOptions {
  ports: Partial<Record<BitrixSyncRouteId, BitrixSyncPort>>;
  observer?: BitrixSyncObserver;
  now?: () => Date;
}

function requireNonEmpty(value: string | undefined, field: string): string {
  if (!value || !value.trim()) throw new Error(`Intenção de sync Bitrix sem ${field}.`);
  return value;
}

export class BitrixUnifiedSync {
  private readonly ports: Partial<Record<BitrixSyncRouteId, BitrixSyncPort>>;
  private readonly observer?: BitrixSyncObserver;
  private readonly now: () => Date;
  /** Execuções em voo por chave de coalescência. */
  private readonly inFlight = new Map<string, Promise<BitrixSyncResult>>();
  /** Cauda da fila por conexão+rota (serialização). */
  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(options: BitrixUnifiedSyncOptions) {
    this.ports = options.ports;
    this.observer = options.observer;
    this.now = options.now ?? (() => new Date());
  }

  async dispatch<TData = unknown>(intent: BitrixSyncIntent): Promise<BitrixSyncResult<TData>> {
    const startedAt = this.now().toISOString();
    // Validação explícita: intenção inválida é falha visível, não no-op.
    let route;
    try {
      if (!isBitrixSyncRouteId(intent.route)) throw new Error(`Rota de sync Bitrix desconhecida: ${String(intent.route)}`);
      route = getBitrixSyncRoute(intent.route);
      requireNonEmpty(intent.organizationId, 'organizationId');
      requireNonEmpty(intent.connectionId, 'connectionId');
      if (route.mutating) requireNonEmpty(intent.idempotencyKey, 'idempotencyKey (rota mutante)');
    } catch (error) {
      return this.finish<TData>(intent, startedAt, {
        status: 'failed',
        reason: error instanceof Error ? error.message : 'Intenção de sync inválida.',
      });
    }

    const coalesceKey = this.coalesceKey(intent);
    const existing = this.inFlight.get(coalesceKey);
    if (existing) {
      this.safeObserve(() =>
        this.observer?.onCoalesced?.({ route: intent.route, connectionId: intent.connectionId, entityKey: intent.entityKey }),
      );
      const shared = await existing;
      return { ...(shared as BitrixSyncResult<TData>), coalesced: true };
    }

    const run = this.enqueue(intent, () => this.execute<TData>(intent, startedAt));
    this.inFlight.set(coalesceKey, run as Promise<BitrixSyncResult>);
    try {
      return await run;
    } finally {
      if (this.inFlight.get(coalesceKey) === (run as Promise<BitrixSyncResult>)) this.inFlight.delete(coalesceKey);
    }
  }

  private coalesceKey(intent: BitrixSyncIntent): string {
    // Idempotência manda; sem ela (leitura), mesma entidade em voo coalesce.
    if (intent.idempotencyKey) return `idem:${intent.connectionId}:${intent.route}:${intent.idempotencyKey}`;
    return `ent:${intent.connectionId}:${intent.route}:${intent.entityKey ?? '*'}`;
  }

  private enqueue<T>(intent: BitrixSyncIntent, task: () => Promise<T>): Promise<T> {
    const queueKey = `${intent.connectionId}:${intent.route}`;
    const tail = this.tails.get(queueKey) ?? Promise.resolve();
    // A fila nunca trava por falha anterior: erro vira resultado, não rejeição.
    const next = tail.then(task, task);
    this.tails.set(
      queueKey,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  private async execute<TData>(intent: BitrixSyncIntent, startedAt: string): Promise<BitrixSyncResult<TData>> {
    const port = this.ports[intent.route];
    if (!port) {
      const route = getBitrixSyncRoute(intent.route);
      return this.finish<TData>(intent, startedAt, {
        status: 'failed',
        reason: `Rota ${intent.route} sem porta registrada — caminho único ainda não ligado a ${route.canonicalOwner}.`,
      });
    }
    try {
      const outcome = await port(intent);
      if (outcome.status === 'partial') {
        return this.finish<TData>(intent, startedAt, {
          status: 'partial',
          data: outcome.data as TData,
          reason: outcome.reason,
          resumable: outcome.resumable ?? false,
        });
      }
      return this.finish<TData>(intent, startedAt, { status: 'success', data: outcome.data as TData });
    } catch (error) {
      return this.finish<TData>(intent, startedAt, {
        status: 'failed',
        reason: error instanceof Error ? error.message : 'Falha desconhecida na porta de sync Bitrix.',
      });
    }
  }

  private finish<TData>(
    intent: BitrixSyncIntent,
    startedAt: string,
    outcome: { status: BitrixSyncResult['status']; data?: TData; reason?: string; resumable?: boolean },
  ): BitrixSyncResult<TData> {
    const result: BitrixSyncResult<TData> = {
      status: outcome.status,
      route: intent.route,
      organizationId: intent.organizationId,
      connectionId: intent.connectionId,
      entityKey: intent.entityKey,
      idempotencyKey: intent.idempotencyKey,
      coalesced: false,
      data: outcome.data,
      reason: outcome.reason,
      resumable: outcome.resumable,
      startedAt,
      finishedAt: this.now().toISOString(),
    };
    // Observer é telemetria: se ele falhar, o resultado continua de pé —
    // mas a falha do sync já está no resultado, nunca some.
    if (result.status === 'failed') this.safeObserve(() => this.observer?.onFailure?.(result as BitrixSyncResult));
    if (result.status === 'partial') this.safeObserve(() => this.observer?.onPartial?.(result as BitrixSyncResult));
    return result;
  }

  private safeObserve(fn: () => void): void {
    try {
      fn();
    } catch {
      // telemetria quebrada não pode derrubar nem mascarar o sync
    }
  }
}
