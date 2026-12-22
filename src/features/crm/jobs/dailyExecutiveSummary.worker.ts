import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { Prisma } from '@prisma/client';
import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { DEFAULT_PLAYBOOK } from '../../../config/playbooks.js';
import { getAiModel } from '../../../lib/ai/gateway.js';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection } from '../../../lib/queue/redis.js';

export const EXEC_SUMMARY_QUEUE_NAME = 'daily-executive-summary-queue';

export interface ExecutiveSummaryOrgResult {
  organizationId: string;
  summary: string;
}

/**
 * Uma execução completa do job — um resumo executivo SEPARADO por organização (nunca leads de
 * organizações diferentes no mesmo prompt de IA). Extraído do processor do `Worker` (mesmo padrão
 * de `runWinLossAnalysis`/`runStagnationScan`) pra ser testável sem precisar instanciar um
 * `Worker`/Redis reais.
 *
 * Achado real de finalização (2026-09-04), duplo:
 * 1. `prisma.lead.findMany` rodava sem NENHUM contexto de RLS, sem filtro de `organizationId` —
 *    mesmo problema já corrigido em `winLossAnalysis.worker.ts` (leads de todas as organizações
 *    misturados no mesmo prompt de IA — vazamento cross-tenant real, não só um bug de dado
 *    vazio).
 * 2. Por `Lead` estar sob `FORCE ROW LEVEL SECURITY` sem contexto, essa mesma query devolvia
 *    SEMPRE 0 linhas em produção — o resumo executivo nunca via nenhuma movimentação real, mesmo
 *    em dias com dezenas de leads atualizados, sem nenhum erro (`logger.info('Sem
 *    movimentações...')` sempre disparava). Corrigido com o mesmo padrão já usado em
 *    `winLossAnalysis.worker.ts`: descobre as organizações via bypass (`Organization` está no
 *    allowlist, `BYPASS_RLS_ALLOWED_MODELS` em src/lib/prisma.ts) e roda uma análise por
 *    organização dentro do tenant real (`requestContext.run({ tenantId })`).
 */
export async function runDailyExecutiveSummaryJob(): Promise<ExecutiveSummaryOrgResult[]> {
  logger.info('Iniciando job de resumo executivo diário (IA)');
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const organizations = await requestContext.run({ bypassRls: true }, () =>
    prisma.organization.findMany({ select: { id: true } }),
  );

  const results: ExecutiveSummaryOrgResult[] = [];

  for (const { id: organizationId } of organizations) {
    await requestContext.run({ tenantId: organizationId }, async () => {
      // FIX-QUERY-INDICES-5-20261215 (Cora 16): antes carregava TODOS os leads atualizados
      // hoje da organização (sem teto) só para contar por status em memória e amostrar 50.
      // Agora: contagem agregada no banco (groupBy status) + amostra limitada e estável
      // (50 mais recentes). Lead soft-deletado sai da contagem (antes inflava o resumo).
      const leadsWhere = {
        organizationId,
        deletedAt: null,
        updatedAt: { gte: startOfDay },
      };
      const [statusCounts, sample] = await Promise.all([
        prisma.lead.groupBy({
          by: ['status'],
          where: leadsWhere,
          _count: { _all: true },
        }),
        prisma.lead.findMany({
          where: leadsWhere,
          select: { status: true, score: true },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: 50,
        }),
      ]);

      const totalLeads = statusCounts.reduce((sum, row) => sum + row._count._all, 0);
      if (totalLeads === 0) {
        results.push({ organizationId, summary: 'Sem movimentações.' });
        return;
      }

      const countByStatus = (status: string) =>
        statusCounts.find((row) => row.status === status)?._count._all ?? 0;
      const ganhos = countByStatus('Convertido_em_Oportunidade');
      const perdidos = countByStatus('Lead_Desqualificado');
      const novos = countByStatus('Lead_Recebido');

      const reportData = `Total de leads atualizados: ${totalLeads}
Convertidos em Oportunidade: ${ganhos}
Desqualificados/Perdidos: ${perdidos}
Novos Leads Recebidos: ${novos}

Lista parcial (amostra):
${sample.map((l) => `- Status: ${l.status}, Score: ${l.score || 'N/A'}`).join('\n')}`;

      try {
        const model = getAiModel('local-llama3-fast', 0.5, 'exec-summary');
        const response = await model.invoke([
          new SystemMessage(
            'Você é um Diretor de Vendas B2B experiente. Leia os dados de movimentação do CRM de hoje e escreva um resumo executivo de 2 parágrafos, em português, destacando os resultados. Seja direto e inspirador.',
          ),
          new HumanMessage(`Dados de Hoje:\n\n${reportData}`),
        ]);

        const summaryText =
          typeof response.content === 'string'
            ? response.content
            : JSON.stringify(response.content);
        logger.info({ organizationId, summaryText }, 'Resumo Executivo Gerado com Sucesso');

        // Persiste como `Report` (mesma forma do relatório sob demanda de ReportsHub — markdown +
        // snapshot de métricas), marcado com `source: DAILY_AUTO` para não se misturar com o
        // histórico ON_DEMAND consultado por GET /report/latest. `brandId` é um dado comercial
        // sem sentido aqui (o playbook ativo é uma preferência de navegador, não algo que o job
        // em background conhece) — grava o valor padrão só para satisfazer a coluna obrigatória.
        await prisma.report.create({
          data: {
            organizationId,
            brandId: DEFAULT_PLAYBOOK,
            source: 'DAILY_AUTO',
            content: summaryText,
            metrics: {
              totalLeadsAtualizados: totalLeads,
              ganhos,
              perdidos,
              novos,
            } as Prisma.InputJsonValue,
          },
        });
        results.push({ organizationId, summary: summaryText });
      } catch (err: any) {
        logger.error({ err, organizationId }, 'Falha ao gerar resumo executivo com IA');
        throw err;
      }
    });
  }

  return results;
}

export function createExecutiveSummaryWorker() {
  const worker = new Worker(
    EXEC_SUMMARY_QUEUE_NAME,
    async () => {
      const results = await runDailyExecutiveSummaryJob();
      return { organizationsProcessed: results.length };
    },
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Executive summary worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: EXEC_SUMMARY_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ err }, 'ExecutiveSummary worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleExecutiveSummaryJob() {
  const queue = new Queue(EXEC_SUMMARY_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(EXEC_SUMMARY_QUEUE_NAME, queue);

  // Roda todo dia as 18:00.
  // BullMQ v6 removeu `repeat` de `Queue.add` (viraria um job avulso, nunca mais se repete) —
  // agendamento recorrente agora exige `upsertJobScheduler`, idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'daily-executive-summary',
    { pattern: '0 18 * * *' },
    {
      name: 'daily-summary',
      data: {},
    },
  );

  logger.info('Executive summary job scheduled (cron: 0 18 * * *)');
}
