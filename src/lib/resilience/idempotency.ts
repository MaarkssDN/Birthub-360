import { createHash } from 'node:crypto';

/**
 * Chave de idempotência determinística tenant:entidade:versão (Agente 24 — Ivo).
 *
 * JobId/Idempotency-Key montado à mão por cada produtor colide entre tenants
 * ou vaza separador (parte com ':' forja a chave de outro tenant). Aqui as
 * partes são validadas e a chave final é hash — estável entre processos,
 * sem identificador legível de tenant e impossível de forjar por separador.
 */

export interface IdempotencyKeyParts {
  organizationId: string;
  entity: string;
  entityId: string;
  /** Versão/estado da entidade; muda quando o efeito legítimo muda. */
  version: string | number;
  /** Operação, quando a mesma entidade tem efeitos distintos. */
  operation?: string;
}

function requirePart(name: string, value: string): string {
  const trimmed = value?.trim();
  if (!trimmed) throw new Error(`idempotencyKey: ${name} é obrigatório`);
  return trimmed;
}

export function idempotencyKey(parts: IdempotencyKeyParts): string {
  const organizationId = requirePart('organizationId', parts.organizationId);
  const entity = requirePart('entity', parts.entity);
  const entityId = requirePart('entityId', parts.entityId);
  const version = requirePart('version', String(parts.version));
  const operation = parts.operation?.trim() || 'default';
  // JSON com array evita ambiguidade de separador entre partes.
  const identity = JSON.stringify([organizationId, entity, entityId, version, operation]);
  return `idem_${createHash('sha256').update(identity).digest('hex')}`;
}
