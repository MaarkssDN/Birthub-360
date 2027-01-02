/**
 * N92 — Portal de direitos do titular (08 Dora).
 *
 * O canal público DSR já existe (`dsrRequest.{schema,service,routes}.ts`):
 * solicitação self-service, verificação por token, execução de
 * ACCESS/PORTABILITY/ERASURE/CONSENT_REVOCATION e auditoria sem PII.
 * Este módulo é a camada que faltava para o N92 fechar de verdade:
 *
 * 1. CORRECTION estruturada (hoje: texto livre → IN_PROGRESS manual do DPO);
 * 2. ciclo de vida + SLA (art. 19) como regra executável e testável;
 * 3. visão pública de status sem PII por construção.
 *
 * Domínio puro, sem dependência nova, sem acesso a banco/rede. Os valores
 * espelham os enums `DataSubjectRightType`/`DataSubjectRequestStatus`
 * (prisma/schema.prisma) — o contrato público é o próprio enum, sem tradução.
 */

export const DSR_RIGHT_TYPES = [
  'ACCESS',
  'PORTABILITY',
  'CORRECTION',
  'ERASURE',
  'CONSENT_REVOCATION',
  'SHARING_INFO',
] as const;
export type DsrRightType = (typeof DSR_RIGHT_TYPES)[number];

export const DSR_STATUSES = [
  'PENDING_VERIFICATION',
  'VERIFIED',
  'IN_PROGRESS',
  'COMPLETED',
  'REJECTED',
] as const;
export type DsrStatus = (typeof DSR_STATUSES)[number];

/** Prazo de resposta ao titular — LGPD art. 19 (15 dias). */
export const DSR_SLA_DAYS = 15;

/** Validade do token de verificação de identidade (72h, como no service atual). */
export const DSR_VERIFICATION_TTL_HOURS = 72;
