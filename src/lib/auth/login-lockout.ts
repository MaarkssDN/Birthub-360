/**
 * FIX-AUTH-12-20261217 (Nera 96) — resposta de conta bloqueada anti-enumeração.
 *
 * Antes, o lockout lançava mensagem/código próprios (`ACCOUNT_LOCKED`, HTTP 403):
 * quem testava um e-mail descobria que a conta existe E está bloqueada, diferente
 * de senha errada ou conta inexistente. Agora conta bloqueada responde exatamente
 * como o Better Auth responde a credencial inválida (sign-in/email): HTTP 401,
 * código `INVALID_EMAIL_OR_PASSWORD`, mensagem "Invalid email or password" —
 * status e corpo indistinguíveis nos três casos (bloqueada, senha errada,
 * inexistente). Trade-off de UX declarado: o titular bloqueado não recebe aviso
 * distinto; vê a mesma falha genérica e pode usar "esqueci minha senha".
 *
 * O não-recontar tentativa contra conta já bloqueada não depende mais de código
 * exposto ao cliente: o hook `after` relê `lockedUntil` no banco e só conta a
 * falha se a conta não estiver bloqueada (`shouldCountFailedLoginAttempt`).
 */

export const INVALID_LOGIN_ERROR_STATUS = 'UNAUTHORIZED' as const;
export const INVALID_LOGIN_ERROR_CODE = 'INVALID_EMAIL_OR_PASSWORD';
export const INVALID_LOGIN_ERROR_MESSAGE = 'Invalid email or password';

/** Corpo de erro idêntico ao de credencial inválida do Better Auth. */
export function invalidLoginErrorBody(): { message: string; code: string } {
  return { message: INVALID_LOGIN_ERROR_MESSAGE, code: INVALID_LOGIN_ERROR_CODE };
}

export function isAccountLocked(
  lockedUntil: Date | null | undefined,
  now: number = Date.now(),
): boolean {
  if (lockedUntil == null) return false;
  // FIX-AUTH-73: valor registrado fora da forma canônica `Date` (string ISO
  // ou epoch de adapter desserializado, objeto com `getTime` forjado) lançava
  // `TypeError` — um 500 distinto da resposta neutra anti-enumeração — ou,
  // com `getTime` forjado no passado, desligava o bloqueio. Só `Date` real
  // decide; o resto é bloqueio registrado malformado: fail-closed sem
  // lançar, até a gestão desbloquear (team.service), como a FIX-AUTH-57.
  if (!(lockedUntil instanceof Date)) return true;
  // FIX-AUTH-57: relógio/data inválidos desligavam o bloqueio em silêncio —
  // comparação com NaN é sempre falsa, então `now` NaN ou `lockedUntil`
  // inválido (`getTime()` NaN) fazia conta bloqueada parecer livre e reabria
  // a força bruta; `now` ±Infinity idem. Fail-closed: havendo `lockedUntil`
  // registrado e qualquer lado inválido, trata como bloqueada — sem lançar,
  // para preservar a resposta neutra anti-enumeração. Sem `lockedUntil`
  // registrado não há bloqueio a proteger e segue livre.
  const until = lockedUntil.getTime();
  if (!Number.isFinite(until) || !Number.isFinite(now)) return true;
  return until > now;
}

/**
 * Só conta a falha se a conta não estiver bloqueada no momento da leitura do
 * hook `after`: tentativa durante o bloqueio não re-incrementa o contador nem
 * empurra `lockedUntil`; a falha que atinge o limite conta normalmente (a
 * conta ainda não estava bloqueada quando ela aconteceu).
 */
export function shouldCountFailedLoginAttempt(input: {
  failed: boolean;
  lockedUntil: Date | null | undefined;
  now?: number;
}): boolean {
  // FIX-AUTH-86: envelope fora da forma objeto lançava TypeError no hook
  // `after` (500 distinto da resposta neutra anti-enumeração) e `failed`
  // truthy não-boolean ('false', [], {} de contexto parcial/desserializado)
  // contava como falha — sucesso malformado incrementava o contador e
  // podia bloquear a conta do titular. Só `failed === true` em envelope
  // objeto conta; o resto não conta, sem lançar. Forma canônica intacta.
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  return input.failed === true && !isAccountLocked(input.lockedUntil, input.now);
}
