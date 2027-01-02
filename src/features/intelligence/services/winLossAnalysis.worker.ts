import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { type Prisma, ReportSource } from '@prisma/client';
import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { DEFAULT_PLAYBOOK } from '../../../config/playbooks.js';
import { getAiModel } from '../../../lib/ai/gateway.js';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection } from '../../../lib/queue/redis.js';

export const WIN_LOSS_QUEUE_NAME = 'win-loss-analysis-queue';

/** Mesmos 4 status usados pelo disparo manual (`POST /api/intelligence/win-loss-analysis`,
 *  `intelligence.routes.ts`) — antes desta correção o cron usava uma lista menor (sem
 *  `Negocios_Ganhos`), então a análise automática de sexta nunca via negócios explicitamente
 *  marcados como ganhos, só a transição para `Convertido_em_Oportunidade`. Achado real do Piloto de
 *  Win/Loss Analysis: as duas execuções (manual e agendada) devem enxergar o mesmo universo de
 *  leads. */
const WIN_LOSS_STATUSES = [
  'Convertido_em_Oportunidade',
  'Lead_Desqualificado',
  'Negocios_Perdidos',
  'Negocios_Ganhos',
] as const;

export interface WinLossOrgAnalysis {
  organizationId: string;
  analysis: string;
  leadsAnalyzed: number;
}

/**
 * REVOPS-004 (onda 5): núcleo da análise de UMA organização — extraído para ser a ÚNICA
 * implementação, reusada pela varredura semanal (`runWinLossAnalysis`, abaixo) E pelo disparo
 * manual (`POST /api/intelligence/win-loss-analysis`, `intelligence.routes.ts`). Antes desta
 * correção a rota manual reimplementava esta lógica inline, com um `take` de mensagens diferente
 * (15 vs 20 aqui) e um prompt de sistema diferente — as duas execuções podiam enxergar contextos
 * sutilmente diferentes para o MESMO lead. O prompt estruturado (3 tópicos numerados) vem da versão
 * que a UI (`WinLossAnalysis.tsx`) já espera — `parseAnalysisSections` reconhece cabeçalhos
 * `\d+\.`/`##`/`**negrito**`, então um prompt sem essa estrutura degradava pra uma seção única.
 *
 * Assume que o chamador já rodou dentro do `requestContext` de tenant correto (RLS normal) — esta
 * função não abre contexto nenhum sozinha.
 */
export async function analyzeOrgWinLoss(
  organizationId: string,
): Promise<WinLossOrgAnalysis | null> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const leads = await prisma.lead.findMany({
    where: {
      organizationId,
      // Lead soft-deletado nunca entra no prompt de IA (dado pessoal expurgado).
      deletedAt: null,
      status: { in: [...WIN_LOSS_STATUSES] },
      updatedAt: { gte: sevenDaysAgo },
    },
    include: {
      whatsAppMessages: {
        select: { body: true, direction: true },
        orderBy: { receivedAt: 'desc' },
        take: 20,
      },
      timeline: {
        where: { deletedAt: null },
        select: { description: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      },
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    take: 30,
  });

  if (leads.length === 0) return null;

  const dataStr = leads
    .map((l) => {
      const msgs = l.whatsAppMessages
        .map((m) => `${m.direction}: ${m.body || '(sem texto)'}`)
        .join(' | ');
      const tl = l.timeline.map((t) => t.description).join(' | ');
      return `Lead ID: ${l.id} | Status: ${l.status}\nInterações: ${msgs || 'Sem mensagens'}\nTimeline: ${tl || 'Sem timeline'}\n---`;
    })
    .join('\n');

  const model = getAiModel('local-llama3-fast', 0.3, 'win-loss-analysis');
  const response = await model.invoke([
    new SystemMessage(`Você é um analista comercial sênior especialista em RevOps e vendas B2B.
Leia as transcrições e timelines dos leads Fechados (Ganhos e Perdidos) desta semana.
Responda com EXATAMENTE 3 tópicos numerados:

1. **O que os leads ganhos têm em comum**: padrões de comportamento, objeções superadas, sinais de compra
2. **Principais objeções/motivos de perda**: o que fez os leads não comprarem
3. **Recomendação prática para o time**: 1 ação concreta para melhorar a taxa de conversão

Seja específico, use dados dos leads. Evite generalizações vagas.`),
    new HumanMessage(`Dados da semana:\n\n${dataStr}`),
  ]);

  const analysisText =
    typeof response.content === 'string' ? response.content : JSON.stringify(response.content);

  return { organizationId, analysis: analysisText, leadsAnalyzed: leads.length };
}

/** Persiste um resultado de Win/Loss como `Report` (mesma forma do relatório sob demanda de
 * ReportsHub — markdown + snapshot de métricas). `brandId` é um dado comercial sem sentido aqui
 * (mesma observação de dailyExecutiveSummary.worker.ts) — grava o valor padrão só para satisfazer
 * a coluna obrigatória. */
export async function persistWinLossReport(
  result: WinLossOrgAnalysis,
  source: typeof ReportSource.WEEKLY_WIN_LOSS_AUTO | typeof ReportSource.WIN_LOSS_ON_DEMAND,
): Promise<void> {
  await prisma.report.create({
    data: {
      organizationId: result.organizationId,
      brandId: DEFAULT_PLAYBOOK,
      source,
      content: result.analysis,
      metrics: { leadsAnalyzed: result.leadsAnalyzed } as Prisma.InputJsonValue,
    },
  });
}

/**
 * Uma execução completa da varredura — uma análise de IA SEPARADA por organização (nunca leads de
 * organizações diferentes no mesmo prompt). Extraído do processor do `Worker` (mesmo padrão de
 * `runStagnationScan` em `stagnation-scanner.service.ts`) pra ser testável sem precisar instanciar
 * um `Worker`/Redis reais.
 *
 * REVOPS-004: antes desta correção o resultado (`analyses`) só era devolvido — sem NENHUMA escrita
 * no banco, o job "concluía com sucesso" e o trabalho de IA (caro, real) era jogado fora. Agora
 * cada análise por organização é persistida como `Report` (source: `WEEKLY_WIN_LOSS_AUTO`) antes de
 * entrar no array de retorno.
 */
export async function runWinLossAnalysis(): Promise<WinLossOrgAnalysis[]> {
  logger.info('Iniciando job de Win/Loss Analysis (IA)');

  // Bug real corrigido aqui (achado do Piloto de Win/Loss Analysis): a versão anterior fazia
  // uma única query sem `organizationId`, misturando leads de TODAS as organizações no mesmo
  // prompt de IA — vazamento cross-tenant real. Mesmo padrão de correção já usado em
  // `stagnation-scanner.service.ts`: lista as organizações (não é tenant-scoped em si) e roda
  // uma análise SEPARADA por organização, dentro do contexto de tenant correto
  // (`requestContext.run`), igual ao caminho manual já faz via `req.user.organizationId`.
  //
  // Segundo achado real, de finalização (2026-09-04): a descoberta de organizações em si
  // (`prisma.organization.findMany`) ficou sem NENHUM contexto de RLS — `Organization` também
  // está sob `FORCE ROW LEVEL SECURITY` (migration 20260722020322_enable_rls), então sem
  // `app.current_tenant_id`/`app.bypass_rls` a policy nega a leitura por completo. Confirmado
  // empiricamente contra o Postgres real deste worktree: esta chamada devolvia 0 organizações
  // mesmo havendo organizações reais no banco — o `for` abaixo nunca executava em produção, e o
  // job "concluía com sucesso" sem processar nenhum lead, sem nenhum erro. `Organization` está no
  // allowlist de bypass (BYPASS_RLS_ALLOWED_MODELS, src/lib/prisma.ts) exatamente para esta
  // descoberta inicial — mesmo padrão já usado corretamente por
  // `accountIntelligenceInsights.worker.ts`/`agentMemoryCleanup.worker.ts`/
  // `bitrixExtractionPurge.worker.ts`/`newsMonitor.worker.ts`.
  const organizations = await requestContext.run({ bypassRls: true }, () =>
    prisma.organization.findMany({ select: { id: true } }),
  );
  const analyses: WinLossOrgAnalysis[] = [];
  const failures: unknown[] = [];
  let organizationsOk = 0;

  for (const { id: organizationId } of organizations) {
    await requestContext.run({ tenantId: organizationId }, async () => {
      try {
        const result = await analyzeOrgWinLoss(organizationId);
        if (!result) {
          organizationsOk++;
          return;
        }

        await persistWinLossReport(result, ReportSource.WEEKLY_WIN_LOSS_AUTO);
        organizationsOk++;
        logger.info(
          { organizationId, leadsAnalyzed: result.leadsAnalyzed },
          'Win/Loss Analysis concluída e persistida para a organização',
        );
        analyses.push(result);
      } catch (err: any) {
        failures.push(err);
        logger.error({ err, organizationId }, 'Falha na análise Win/Loss com IA');
      }
    });
  }

  if (analyses.length === 0) {
    logger.info('Sem leads suficientes para Win/Loss analysis em nenhuma organização.');
  }

  // Todas as organizações falharam = falha do job (retry/DLQ), nunca [] de sucesso.
  if (failures.length > 0 && organizationsOk === 0) {
    throw failures[0];
  }
  return analyses;
}

export function createWinLossAnalysisWorker() {
  const worker = new Worker(
    WIN_LOSS_QUEUE_NAME,
    async () => {
      const analyses = await runWinLossAnalysis();
      return { analyses };
    },
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Win/Loss worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: WIN_LOSS_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ err }, 'WinLoss worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleWinLossAnalysisJob() {
  const queue = new Queue(WIN_LOSS_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(WIN_LOSS_QUEUE_NAME, queue);

  // Roda toda sexta às 19:00.
  // BullMQ v6 removeu `repeat` de `Queue.add` (viraria um job avulso, nunca mais se repete) —
  // agendamento recorrente agora exige `upsertJobScheduler`, idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'weekly-win-loss',
    { pattern: '0 19 * * 5' },
    {
      name: 'weekly-win-loss',
      data: {},
    },
  );

  logger.info('Win/Loss Analysis job scheduled (cron: 0 19 * * 5)');
}
