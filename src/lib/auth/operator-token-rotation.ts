import { timingSafeEqual } from 'node:crypto';

/**
 * DEM-20261211-012 (b) — núcleo da janela de rotação do PLATFORM_OPERATOR_TOKEN.
 *
 * Hoje só existe UM token aceito (src/shared/middlewares/requirePlatformOperator.ts): trocar o
 * segredo derruba na hora todo operador/scraper de /metrics que ainda usa o valor antigo, o que
 * desincentiva rotação. Este módulo define a regra pura de "dois tokens aceitos" (atual + anterior,
 * este último opcional e temporário) e o registro de uso SEM o token:
 *  - o log diz só QUAL slot casou (`current` | `previous`), nunca o valor nem prefixo/hash dele;
 *  - uso do slot `previous` sai como `warn`, para quem rotaciona saber quem ainda não migrou.
 *
 * A ligação no middleware (dono 22), no schema de env (dono 98, nova variável opcional
 * PLATFORM_OPERATOR_TOKEN_PREVIOUS) e no /metrics do worker (dono 20) é handoff — ver
 * .agents/handoffs/96-para-22-98-20-90-operator-token-rotacao-smtp-readiness.md.
 */

export type OperatorTokenSlot = 'current' | 'previous';

export interface OperatorTokenSet {
  current: string | undefined | null;
  previous?: string | undefined | null;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function usable(token: string | undefined | null): token is string {
  // FIX-AUTH-60: só espaços contava como token utilizável — um
  // PLATFORM_OPERATOR_TOKEN(_PREVIOUS) configurado só com espaços (ex.:
  // variável preenchida com espaços no painel/.env) era um segredo universal
  // e adivinhável: bastava mandar o mesmo número de espaços. Em branco é
  // "não configurado" (fail-closed), como o preprocess do token atual em
  // src/config/env.ts já trata; aqui a regra pura cobre também o slot
  // anterior e o candidato, sem aparar token legítimo com espaços internos.
  return typeof token === 'string' && token.trim().length > 0;
}

/**
 * Qual slot o candidato casa, ou `null`. Sem token ATUAL configurado nega tudo (fail-closed),
 * mesmo que exista um "anterior": a janela de rotação nunca vira o único segredo aceito.
 * Compara contra os dois slots sempre (sem atalho), para o tempo não revelar qual casou.
 */
export function matchOperatorToken(
  candidate: string | null | undefined,
  tokens: OperatorTokenSet,
): OperatorTokenSlot | null {
  // FIX-AUTH-78: conjunto fora da forma objeto (config parcial/
  // desserializada: null, string, array) lançava TypeError — 500 em vez
  // de negação fail-closed na superfície de operador. Sem conjunto válido
  // não há token atual configurado: nega tudo, sem lançar.
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return null;
  if (!usable(tokens.current) || !usable(candidate)) return null;
  const matchesCurrent = safeEqual(candidate, tokens.current);
  const previous =
    usable(tokens.previous) && tokens.previous !== tokens.current ? tokens.previous : null;
  const matchesPrevious = previous ? safeEqual(candidate, previous) : false;
  if (matchesCurrent) return 'current';
  if (matchesPrevious) return 'previous';
  return null;
}

export interface OperatorTokenUseLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

/** Registro por uso aceito. Só metadados; nunca o token. */
export function logOperatorTokenUse(
  log: OperatorTokenUseLogger,
  use: { slot: OperatorTokenSlot; route: string; ip?: string | null },
): void {
  // FIX-AUTH-78: registro é best-effort e nunca derruba o acesso já
  // autorizado — logger que lança (transporte quebrado), logger/uso
  // malformados ou slot desconhecido propagavam TypeError para o
  // middleware. Uso válido registra exatamente como antes.
  if (!use || typeof use !== 'object') return;
  if (use.slot !== 'current' && use.slot !== 'previous') return;
  const payload = {
    event: 'PLATFORM_OPERATOR_TOKEN_USED',
    slot: use.slot,
    route: typeof use.route === 'string' ? use.route : '',
    ...(typeof use.ip === 'string' && use.ip ? { ip: use.ip } : {}),
  };
  try {
    if (use.slot === 'previous') {
      log.warn(
        payload,
        'Acesso de operador com o token ANTERIOR (janela de rotação): migre este cliente para o token atual.',
      );
      return;
    }
    log.info(payload, 'Acesso de operador de plataforma autorizado.');
  } catch {
    // Sem canal alternativo seguro: não lançar é o comportamento prometido.
  }
}
