// src/lib/security/auditSanitizer.ts
//
// Sanitizador de payload para `AuditLog.details` (V-01, ONDA-029-T03).
//
// `AuditService.log` serializa beforeState/afterState (dumps de modelo Prisma:
// Contact.name/birthDate/observations/customFields, Lead, Company/CNPJ etc.)
// em JSON Text sem TTL. Este módulo é o choke point: aplica, de forma
// irreversível e sem quebrar a estrutura JSON:
//   1. redação de chaves sensíveis (credenciais — password|token|secret|...);
//   2. máscara de PII em valores string via maskPiiInText (CPF/CNPJ/e-mail/
//      telefone → [*_OCULTO]).
//
// Mantido em módulo próprio (sem dependência de logger.ts) para evitar ciclo
// de import — mesmo motivo de piiMask.ts.

import { maskPiiInText } from './piiMask.js';

/**
 * Chaves de credencial/segredo — o VALOR inteiro vira '[REDACTED]' (não apenas
 * mascarado), pois não tem utilidade forense e pode ser um segredo vivo.
 * Estilo alinhado ao SENSITIVE_KEY de src/lib/queue/deadLetter.ts, estendido
 * com credential|privateKey|session|bearer|appSecret|botToken etc.
 */
export const AUDIT_SENSITIVE_KEY =
  /(authorization|api[-_]?key|apikey|token|secret|password|passwd|webhook|cookie|credential|private[-_]?key|bearer|session[-_]?id|app[-_]?secret|bot[-_]?token)/i;

const MAX_DEPTH = 6;
const REDACTED = '[REDACTED]';
const TRUNCATED = '[TRUNCATED_DEPTH]';

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === 'string') return maskPiiInText(value);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return typeof value === 'bigint' ? value.toString() : value;
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) return '[BUFFER_OMITIDO]';
  if (depth >= MAX_DEPTH) return TRUNCATED;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    if (!isPlainObject(value)) {
      // Instâncias de classe (Prisma, SDKs): serializar via JSON round-trip
      // ANTES de sanitizar — senão JSON.stringify final emitiria os campos
      // enumeráveis (potencial PII) sem máscara. Falha de serialização
      // (circular, BigInt interno, toJSON quebrado) → placeholder, nunca vaza.
      try {
        return sanitizeValue(JSON.parse(JSON.stringify(value)) as unknown, depth + 1);
      } catch {
        return '[OBJETO_NAO_SERIALIZAVEL]';
      }
    }
    // Reconstrói o objeto: ciclos são cortados pelo limite de profundidade,
    // então a saída nunca contém referência circular.
    // Object.fromEntries define as chaves como propriedades próprias (sem acionar o
    // setter de __proto__), evitando remote property injection (CodeQL).
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        AUDIT_SENSITIVE_KEY.test(key) ? REDACTED : sanitizeValue(entry, depth + 1),
      ]),
    );
  }
  return String(value);
}

/**
 * Sanitiza recursivamente um payload de auditoria antes de JSON.stringify.
 * Preserva estrutura e campos não sensíveis; mascara PII em strings e
 * redacta valores de chaves de credencial. Uso: AuditService.log.
 */
export function sanitizeAuditPayload<T>(value: T): unknown {
  return sanitizeValue(value, 0);
}
