import { logger } from '../../../lib/logger.js';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma.js';

const swarmAuditLogDelegate = prisma.swarmAuditLog;

export class SwarmAuditUnavailableError extends Error {
  public readonly code = 'AUDIT_UNAVAILABLE';
  public readonly statusCode = 503;

  constructor(
    message = 'Auditoria do enxame indisponível: tabela SwarmAuditLog não provisionada.',
  ) {
    super(message);
    this.name = 'SwarmAuditUnavailableError';
  }
}

function requireSwarmAuditDelegate(): NonNullable<typeof swarmAuditLogDelegate> {
  if (!swarmAuditLogDelegate) {
    throw new SwarmAuditUnavailableError();
  }
  return swarmAuditLogDelegate;
}

/**
 * Serviço de Auditoria Completa do Swarm
 *
 * Registra todas as ações do swarm com:
 * - Quem executou (agente, usuário)
 * - O que foi executado (ação, parâmetros)
 * - Quando (timestamp)
 * - Resultado (sucesso, erro)
 * - Contexto (organização, tenant)
 */

export interface SwarmAuditLog {
  id: string;
  organizationId: string;
  agentType: string;
  action: string;
  parameters: Record<string, unknown>;
  result: 'success' | 'error';
  errorMessage?: string;
  userId?: string;
  sessionId?: string;
  correlationId?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
}

/**
 * Registra ação do swarm no log de auditoria
 */
export async function logSwarmAction(params: {
  organizationId: string;
  agentType: string;
  action: string;
  parameters: Record<string, unknown>;
  result: 'success' | 'error';
  errorMessage?: string;
  userId?: string;
  sessionId?: string;
  correlationId?: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<void> {
  // B2-05: organizationId precisa vir do contexto autenticado/confiável.
  // Um organizationId dentro de parameters (ex.: argumentos de LLM) nunca
  // substitui esse campo; vazio/espaços não persiste auditoria tenantless.
  const organizationId = params.organizationId?.trim();
  if (!organizationId) {
    logger.error(
      { agentType: params.agentType, action: params.action },
      '[SwarmAudit] Ação rejeitada sem organizationId confiável — não persistida',
    );
    return;
  }

  if (!swarmAuditLogDelegate) {
    logger.warn(
      { organizationId, agentType: params.agentType, action: params.action },
      '[SwarmAudit] Delegate swarmAuditLog indisponível — ação não persistida',
    );
    return;
  }
  try {
    await swarmAuditLogDelegate.create({
      data: {
        organizationId,
        agentType: params.agentType,
        action: params.action,
        parameters: params.parameters as Prisma.InputJsonObject,
        result: params.result,
        errorMessage: params.errorMessage,
        userId: params.userId,
        sessionId: params.sessionId,
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      },
    });

    logger.info(
      { organizationId, agentType: params.agentType, action: params.action },
      '[SwarmAudit] Ação registrada',
    );
  } catch (error: any) {
    logger.error({ err: error }, '[SwarmAudit] Erro ao registrar ação');
    // Não falhar a execução se auditoria falhar
  }
}

/**
 * Busca logs de auditoria de uma organização
 */
export async function getSwarmAuditLogs(params: {
  organizationId: string;
  agentType?: string;
  action?: string;
  result?: 'success' | 'error';
  limit?: number;
  offset?: number;
}): Promise<{ logs: SwarmAuditLog[]; total: number }> {
  const delegate = requireSwarmAuditDelegate();
  const where: Record<string, unknown> = { organizationId: params.organizationId };

  if (params.agentType) where.agentType = params.agentType;
  if (params.action) where.action = params.action;
  if (params.result) where.result = params.result;

  const [logs, total] = await Promise.all([
    delegate.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: params.limit || 50,
      skip: params.offset || 0,
    }),
    delegate.count({ where }),
  ]);

  return {
    logs: logs.map((l: any) => ({
      id: l.id,
      organizationId: l.organizationId,
      agentType: l.agentType,
      action: l.action,
      parameters: l.parameters,
      result: l.result,
      errorMessage: l.errorMessage || undefined,
      userId: l.userId || undefined,
      sessionId: l.sessionId || undefined,
      correlationId: l.correlationId || undefined,
      ipAddress: l.ipAddress || undefined,
      userAgent: l.userAgent || undefined,
      createdAt: l.createdAt.toISOString(),
    })),
    total,
  };
}

/**
 * Busca estatísticas de auditoria
 */
export async function getSwarmAuditStats(organizationId: string): Promise<{
  totalActions: number;
  successRate: number;
  byAgent: Record<string, number>;
  byAction: Record<string, number>;
  errorsLast24h: number;
}> {
  const delegate = requireSwarmAuditDelegate();
  const now = new Date();
  const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [total, successCount, byAgent, byAction, errorsLast24h] = await Promise.all([
    delegate.count({ where: { organizationId } }),
    delegate.count({ where: { organizationId, result: 'success' } }),
    delegate.groupBy({
      by: ['agentType'],
      where: { organizationId },
      _count: true,
    }),
    delegate.groupBy({
      by: ['action'],
      where: { organizationId },
      _count: true,
    }),
    delegate.count({
      where: { organizationId, result: 'error', createdAt: { gte: last24h } },
    }),
  ]);

  const byAgentMap: Record<string, number> = {};
  for (const group of byAgent) {
    byAgentMap[group.agentType] = group._count;
  }

  const byActionMap: Record<string, number> = {};
  for (const group of byAction) {
    byActionMap[group.action] = group._count;
  }

  return {
    totalActions: total,
    successRate: total > 0 ? successCount / total : 0,
    byAgent: byAgentMap,
    byAction: byActionMap,
    errorsLast24h,
  };
}
