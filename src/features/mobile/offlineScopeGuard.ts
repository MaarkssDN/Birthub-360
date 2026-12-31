/**
 * Guarda síncrona de escopo offline (ID223/EXP03).
 * Módulo mínimo, sem dependências, importável estaticamente pelo
 * AuthContext sem arrastar o subsistema mobile para o bundle inicial.
 * Token monotônico: cada transição de sessão invalida o token anterior
 * ANTES de qualquer import assíncrono; resoluções tardias com token velho
 * são descartadas e, enquanto invalidado, enqueue/sync ficam fechados
 * mesmo se o serviço ainda estiver no escopo anterior ou o import falhar.
 */
let token = 0;
let invalidated = true; // nasce fechada (fail-closed): só AuthContext libera com sessão autenticada
let ownerId: string | null = null; // dono (userId) da sessão que liberou o escopo

export const offlineScopeGuard = {
  /** Invalida sincronamente e devolve o novo token monotônico. */
  invalidate(): number {
    token += 1;
    invalidated = true;
    ownerId = null;
    return token;
  },
  /** Libera somente se o token ainda for o vigente. */
  release(candidate: number, owner?: string | null): boolean {
    if (candidate !== token) return false;
    invalidated = false;
    ownerId = owner ?? null;
    return true;
  },
  /** Dono da sessão vigente; null fora de sessão autenticada identificada. */
  currentOwner(): string | null {
    return invalidated ? null : ownerId;
  },
  isInvalidated(): boolean {
    return invalidated;
  },
  currentToken(): number {
    return token;
  },
};
