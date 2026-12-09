import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

interface PromptExperimentRecord {
  id: string;
  organizationId: string;
  name: string;
  agentRole: PromptVariant['agentRole'];
  status: PromptExperiment['status'];
  startedAt: string | null;
  endedAt: string | null;
  winningVariantId: string | null;
  variants?: PromptVariant[];
}

interface PromptExperimentDelegate {
  create(args: { data: Record<string, unknown> }): Promise<PromptExperimentRecord>;
  update(args: {
    where: { id: string };
    data: Record<string, unknown>;
  }): Promise<PromptExperimentRecord>;
  findFirst(args: {
    where: { id: string; organizationId: string };
  }): Promise<PromptExperimentRecord | null>;
  findMany(args: {
    where: { organizationId: string };
    orderBy: { createdAt: 'desc' };
  }): Promise<PromptExperiment[]>;
}

const promptExperimentDelegate = (
  prisma as unknown as { promptExperiment: PromptExperimentDelegate }
).promptExperiment;

/**
 * A/B Testing de Configurações de Prompt para Agentes do Enxame.
 *
 * Permite testar diferentes versões de prompt para cada agente e medir
 * o impacto em métricas reais (conversão, custo, latência, override humano).
 *
 * Fluxo:
 * 1. Criar experimento com variantes de prompt (A, B, C...)
 * 2. Trafego é distribuído proporcionalmente entre variantes
 * 3. Métricas são agregadas por variante
 * 4. Analisar resultado e declarar vencedor
 * 5. Implementar vencedor como padrão
 */

export interface PromptVariant {
  id: string;
  experimentId: string;
  variantName: string; // 'A', 'B', 'C', etc.
  agentRole: 'SDR' | 'BDR' | 'CLOSER' | 'CRM' | 'OPS' | 'SUPERVISOR';
  promptTemplate: string;
  isActive: boolean;
  trafficWeight: number; // Peso para distribuição (ex: 50 para 50/50 split)
}

export interface PromptExperiment {
  id: string;
  organizationId: string;
  name: string;
  agentRole: PromptVariant['agentRole'];
  status: 'DRAFT' | 'RUNNING' | 'COMPLETED' | 'ARCHIVED';
  startedAt: string | null;
  endedAt: string | null;
  winningVariantId: string | null;
  variants: PromptVariant[];
}

export interface PromptVariantMetrics {
  variantId: string;
  variantName: string;
  /** `null` = não medido. Hoje nenhuma execução registra a variante usada (`attribution`). */
  executions: number | null;
  conversions: number | null;
  conversionRate: number | null;
  avgLatencyMs: number | null;
  totalCostUsd: number | null;
  humanOverrideRate: number | null;
  errorRate: number | null;
  attribution: 'MEASURED' | 'UNAVAILABLE';
}

/**
 * Cria um novo experimento de A/B testing de prompts.
 */
export async function createPromptExperiment(params: {
  organizationId: string;
  name: string;
  agentRole: PromptVariant['agentRole'];
  variants: Array<{ name: string; promptTemplate: string; weight: number }>;
}): Promise<PromptExperiment> {
  const experimentId = `exp-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  const totalWeight = params.variants.reduce((sum, v) => sum + v.weight, 0);
  if (totalWeight === 0) {
    throw new Error('O peso total das variantes deve ser maior que 0');
  }

  const variants: PromptVariant[] = params.variants.map((v, idx) => ({
    id: `variant-${experimentId}-${idx}`,
    experimentId,
    variantName: v.name,
    agentRole: params.agentRole,
    promptTemplate: v.promptTemplate,
    isActive: true,
    trafficWeight: v.weight,
  }));

  const experiment = await promptExperimentDelegate.create({
    data: {
      id: experimentId,
      organizationId: params.organizationId,
      name: params.name,
      agentRole: params.agentRole,
      status: 'DRAFT',
      startedAt: null,
      endedAt: null,
      winningVariantId: null,
    },
  });

  // Criar variantes (usando AIPromptVariant se existir no schema, senão cria tabela auxiliar)
  // Por simplicidade, vamos usar um campo JSON no experimento
  await promptExperimentDelegate.update({
    where: { id: experimentId },
    data: {
      variants,
    },
  });

  logger.info(
    { experimentId, organizationId: params.organizationId, agentRole: params.agentRole },
    '[PromptABTesting] Experimento criado',
  );

  return { ...experiment, variants };
}

/**
 * Tenancy (AGENTS §26): o experimento é buscado POR `organizationId` no data layer — não depende só
 * da RLS. Inexistente e de outro tenant dão o mesmo 404, sem vazar a existência.
 */
async function assertExperimentInTenant(
  organizationId: string,
  experimentId: string,
): Promise<PromptExperimentRecord> {
  const experiment = await promptExperimentDelegate.findFirst({
    where: { id: experimentId, organizationId },
  });
  if (!experiment) {
    throw new AppError('Experimento não encontrado', 404);
  }
  return experiment;
}

/**
 * Inicia um experimento de A/B testing.
 */
export async function startPromptExperiment(
  organizationId: string,
  experimentId: string,
): Promise<void> {
  await assertExperimentInTenant(organizationId, experimentId);
  await promptExperimentDelegate.update({
    where: { id: experimentId },
    data: {
      status: 'RUNNING',
      startedAt: new Date(),
    },
  });

  logger.info({ experimentId }, '[PromptABTesting] Experimento iniciado');
}

/**
 * Finaliza um experimento. Sem atribuição de execuções a variantes, as métricas ficam `null`
 * (não medido) e nenhum vencedor é declarado.
 */
export async function completePromptExperiment(
  organizationId: string,
  experimentId: string,
): Promise<PromptVariantMetrics[]> {
  const experiment = await assertExperimentInTenant(organizationId, experimentId);

  const variants = experiment.variants as unknown as PromptVariant[];
  // §25 (nenhuma métrica fabricada): o AILog não guarda qual variante atendeu cada execução
  // (`selectVariantForExecution` ainda devolve null — nenhuma variante é de fato servida), então
  // não existe medição por variante. Em vez de números simulados, cada variante é encerrada com
  // métricas `null` (não medido) e nenhum vencedor é declarado.
  const metrics: PromptVariantMetrics[] = variants.map((variant) => ({
    variantId: variant.id,
    variantName: variant.variantName,
    executions: null,
    conversions: null,
    conversionRate: null,
    avgLatencyMs: null,
    totalCostUsd: null,
    humanOverrideRate: null,
    errorRate: null,
    attribution: 'UNAVAILABLE',
  }));

  await promptExperimentDelegate.update({
    where: { id: experimentId },
    data: {
      status: 'COMPLETED',
      endedAt: new Date(),
      winningVariantId: null,
      metrics,
    },
  });

  logger.info(
    { experimentId },
    '[PromptABTesting] Experimento finalizado sem vencedor: execuções não são atribuídas a variantes',
  );

  return metrics;
}

/**
 * Retorna qual variante usar para uma execução baseado em weights.
 */
export function selectVariantForExecution(
  experimentId: string,
  agentRole: string,
): PromptVariant | null {
  // Em produção, isso consultaria o experimento ativo e faria
  // distribuição baseada em trafficWeight
  // Por enquanto, retorna null para usar prompt padrão
  return null;
}

/**
 * Lista todos os experimentos de uma organização.
 */
export async function listPromptExperiments(organizationId: string): Promise<PromptExperiment[]> {
  return promptExperimentDelegate.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
  });
}
