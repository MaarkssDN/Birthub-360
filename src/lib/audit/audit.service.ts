import { getTenantId } from '../async-context.js';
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
  | 'COMPANY_MERGE';

export interface AuditLogParams {
  action: AuditAction;
  entity: string;
  entityId?: string;
  actorId?: string;
  tenantId?: string;
  organizationId?: string;
  ipAddress?: string;
  device?: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
}

export const AuditService = {
  async log(params: AuditLogParams): Promise<void> {
    // B2-05: o tenant do registro só pode vir dos campos confiáveis
    // tenantId/organizationId do chamador autenticado/contexto interno.
    // Valores dentro de beforeState/afterState (incl. argumentos de LLM)
    // nunca promovem um registro sem tenant. Sem tenant válido, não
    // persistimos AuditLog tenantless. Chamador que omite o campo mas roda
    // sob contexto autenticado (interceptor Prisma/TimelineEvent, middleware
    // de acesso) usa o tenant do AsyncLocalStorage — mesma fonte confiável
    // que seta o RLS da escrita auditada. Caso ambíguo sem contexto (3CX)
    // continua rejeitado: nunca adivinhar tenant.
    const tenantId =
      params.tenantId?.trim() || params.organizationId?.trim() || getTenantId()?.trim();
    if (!tenantId) {
      const error = new Error(
        'Audit log requires a non-empty tenantId/organizationId from trusted context',
      );
      logger.error(
        {
          err: error,
          action: params.action,
          entity: params.entity,
          entityId: params.entityId,
          actorId: params.actorId,
        },
        'Audit log rejected without tenant',
      );
      // Dentro de transação, ausência de trilha deve abortar a escrita.
      // Fora dela, preserva o contrato best-effort existente sem persistir.
      if (isInActiveTransaction()) throw error;
      return;
    }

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
          tenantId,
          ipAddress: params.ipAddress,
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
