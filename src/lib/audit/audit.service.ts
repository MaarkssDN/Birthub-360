import { logger } from '../logger.js';
import { isInActiveTransaction, prisma } from '../prisma.js';
import { sanitizeAuditPayload } from '../security/auditSanitizer.js';

export type AuditAction =
  | 'LOGIN'
  | 'LOGOUT'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'IMPORT'
  | 'EXPORT'
  | 'PERMISSION_CHANGE'
  | 'ROLE_CHANGE'
  | 'API_KEY_CREATED'
  | 'API_KEY_REVOKED'
  | 'API_KEY_ACCESS_DENIED'
  | 'API_KEY_WRITE'
  | 'PASSWORD_RESET'
  | 'WORKFLOW_EXECUTED'
  | 'AGENT_EXECUTED'
  | 'INTEGRATION_CONNECTED'
  | 'INTEGRATION_EVENT_DISCARDED'
  | 'COMPANY_MERGE'
  | 'COMPANY_UNMERGE'
  | 'LEAD_MERGE'
  | 'LEAD_UNMERGE';

/** Origem declarada da escrita auditada (lineage). Valor fora da lista vira null. */
export type AuditSource =
  | 'api'
  | 'ui'
  | 'sync_bitrix'
  | 'sync_external'
  | 'worker'
  | 'agente'
  | 'sistema';

const AUDIT_SOURCES: ReadonlySet<string> = new Set([
  'api',
  'ui',
  'sync_bitrix',
  'sync_external',
  'worker',
  'agente',
  'sistema',
]);

export interface AuditLogParams {
  action: AuditAction;
  entity: string;
  entityId?: string;
  actorId?: string;
  tenantId?: string;
  organizationId?: string;
  ipAddress?: string;
  device?: string;
  /** Mesmo correlationId do request/evento/sync (x-correlation-id); cap 128 chars. */
  correlationId?: string;
  source?: AuditSource;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
}

export const AuditService = {
  async log(params: AuditLogParams): Promise<void> {
    try {
      // PII (CPF/CNPJ/e-mail/telefone) e credenciais em before/afterState são
      // sanitizadas antes de persistir: AuditLog.details é texto sem TTL e
      // vazava PII em dumps de modelo (V-01, ONDA-009-T06 / ONDA-029-T03).
      // sanitizeAuditPayload mascara PII em strings e redacta chaves sensíveis,
      // preservando estrutura JSON e campos forenses não sensíveis.
      const details = JSON.stringify(
        sanitizeAuditPayload({
          device: params.device,
          beforeState: params.beforeState,
          afterState: params.afterState,
        }),
      );

      await prisma.auditLog.create({
        data: {
          action: params.action,
          entity: params.entity,
          entityId: params.entityId,
          actorId: params.actorId,
          tenantId: params.tenantId || params.organizationId || '',
          ipAddress: params.ipAddress,
          // Lineage: correlationId vem de header controlado pelo cliente em alguns fluxos —
          // cap de tamanho e source só da allowlist, para a trilha não virar vetor de lixo.
          correlationId: params.correlationId
            ? String(params.correlationId).slice(0, 128)
            : undefined,
          source: params.source && AUDIT_SOURCES.has(params.source) ? params.source : undefined,
          details: details,
        },
      });
    } catch (error: any) {
      logger.error({ err: error, auditParams: params }, 'Failed to save audit log');
      // X1 (parecer 15 #40): dentro de runInTransaction a falha já abortou o tx no Postgres.
      // Engolir esconderia a causa (25P02 depois) ou viraria COMMIT→ROLLBACK silencioso. Relança:
      // não existe escrita sem trilha. Fora do tx mantém o comportamento best-effort.
      if (isInActiveTransaction()) throw error;
    }
  },
};
