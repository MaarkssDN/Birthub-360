/**
 * Visão pública de acompanhamento (GET /status/:statusToken).
 *
 * Anti-PII por construção: a saída é montada campo a campo a partir de uma
 * allowlist de metadados — e-mail, detalhes da correção, contactId e
 * tenantId do registro interno NUNCA atravessam, mesmo se o objeto de
 * entrada ganhar campos novos no futuro (§27 minimização).
 */
import { assessSla, type SlaLevel } from './lifecycle.js';
import type { DsrRightType, DsrStatus } from './types.js';

export interface PublicDsrStatus {
  protocol: string;
  rightType: DsrRightType;
  status: DsrStatus;
  /** Prazo de resposta (art. 19), ISO 8601. */
  deadline: string;
  slaLevel: SlaLevel;
}

export function toPublicDsrStatus(input: {
  protocol: string;
  rightType: DsrRightType;
  status: DsrStatus;
  requestedAt: Date;
  now: Date;
  // Campos internos podem vir no objeto (email, details, contactId, tenantId…):
  // são ignorados de propósito — não declarar nem repassar.
  [internal: string]: unknown;
}): PublicDsrStatus {
  const sla = assessSla({
    status: input.status,
    requestedAt: input.requestedAt,
    now: input.now,
  });
  return {
    protocol: input.protocol,
    rightType: input.rightType,
    status: input.status,
    deadline: sla.deadline,
    slaLevel: sla.level,
  };
}
