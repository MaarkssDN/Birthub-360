/**
 * Assinatura de eventos do endpoint (Lia 29, despacho direto 16/12 12:57).
 *
 * envelope.ts só aceitava igualdade exata ou '*': endpoint que quer
 * "lead.*" precisava listar cada evento e quebrava quando um novo nascia —
 * ou assinava '*' e recebia dado que não pediu (excesso de exposição).
 * Padrão válido é fechado: '*', 'dominio.*' ou evento exato pontuado;
 * qualquer outra forma é recusada na configuração, não ignorada na entrega.
 */

const EVENT_NAME = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const DOMAIN_PATTERN = /^([a-z][a-z0-9_]*)\.\*$/;

export function isValidEventSubscription(pattern: unknown): boolean {
  return (
    typeof pattern === 'string' &&
    (pattern === '*' || DOMAIN_PATTERN.test(pattern) || EVENT_NAME.test(pattern))
  );
}

export function eventMatchesSubscription(eventType: string, pattern: string): boolean {
  if (!isValidEventSubscription(pattern) || !EVENT_NAME.test(eventType ?? '')) return false;
  if (pattern === '*') return true;
  const domain = DOMAIN_PATTERN.exec(pattern);
  if (domain) return eventType.startsWith(`${domain[1]}.`);
  return eventType === pattern;
}

/** Valida a lista inteira na configuração; padrão inválido lança nomeando o item. */
export function assertValidEventSubscriptions(patterns: readonly string[]): string[] {
  if (!Array.isArray(patterns) || patterns.length === 0) {
    throw new Error('Endpoint must subscribe to at least one event pattern');
  }
  const unique = [...new Set(patterns)];
  for (const pattern of unique) {
    if (!isValidEventSubscription(pattern)) {
      throw new Error(`Invalid event subscription pattern: ${String(pattern)}`);
    }
  }
  return unique;
}

export function eventMatchesAnySubscription(
  eventType: string,
  patterns: readonly string[],
): boolean {
  return (patterns ?? []).some((pattern) => eventMatchesSubscription(eventType, pattern));
}
