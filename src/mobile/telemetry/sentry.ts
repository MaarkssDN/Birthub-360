export interface MobileCrashEventPayload {
  message: string;
  stacktrace?: string;
  user?: {
    id?: string;
    email?: string;
    name?: string;
    cpf?: string;
  };
  extra?: Record<string, unknown>;
}

const EMAIL_PII_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const CPF_PII_REGEX = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const LEAD_NAME_PARAM_REGEX = /\b(?:leadName|patientName|clientName|nomePaciente)=([^&\s]+)/gi;
// Segredos que vazam em mensagem/stack de crash mobile: JWT, Bearer e
// parâmetros de credencial em URL/query — antes passavam intactos.
const JWT_REGEX = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const BEARER_REGEX = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const SECRET_PARAM_REGEX =
  /\b(?:access_token|refresh_token|token|api[_-]?key|password|senha|secret)=([^&\s]+)/gi;
const CNPJ_PII_REGEX = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;
const BR_PHONE_REGEX = /(?:\+55\s?)?(?:\(\d{2}\)\s?|\b\d{2}\s)9?\d{4}[-\s]\d{4}\b/g;

export function sanitizePiiFromCrashString(input: string): string {
  return input
    .replace(JWT_REGEX, '[TOKEN_REDACTED]')
    .replace(BEARER_REGEX, 'Bearer [TOKEN_REDACTED]')
    .replace(SECRET_PARAM_REGEX, (match) => `${match.split('=')[0]}=[SECRET_REDACTED]`)
    .replace(EMAIL_PII_REGEX, '[EMAIL_REDACTED]')
    .replace(CNPJ_PII_REGEX, '[CNPJ_REDACTED]')
    .replace(CPF_PII_REGEX, '[CPF_REDACTED]')
    .replace(BR_PHONE_REGEX, '[PHONE_REDACTED]')
    .replace(LEAD_NAME_PARAM_REGEX, 'leadName=[NAME_REDACTED]');
}

export function sanitizeSentryMobileCrashEvent(
  event: MobileCrashEventPayload,
): MobileCrashEventPayload {
  return {
    message: sanitizePiiFromCrashString(event.message),
    stacktrace: event.stacktrace ? sanitizePiiFromCrashString(event.stacktrace) : undefined,
    user: event.user
      ? {
          // id também pode ser e-mail/CPF dependendo do provedor de auth.
          id: event.user.id ? sanitizePiiFromCrashString(event.user.id) : undefined,
          email: undefined,
          name: undefined,
          cpf: undefined,
        }
      : undefined,
    extra: event.extra
      ? Object.fromEntries(
          Object.entries(event.extra).map(([k, v]) => [
            sanitizePiiFromCrashString(k),
            typeof v === 'string' ? sanitizePiiFromCrashString(v) : '[REDACTED_OBJECT]',
          ]),
        )
      : undefined,
  };
}
