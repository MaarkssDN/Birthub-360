import posthog from 'posthog-js';

// PEND-186 (Agente 88): PostHog não pode receber credenciais/PII em propriedades de
// eventos (autocapture, identify, logs). sanitize_properties roda em TODO evento antes
// do envio; chaves sensíveis são descartadas e strings passam por redação de padrões
// comuns (Bearer/JWT, CPF, params de URL sensíveis).
const SENSITIVE_PROPERTY_KEY =
  /pass(word)?|token|secret|authorization|cookie|credential|api_?key|session|cpf|credit_?card|card_?number|email|phone|address/i;

const JWT_OR_BEARER = /Bearer\s+\S+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const SENSITIVE_URL_PARAM =
  /([?&#](?:token|access_token|refresh_token|id_token|auth_token|auth|code|secret|api_?key|password|jwt|session|bearer|credential|credentials|signature|sig)=)[^&#]*/gi;

function scrubAnalyticsString(value: string): string {
  return value
    .replace(SENSITIVE_URL_PARAM, '$1[REDACTED]')
    .replace(JWT_OR_BEARER, '[REDACTED]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[REDACTED_CPF]')
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[REDACTED_CARD]');
}

function scrubAnalyticsValue(value: unknown): unknown {
  if (typeof value === 'string') return scrubAnalyticsString(value);
  if (Array.isArray(value)) return value.map(scrubAnalyticsValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_PROPERTY_KEY.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubAnalyticsValue(v);
      }
    }
    return out;
  }
  return value;
}

/** Exportado para teste unitário — assinatura compatível com `sanitize_properties` do posthog-js. */
export function sanitizePostHogProperties(
  properties: Record<string, unknown>,
): Record<string, unknown> {
  return scrubAnalyticsValue(properties) as Record<string, unknown>;
}

export function initPostHogClient() {
  if (typeof window !== 'undefined' && import.meta.env.VITE_POSTHOG_KEY) {
    posthog.init(import.meta.env.VITE_POSTHOG_KEY as string, {
      api_host: (import.meta.env.VITE_POSTHOG_HOST as string) || 'https://app.posthog.com',
      // PEND-186: perfis só são criados em identify() explícito — reduz PII de
      // autocapture anônimo (device id solto não vira person profile).
      person_profiles: 'identified_only',
      sanitize_properties: (properties) => sanitizePostHogProperties(properties),
      loaded: (ph) => {
        if (import.meta.env.DEV) ph.opt_out_capturing();
      },
    });
  }
}
