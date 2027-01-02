/**
 * Guarda síncrona de escopo offline (ID223/EXP03).
 * Módulo mínimo, sem dependências, importável estaticamente pelo
 * AuthContext sem arrastar o subsistema mobile para o bundle inicial.
 * Token monotônico: cada transição de sessão invalida o token anterior
 * ANTES de qualquer import assíncrono; resoluções tardias com token velho
 * são descartadas e, enquanto invalidado, enqueue/sync ficam fechados
 * mesmo se o serviço ainda estiver no escopo anterior ou o import falhar.
 *
 * Multi-aba (ressalva ID223): logout/transição numa aba invalida a guarda
 * das outras via BroadcastChannel; sem suporte (WebView antigo), degrada
 * para o comportamento local anterior, sem quebrar.
 */
let token = 0;
let invalidated = true; // nasce fechada (fail-closed): só AuthContext libera com sessão autenticada
let ownerId: string | null = null; // dono (userId) da sessão que liberou o escopo

const CHANNEL_NAME = 'birthhub-offline-scope';
let channel: BroadcastChannel | null = null;
let channelTried = false;

function applyInvalidate(): number {
  token += 1;
  invalidated = true;
  ownerId = null;
  return token;
}

function ensureChannel(): BroadcastChannel | null {
  if (channelTried) return channel;
  channelTried = true;
  try {
    if (typeof BroadcastChannel === 'undefined') return null;
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent) => {
      if (event?.data?.type === 'invalidate') applyInvalidate();
    };
  } catch {
    channel = null;
  }
  return channel;
}

// Escuta desde o carregamento: aba que nunca invalidou também fecha no logout alheio.
ensureChannel();

export const offlineScopeGuard = {
  /** Invalida sincronamente, avisa as outras abas e devolve o novo token. */
  invalidate(): number {
    const current = applyInvalidate();
    try {
      ensureChannel()?.postMessage({ type: 'invalidate' });
    } catch {
      // Canal indisponível: invalidação local já vale.
    }
    return current;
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
