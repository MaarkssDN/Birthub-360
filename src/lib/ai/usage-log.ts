import { requestContext } from '../async-context.js';
import { logger } from '../logger.js';
import { prisma } from '../prisma.js';
import { estimateCostUsd } from './gateway/pricing.js';
import type { AiUsageLogInput } from './gateway/types.js';

/**
 * Persiste consumo de IA respeitando RLS.
 *
 * Item 16/R12: AILog.organizationId é NOT NULL — telemetria sem tenant não grava
 * linha órfã (custo fica só no log). Item 17: status/errorCode registram o
 * resultado da chamada (sucesso/erro) sem mensagem livre nem PII.
 */
/** errorCode só aceita categoria curta e segura; qualquer outra coisa (mensagem livre, que
 *  pode conter PII do prompt/resposta) vira 'unknown_error'. Sucesso nunca carrega errorCode. */
const sanitizeErrorCode = (status: 'success' | 'error', errorCode?: string): string | null => {
  if (status !== 'error') return null;
  return errorCode && /^[a-z0-9][a-z0-9_:-]{0,63}$/.test(errorCode) ? errorCode : 'unknown_error';
};

export const logAiUsage = async (input: AiUsageLogInput): Promise<void> => {
  const organizationId = requestContext.getStore()?.tenantId ?? null;
  const status = input.status ?? 'success';
  const data = {
    model: input.model,
    tokens: input.usage.totalTokens,
    cost: input.costInUsd ?? estimateCostUsd(input.model, input.usage),
    latencyMs: input.latencyMs,
    promptId: input.promptId,
    organizationId,
    agentRole: input.agentRole ?? null,
    status,
    errorCode: sanitizeErrorCode(status, input.errorCode),
  };

  try {
    if (!organizationId) {
      // Item 16/R12: AILog.organizationId é NOT NULL — telemetria sem tenant
      // não grava linha órfã. Custo interno sem organização fica só no log.
      logger.warn(
        { model: input.model, tokens: data.tokens, cost: data.cost },
        'AI usage sem tenant — AILog não gravado (R12), nenhuma linha órfã criada',
      );
      return;
    }
    await prisma.aILog.create({ data });
  } catch (error: any) {
    // Telemetria nunca deve derrubar a resposta útil ao usuário.
    logger.warn({ err: error, model: input.model }, 'Unable to persist AI usage log');
  }
};
