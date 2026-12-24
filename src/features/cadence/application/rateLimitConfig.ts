import {
  type CadenceRateLimitPolicy,
  cleanRateLimitCopyText,
  DEFAULT_RATE_LIMIT_POLICY,
} from '../domain/rateLimit.js';

/**
 * Política de rate limit de cadência configurável por env var — nunca hardcoded sem nome no ponto
 * de uso (requisito da auditoria transversal, Agente 17). Lida uma vez por chamada (custo
 * irrelevante, só 3 leituras de `process.env`); um valor ausente ou inválido (não numérico, <= 0)
 * cai silenciosamente no default documentado em `domain/rateLimit.ts` — nunca desliga o limite por
 * causa de uma env var malformada.
 *
 * - `CADENCE_RATE_LIMIT_MAX_TOUCHES_PER_CONTACT` (default 3)
 * - `CADENCE_RATE_LIMIT_CONTACT_WINDOW_HOURS` (default 24)
 * - `CADENCE_RATE_LIMIT_MAX_EMAIL_RECIPIENTS_PER_DOMAIN_PER_DAY` (default 20)
 * - `CADENCE_RATE_LIMIT_MIN_MINUTES_BETWEEN_CHANNEL_TOUCHES` (default 30)
 */
export function loadCadenceRateLimitPolicy(
  env: NodeJS.ProcessEnv = process.env,
): CadenceRateLimitPolicy {
  return {
    // Tetos duros: env absurda (ex.: 999999) desligaria o limite na prática ou travaria
    // toda cadência (espaçamento de anos) — fora do teto cai no default, nunca no valor cru.
    maxTouchesPerContactWindow: envPositiveInt(
      env.CADENCE_RATE_LIMIT_MAX_TOUCHES_PER_CONTACT,
      DEFAULT_RATE_LIMIT_POLICY.maxTouchesPerContactWindow,
      20,
    ),
    contactWindowHours: envPositiveInt(
      env.CADENCE_RATE_LIMIT_CONTACT_WINDOW_HOURS,
      DEFAULT_RATE_LIMIT_POLICY.contactWindowHours,
      24 * 7,
    ),
    maxEmailRecipientsPerDomainPerDay: envPositiveInt(
      env.CADENCE_RATE_LIMIT_MAX_EMAIL_RECIPIENTS_PER_DOMAIN_PER_DAY,
      DEFAULT_RATE_LIMIT_POLICY.maxEmailRecipientsPerDomainPerDay,
      200,
    ),
    minMinutesBetweenChannelTouches: envPositiveInt(
      env.CADENCE_RATE_LIMIT_MIN_MINUTES_BETWEEN_CHANNEL_TOUCHES,
      DEFAULT_RATE_LIMIT_POLICY.minMinutesBetweenChannelTouches,
      24 * 60,
    ),
  };
}

function envPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  // Dígito fullwidth/invisível de cópia casa o valor; só-invisível é ausente.
  const cleaned = cleanRateLimitCopyText(raw);
  if (!cleaned) return fallback;
  // Estrito: "3abc"/"3.5"/"-3" são malformados, não 3 — parseInt aceitaria o prefixo.
  if (!/^\d+$/.test(cleaned)) return fallback;
  const parsed = Number.parseInt(cleaned, 10);
  return parsed > 0 && parsed <= max ? parsed : fallback;
}
