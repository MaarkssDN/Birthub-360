import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { requestContext } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { isFinalAttempt, recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import { registerQueueForMetrics } from '../../../lib/queue/metrics.js';
import { connection } from '../../../lib/queue/redis.js';
import { cleanDedupCopyText } from '../deduplication/dedup.service.js';

export const DEDUP_QUEUE_NAME = 'deduplication-queue';

export interface DeduplicationOrgResult {
  organizationId: string;
  duplicatesByEmail: number;
  duplicatesByPhone: number;
}

/**
 * Uma execução completa da varredura — agrupamento SEPARADO por organização (nunca contatos de
 * organizações diferentes agrupados juntos: dois tenants diferentes com um contato de mesmo
 * e-mail não são "a mesma pessoa duplicada", são dois clientes distintos usando o mesmo
 * fornecedor). Extraído do processor do `Worker` (mesmo padrão de `runWinLossAnalysis`/
 * `runStagnationScan`) pra ser testável sem precisar instanciar um `Worker`/Redis reais.
 *
 * Achado real de finalização (2026-09-04): `prisma.contact.groupBy` rodava sem NENHUM contexto de
 * RLS nem filtro de `organizationId` — cross-tenant por desenho (misturaria contatos de
 * organizações diferentes no mesmo grupo se a policy deixasse passar) E, por `Contact` estar sob
 * `FORCE ROW LEVEL SECURITY` sem contexto, a query devolvia SEMPRE 0 linhas em produção — a
 * rotina "executava com sucesso" reportando 0/0 duplicatas todo domingo, para sempre, mesmo com
 * uma base suja de verdade. Corrigido com o mesmo padrão já usado em `winLossAnalysis.worker.ts`:
 * descobre as organizações via bypass (`Organization` está no allowlist,
 * `BYPASS_RLS_ALLOWED_MODELS` em src/lib/prisma.ts) e agrupa dentro do tenant real
 * (`requestContext.run({ tenantId })`) para cada uma.
 */
/**
 * FIX-DEDUP-41: índice cego legado/importado gravado na variante
 * (fullwidth/zero-width) nunca casa a forma limpa no `groupBy` cru — a
 * duplicata real dividida entre grafias some (cada grupo com 1) e índice
 * só-invisível/vazio, compartilhado por todos os contatos sem e-mail/telefone,
 * conta como grupo duplicado fantasma. Agrupa pela forma limpa somando as
 * grafias e descarta chave ausente; só a soma > 1 é duplicata.
 */
function countDuplicateIndexGroups(
  rows: Array<Record<string, unknown>>,
  field: 'emailIndex' | 'phoneIndex',
): number {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const rawIndex = row[field];
    if (typeof rawIndex !== 'string') continue;
    const index = cleanDedupCopyText(rawIndex);
    if (!index) continue;
    const count = (row._count as Record<string, unknown> | undefined)?.[field];
    totals.set(index, (totals.get(index) ?? 0) + (typeof count === 'number' ? count : 0));
  }
  return [...totals.values()].filter((total) => total > 1).length;
}

export async function runDeduplicationJob(): Promise<DeduplicationOrgResult[]> {
  logger.info('Iniciando job de deduplicação (Limpeza de Base)');

  const organizations = await requestContext.run({ bypassRls: true }, () =>
    prisma.organization.findMany({ select: { id: true } }),
  );

  // FIX-DEDUP-41: organização legada/importada com id em variante rodava a
  // varredura em tenant fantasma e reportava 0/0 em silêncio; a mesma org
  // listada nas duas grafias era varrida duas vezes e org só-invisível virava
  // sucesso fantasma. Varre a forma limpa uma vez só e pula a ausente com
  // aviso — nunca "sem duplicatas" sobre tenant inexistente.
  const organizationIds: string[] = [];
  for (const { id } of organizations) {
    const organizationId = cleanDedupCopyText(id);
    if (!organizationId) {
      logger.warn('Organização com id só-invisível pulada na rotina de deduplicação.');
      continue;
    }
    if (!organizationIds.includes(organizationId)) organizationIds.push(organizationId);
  }

  const results: DeduplicationOrgResult[] = [];
  const failures: Array<{ organizationId: string; error: unknown }> = [];

  for (const organizationId of organizationIds) {
    // Isolamento por tenant (Mara 10, FIX-DADOS-PERSISTENCIA-20261215): a falha de UMA
    // organização não pode abortar a varredura das demais nem descartar os resultados já
    // obtidos (antes, um erro no meio do loop derrubava o job inteiro e nenhum tenant
    // seguinte era escaneado, semana após semana se o erro fosse determinístico naquele
    // tenant).
    try {
      await requestContext.run({ tenantId: organizationId }, async () => {
        // Contact.email/phone cifrados em repouso (ver src/lib/crypto/piiFields.ts) — o mesmo
        // texto puro nunca produz o mesmo ciphertext duas vezes (IV aleatório por valor), então
        // agrupar pela coluna cifrada nunca encontraria duplicata nenhuma. Agrupa pelos índices
        // cegos determinísticos em vez disso (mesmo valor → mesmo índice, ver
        // src/lib/crypto/piiIndex.ts); `emailIndex` normaliza e-mail (trim + lowercase) antes
        // de indexar, então também passa a agrupar variações de maiúsculas/minúsculas do mesmo
        // e-mail como duplicata — refinamento correto para este fim (achar o MESMO e-mail
        // humano), não uma regressão.
        // Sem `having` cru (FIX-DEDUP-41): traz índice + contagem e soma as
        // grafias na forma limpa — só índice e contagem, sem carregar contatos.
        // O filtro `not: null` vai no WHERE (Mara 10): contato sem e-mail/telefone
        // nunca é duplicata de ninguém e o grupo NULL nem é agrupado no banco.
        // As duas agregações são independentes: rodam em paralelo dentro do mesmo
        // contexto de tenant.
        const [duplicateEmails, duplicatePhones] = await Promise.all([
          prisma.contact.groupBy({
            by: ['emailIndex'],
            where: { organizationId, deletedAt: null, emailIndex: { not: null } },
            _count: { emailIndex: true },
          }),
          prisma.contact.groupBy({
            by: ['phoneIndex'],
            where: { organizationId, deletedAt: null, phoneIndex: { not: null } },
            _count: { phoneIndex: true },
          }),
        ]);

        const duplicatesByEmail = countDuplicateIndexGroups(duplicateEmails, 'emailIndex');
        const duplicatesByPhone = countDuplicateIndexGroups(duplicatePhones, 'phoneIndex');

        // No futuro, isso poderia realizar o "merge" usando os IDs dos Leads associados.
        // Por enquanto, apenas detecta e envia logs para a organização ou diretoria sobre a base suja.
        logger.info(
          {
            organizationId,
            duplicatesByEmail,
            duplicatesByPhone,
          },
          'Rotina de Deduplicação executada com sucesso.',
        );

        results.push({
          organizationId,
          duplicatesByEmail,
          duplicatesByPhone,
        });
      });
    } catch (error) {
      failures.push({ organizationId, error });
      logger.error(
        { err: error, organizationId },
        'Falha na varredura de deduplicação desta organização; seguindo para as demais.',
      );
    }
  }

  if (failures.length > 0) {
    logger.error(
      {
        failedOrganizations: failures.map((f) => f.organizationId),
        scannedOrganizations: results.length,
      },
      'Varredura de deduplicação concluída com falhas por organização.',
    );
    // Falha total continua sendo falha do job (retry/DLQ do BullMQ); falha parcial devolve o
    // resultado dos tenants escaneados em vez de descartar tudo.
    // Sem organizações escaneáveis (organizationIds vazio) não há falha: retorna [].
    if (results.length === 0) {
      throw failures[0].error;
    }
  }

  return results;
}

export function createDeduplicationWorker() {
  const worker = new Worker(
    DEDUP_QUEUE_NAME,
    async () => {
      try {
        const results = await runDeduplicationJob();
        return {
          duplicatesByEmail: results.reduce((sum, r) => sum + r.duplicatesByEmail, 0),
          duplicatesByPhone: results.reduce((sum, r) => sum + r.duplicatesByPhone, 0),
        };
      } catch (err: any) {
        logger.error({ err }, 'Falha na rotina de deduplicação');
        throw err;
      }
    },
    {
      connection: connection as ConnectionOptions,
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    logger.error({ err, jobId: job?.id }, 'Deduplication worker job falhou');
    if (!job || !isFinalAttempt(job.attemptsMade, job.opts.attempts)) return;
    void recordDeadLetter({
      queue: DEDUP_QUEUE_NAME,
      jobId: job.id,
      jobName: job.name,
      attemptsMade: job.attemptsMade,
      error: err,
    });
  });

  worker.on('error', (err) => {
    logger.warn({ err }, 'Deduplication worker error suppressed (Redis offline)');
  });

  return worker;
}

export async function scheduleDeduplicationJob() {
  const queue = new Queue(DEDUP_QUEUE_NAME, {
    connection: connection as ConnectionOptions,
  });
  registerQueueForMetrics(DEDUP_QUEUE_NAME, queue);

  // Roda domingo meia-noite (0 0 * * 0).
  // BullMQ v6 removeu `repeat` de `Queue.add` (viraria um job avulso, nunca mais se repete) —
  // agendamento recorrente agora exige `upsertJobScheduler`, idempotente pelo id abaixo.
  await queue.upsertJobScheduler(
    'weekly-dedup',
    { pattern: '0 0 * * 0' },
    {
      name: 'weekly-dedup',
      data: {},
    },
  );

  logger.info('Deduplication job scheduled (cron: 0 0 * * 0)');
}
