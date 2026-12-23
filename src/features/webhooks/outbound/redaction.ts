/**
 * Redação para log/DLQ das entregas de saída (Lia 29, 5ª frente).
 *
 * Payload de webhook carrega dado de lead/chamada e, por bug do produtor, às
 * vezes segredo. Nada disso pode ir cru para log ou dead-letter consultável:
 * chaves sensíveis são mascaradas em qualquer profundidade, e-mail/telefone
 * viram forma parcial, strings longas são truncadas e estrutura circular não
 * derruba o caminho de erro. O objeto original nunca é mutado.
 */

const SENSITIVE_KEY =
  /(secret|token|password|passwd|authorization|api[-_]?key|credential|private[-_]?key|assinatura|signature)/i;
const EMAIL_KEY = /(e-?mail)/i;
const PHONE_KEY = /(phone|telefone|whatsapp|celular)/i;
const DOCUMENT_KEY = /(cpf|cnpj|documento|rg$)/i;

const DEFAULT_MAX_STRING = 256;
const DEFAULT_MAX_DEPTH = 6;

function maskEmail(value: string): string {
  const [local, domain] = value.split('@');
  if (!local || !domain) return '[redacted]';
  return `${local.slice(0, 1)}***@${domain}`;
}

function maskDigits(value: string): string {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 4 ? `***${digits.slice(-4)}` : '[redacted]';
}

function redactValue(value: unknown, key: string, depth: number, seen: WeakSet<object>): unknown {
  if (SENSITIVE_KEY.test(key)) return '[redacted]';
  if (typeof value === 'string') {
    if (EMAIL_KEY.test(key)) return maskEmail(value);
    if (PHONE_KEY.test(key) || DOCUMENT_KEY.test(key)) return maskDigits(value);
    return value.length > DEFAULT_MAX_STRING
      ? `${value.slice(0, DEFAULT_MAX_STRING)}…[truncated ${value.length - DEFAULT_MAX_STRING} chars]`
      : value;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth >= DEFAULT_MAX_DEPTH) return '[max-depth]';
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => redactValue(item, key, depth + 1, seen));
    const out: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
      out[childKey] = redactValue(childValue, childKey, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function redactOutboundPayloadForLog<T>(payload: T): unknown {
  return redactValue(payload, '', 0, new WeakSet());
}
