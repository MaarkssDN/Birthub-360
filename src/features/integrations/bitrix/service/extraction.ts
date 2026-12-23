import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { AuditService } from '../../../../lib/audit/audit.service.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { BITRIX_FIELD_MAP_VERSION } from '../bitrixFieldMap.js';
import {
  BitrixCallAbortedError,
  BitrixDefinitiveError,
  getConnectionWebhookUrl,
} from './client.js';
import {
  applyCheckpoint,
  type ExtractionEntityProgress,
  findEntityCheckpoint,
  type StoredExtractionFilters,
} from './extractionCheckpoint.js';
import {
  ALL_EXTRACTION_ENTITIES,
  type BitrixExtractionEntity,
  EXTRACTION_ENTITY_SPECS,
  isExtractionEntity,
} from './extractionEntities.js';
import {
  deleteExtractionGeneratedFiles,
  deleteExtractionRunFiles,
  type ExtractionFileFormat,
  readExtractionFile,
} from './extractionFiles.js';
import {
  extractEntityPages,
  PAGE_SAFETY_CAP,
  waitExtractionRetryBackoff,
} from './extractionPagination.js';
import {
  type BitrixExtractionPeriod,
  EXTRACTION_PERIODS,
  InvalidExtractionPeriodError,
  type PeriodRange,
  resolvePeriodRange,
} from './extractionPeriod.js';
import {
  buildXlsxWorkbookFromSpools,
  deleteExtractionSpool,
  openEntitySpoolWriter,
  type SpooledDatasetMeta,
  writeCsvFromSpool,
  writeJsonFromSpools,
  inspectEntitySpool,
  SpoolQuotaExceededError,
  truncateEntitySpool,
  writeXlsxFromSpools,
} from './extractionSpool.js';
import {
  bitrixExtractionFailuresTotal,
  bitrixExtractionPartialTotal,
  bitrixExtractionRetriesTotal,
} from './metrics.js';

// Re-export para compatibilidade: testes e consumidores existentes importam
// `__setExtractionRetryDelayForTests` de `./extraction.js` — a implementação (e o estado de
// delay/sleep injetável compartilhado com o retry por página) vive em `extractionPagination.ts`.
export { __setExtractionRetryDelayForTests } from './extractionPagination.js';

// ── Serviço real de Extrações Bitrix (Onda 7, Agente 06/06A) ───────────────────────────────────
//
// Constrói em cima do schema `BitrixExtractionRun` destravado pelo Agente 01A na Onda 6 (ver
// `.agents/handoffs/onda-6/01A-para-06-bitrix-extraction-run-schema.md`) — status/histórico
// persistidos no Postgres, retenção via `BITRIX_EXTRACTION_RETENTION_DAYS` (worker de expurgo
// continua DESLIGADO por padrão, fora do escopo desta rodada).
//
// Execução em segundo plano: SEM fila BullMQ dedicada. `worker.ts`/`server.ts` são arquivos
// compartilhados fora da propriedade deste agente nesta onda (ver matriz de propriedade em
// `.agents/runs/onda-7.md`) — registrar um `Worker` novo ali exigiria editar um arquivo de dono
// concorrente, o mesmo tipo de colisão que já aconteceu uma vez nesta base
// (`bitrixSync.worker.ts`, Onda 5, 06×07). Em vez disso, a extração roda "fire-and-forget" dentro
// do próprio processo HTTP, no mesmo padrão já estabelecido por `pushLeadToBitrix`
// (`outboundSync.ts`): a rota devolve a resposta assim que a linha `queued` é criada, e
// `void executeExtractionRun(...)` continua rodando depois disso, dentro do mesmo contexto de
// tenant (AsyncLocalStorage) capturado no momento da chamada. Isso não bloqueia a UI (item
// obrigatório da spec) mas tem uma limitação real, documentada em vez de escondida: uma extração
// em andamento NÃO sobrevive a um restart do processo HTTP (fica travada em "running" para sempre
// — ver `reconcileStuckRuns` abaixo). Migrar para um worker dedicado (mesmo padrão de
// `bitrixSync.worker.ts`) é a evolução natural, registrada como pendência no relatório da onda.

export interface CreateExtractionRunInput {
  connectionId: string;
  entities: string[];
  /** Campos selecionados por entidade — vazio/omitido para uma entidade = todos os campos (inclui UF_CRM_*). */
  fields?: Partial<Record<string, string[]>>;
  filters: {
    period: string;
    customFrom?: string;
    customTo?: string;
    /** Só se aplica a Negócios (pipeline). */
    categoryId?: string;
    /** Etapa (Negócio) ou status (Lead). */
    stageId?: string;
    /** Só se aplica a Leads e Negócios — Bitrix não expõe um "responsável" equivalente para Empresas/Contatos/Atividades/Usuários nesta API. */
    assignedById?: string;
    search?: string;
  };
}

interface ExtractionFileMeta {
  format: ExtractionFileFormat;
  /** `null` = arquivo consolidado (todas as entidades, ver JSON/XLSX abaixo). CSV é sempre por entidade. */
  entity: string | null;
  filename: string;
  sizeBytes: number;
  generatedAt: string;
}

function resolveSelect(
  entity: BitrixExtractionEntity,
  fields: Partial<Record<string, string[]>>,
): string[] | undefined {
  if (entity === 'user') return undefined; // user.get não aceita `select` — sempre devolve o conjunto fixo de campos
  const requested = fields[entity];
  if (!requested || requested.length === 0) return ['*', 'UF_*']; // "extração completa": todos os campos, incluindo os personalizados
  return Array.from(new Set(['ID', ...requested]));
}

function buildFilter(
  entity: BitrixExtractionEntity,
  filters: StoredExtractionFilters,
  periodRange: PeriodRange | null,
): Record<string, unknown> {
  const spec = EXTRACTION_ENTITY_SPECS[entity];
  const filter: Record<string, unknown> = {};

  if (periodRange && spec.dateField) {
    filter[`>=${spec.dateField}`] = periodRange.from.toISOString();
    filter[`<=${spec.dateField}`] = periodRange.to.toISOString();
  }
  if (filters.search && spec.searchField) {
    filter[`%${spec.searchField}`] = filters.search;
  }
  // ASSIGNED_BY_ID só existe em Lead/Deal nesta API — aplicar a Empresa/Contato/Atividade/
  // Usuário seria um filtro que o Bitrix rejeitaria (campo inexistente = erro definitivo), não
  // um "sem efeito" silencioso. Documentado em CreateExtractionRunInput.filters.assignedById.
  if (filters.assignedById && (entity === 'lead' || entity === 'deal')) {
    filter.ASSIGNED_BY_ID = filters.assignedById;
  }
  if (entity === 'deal') {
    if (filters.categoryId) filter.CATEGORY_ID = filters.categoryId;
    if (filters.stageId) filter.STAGE_ID = filters.stageId;
  }
  if (entity === 'lead' && filters.stageId) {
    filter.STATUS_ID = filters.stageId;
  }
  return filter;
}

async function isCancelled(organizationId: string, runId: string): Promise<boolean> {
  const row = await prisma.bitrixExtractionRun.findFirst({
    where: { id: runId, organizationId },
    select: { status: true },
  });
  return row?.status === 'cancelled';
}

async function persistProgress(
  organizationId: string,
  runId: string,
  entities: ExtractionEntityProgress[],
  totalCount: number,
  countByEntity: Record<string, number>,
): Promise<void> {
  // `status: 'running'` no WHERE: se a linha já foi cancelada/marcada como falha por outra via
  // enquanto esta atualização estava em voo, não sobrescreve esse estado terminal com progresso
  // obsoleto.
  await prisma.bitrixExtractionRun
    .updateMany({
      where: { id: runId, organizationId, status: 'running' },
      data: {
        progress: { entities } as unknown as Prisma.InputJsonValue,
        totalCount,
        countByEntity: countByEntity as unknown as Prisma.InputJsonValue,
      },
    })
    .catch((err) =>
      logger.error(
        { err, organizationId, runId },
        '[bitrix] Falha ao gravar progresso da extração',
      ),
    );
}

async function failRun(
  organizationId: string,
  runId: string,
  message: string,
  entity: string,
  /** Reconciliador: só falha se a run continua sem progredir desde o cutoff (heartbeat). */
  stuckCutoff?: Date,
): Promise<boolean> {
  const failed = await prisma.bitrixExtractionRun
    .updateMany({
      where: {
        id: runId,
        organizationId,
        status: 'running',
        ...(stuckCutoff
          ? { startedAt: { lte: stuckCutoff }, updatedAt: { lte: stuckCutoff } }
          : {}),
      },
      data: { status: 'failed', errorMessage: message, completedAt: new Date() },
    })
    .catch((err) => {
      logger.error(
        { err, organizationId, runId },
        '[bitrix] Falha ao gravar status de erro da extração',
      );
      return { count: 0 };
    });
  if (failed.count === 1) {
    bitrixExtractionFailuresTotal.inc({ tenant: organizationId, entity });
    logger.error({ organizationId, runId, entity, message }, '[bitrix] Extração falhou');
  }
  return failed.count === 1;
}

async function generateFiles(
  organizationId: string,
  runId: string,
  datasets: SpooledDatasetMeta[],
): Promise<ExtractionFileMeta[]> {
  const files: ExtractionFileMeta[] = [];
  const now = new Date().toISOString();

  // CSV/JSON/XLSX são gerados em STREAMING a partir dos spools em disco — nenhum formato
  // monta o conteúdo inteiro em heap (FIX-BITRIX-BATCH-3 fechou o XLSX).
  for (const dataset of datasets) {
    const { sizeBytes } = await writeCsvFromSpool(
      organizationId,
      runId,
      dataset.entity,
      dataset.spoolPath,
    );
    files.push({
      format: 'csv',
      entity: dataset.entity,
      filename: `${dataset.entity}.csv`,
      sizeBytes,
      generatedAt: now,
    });
  }

  const jsonMeta = await writeJsonFromSpools(organizationId, runId, now, datasets);
  files.push({
    format: 'json',
    entity: null,
    filename: 'extraction.json',
    sizeBytes: jsonMeta.sizeBytes,
    generatedAt: now,
  });

  const xlsxFilename = 'extraction.xlsx';
  const xlsxMeta = await writeXlsxFromSpools(organizationId, runId, xlsxFilename, datasets);
  files.push({
    format: 'xlsx',
    entity: null,
    filename: xlsxFilename,
    sizeBytes: xlsxMeta.sizeBytes,
    generatedAt: now,
  });

  // Spools cumpriram o papel — remove o diretório intermediário para não duplicar o volume
  // em disco (os arquivos finais já estão gerados; em caso de falha acima, os spools ficam
  // para diagnóstico e o purge por retenção remove o runDir inteiro).
  await deleteExtractionSpool(organizationId, runId).catch((err) =>
    logger.warn({ err, organizationId, runId }, '[bitrix] Falha ao remover spools da extração'),
  );

  return files;
}

/**
 * Executor de segundo plano — chamado (sem `await`) por `createExtractionRun` logo depois de
 * criar a linha `queued`. Ver nota de arquitetura no topo do arquivo sobre por que isto não é um
 * worker BullMQ nesta rodada.
 */
/**
 * Heartbeat explícito da execução (FIX-BITRIX-BATCH-3): renova `updatedAt` de uma run
 * `running` mesmo quando nenhuma página fecha por muito tempo (página lenta, backoff longo
 * do Bitrix) — sem isso, o reconciliador de presas (cutoff 15 min sobre startedAt+updatedAt)
 * podia reenfileirar uma extração viva e duplicar chamadas/spool. Condicional por
 * tenant+status: run cancelada/finalizada não é tocada.
 */
export async function touchExtractionHeartbeat(
  organizationId: string,
  runId: string,
): Promise<void> {
  await prisma.bitrixExtractionRun.updateMany({
    where: { id: runId, organizationId, status: 'running' },
    // errorMessage já é null numa run em execução; a escrita existe para renovar updatedAt.
    data: { errorMessage: null },
  });
}

const EXTRACTION_HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000;

export async function executeExtractionRun(organizationId: string, runId: string): Promise<void> {
  const heartbeat = setInterval(() => {
    void touchExtractionHeartbeat(organizationId, runId).catch((err) =>
      logger.warn({ err, organizationId, runId }, '[bitrix] Falha no heartbeat da extração'),
    );
  }, EXTRACTION_HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();
  try {
    await executeExtractionRunInternal(organizationId, runId);
  } finally {
    clearInterval(heartbeat);
  }
}

async function executeExtractionRunInternal(organizationId: string, runId: string): Promise<void> {
  // Transição atômica queued -> running: se outra chamada concorrente (ou um cancelamento que
  // chegou antes de a linha sequer começar a rodar) já mudou o status, `count !== 1` e esta
  // execução simplesmente não faz nada — sem isso, duas chamadas quase simultâneas processariam
  // a mesma extração em paralelo (duplicando arquivos/contagens).
  const claimed = await prisma.bitrixExtractionRun.updateMany({
    where: { id: runId, organizationId, status: 'queued' },
    data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) return;

  const run = await prisma.bitrixExtractionRun.findFirst({ where: { id: runId, organizationId } });
  if (!run) return;

  const correlationId = run.correlationId || randomUUID();
  const entities = (run.entities as string[]).filter(isExtractionEntity);
  const fields = (run.fields as Partial<Record<string, string[]>> | null) ?? {};
  const filters = run.filters as unknown as StoredExtractionFilters;

  // Injetado explicitamente (em vez de deixar `resolvePeriodRange` usar seu próprio `new Date()`
  // default) para que o MESMO instante sirva de: (a) limite superior "to" do período e (b) âncora
  // do checkpoint gravado ao final para presets sem `to` natural (`period: 'all'`, `periodRange`
  // null) — ver `applyCheckpoint`/`checkpointTo` abaixo.
  const runNow = new Date();
  let periodRange: PeriodRange | null;
  try {
    periodRange = resolvePeriodRange(
      filters.period,
      { from: filters.customFrom, to: filters.customTo },
      runNow,
    );
  } catch (err: any) {
    await failRun(organizationId, runId, err instanceof Error ? err.message : String(err), 'run');
    return;
  }

  let webhookUrl: string;
  try {
    if (!run.connectionId) throw new AppError('Extração sem conexão Bitrix24 associada.', 400);
    webhookUrl = await getConnectionWebhookUrl(organizationId, run.connectionId);
  } catch (err: any) {
    await failRun(organizationId, runId, err instanceof Error ? err.message : String(err), 'run');
    return;
  }

  // Cancelamento cooperativo (TAREFA-SANEAMENTO-046 / BT360-DT-0036): um AbortController por
  // execução, disparado assim que `isCancelled` confirma status='cancelled' no banco. O signal
  // desce até cada `callBitrix` — aborta o fetch em voo, interrompe o backoff entre tentativas e
  // impede que uma página/entidade seguinte seja sequer requisitada depois do cancelamento.
  const runAbortController = new AbortController();

  // ONDA-022/P1-03 item 5: datasets não retêm mais linhas em memória — cada entidade grava um
  // spool JSONL em disco durante a paginação e só metadados (contagem/caminho) ficam em heap.
  const spooledDatasets: SpooledDatasetMeta[] = [];
  const countByEntity: Record<string, number> = {};
  // Retomada após restart (FIX-BITRIX-BATCH-2-20261215): o progresso persistido da tentativa
  // anterior (cursor `nextStart`, contagens, janela efetiva) é restaurado em vez de zerado.
  // Entidade `done` com spool íntegro é reaproveitada; entidade interrompida retoma do
  // cursor se o spool em disco bater exatamente com o progresso — qualquer divergência
  // refaz a entidade do zero (nunca duplicar/pular). Progresso legado sem janela efetiva
  // persistida não retoma por cursor (filtro não reconstruível com segurança).
  const previousProgress =
    (run.progress as { entities?: ExtractionEntityProgress[] } | null)?.entities ?? [];
  const progressEntities: ExtractionEntityProgress[] = entities.map((entity) => {
    const previous = previousProgress.find((entry) => entry.entity === entity);
    if (!previous) {
      return { entity, status: 'pending', processed: 0, pagesScanned: 0, pagesExhausted: false };
    }
    return {
      ...previous,
      entity,
      status: previous.status === 'done' ? 'done' : 'pending',
      processed: previous.processed ?? 0,
      pagesScanned: previous.pagesScanned ?? 0,
      pagesExhausted: previous.pagesExhausted ?? false,
    };
  });
  let totalCount = 0;
  let wasCancelled = false;
  // Entidades que pararam de paginar por causa do teto de segurança (`PAGE_SAFETY_CAP`), não por
  // terem esgotado o portal — bloqueador #12 de /AGENTS.md ("Extrações Bitrix incompletas
  // tratadas como recurso final"). Antes desta correção, isso só virava `logger.warn` (achado real
  // desta auditoria): a linha terminava com `status: 'completed'` idêntico a uma extração que de
  // fato esgotou o portal, sem nenhum sinal na tela nem métrica agregada.
  const incompleteEntities: string[] = [];
  // Idem para quota de bytes do spool em modo enforce (DSP-H50-SPOOL-QUOTA-20261218):
  // página recusada não é falha da run — entidade fecha com o já gravado e a run é PARCIAL.
  const quotaIncompleteEntities: string[] = [];

  for (const entity of entities) {
    if (await isCancelled(organizationId, runId)) {
      runAbortController.abort();
      wasCancelled = true;
      break;
    }

    const entry = progressEntities.find((p) => p.entity === entity);
    if (!entry) continue; // não deveria acontecer — entities e progressEntities vêm da mesma lista

    // Entidade já concluída numa tentativa anterior com spool íntegro: reaproveita sem
    // chamar o Bitrix de novo. Spool ausente/divergente cai para reextração completa.
    if (entry.status === 'done') {
      const spoolInfo = await inspectEntitySpool(organizationId, runId, entity);
      if (spoolInfo.exists && spoolInfo.rowCount === entry.processed) {
        spooledDatasets.push({
          entity,
          label: EXTRACTION_ENTITY_SPECS[entity].label,
          rowCount: spoolInfo.rowCount,
          spoolPath: spoolInfo.spoolPath,
        });
        countByEntity[entity] = entry.processed;
        totalCount += entry.processed;
        if (!entry.pagesExhausted) incompleteEntities.push(entity);
        logger.info(
          { organizationId, runId, entity, processed: entry.processed },
          '[bitrix] Entidade já concluída em tentativa anterior reaproveitada do spool',
        );
        continue;
      }
      entry.status = 'pending';
      entry.processed = 0;
      entry.pagesScanned = 0;
      entry.pagesExhausted = false;
      entry.nextStart = null;
      entry.checkpointTo = undefined;
    }

    entry.status = 'running';
    await persistProgress(organizationId, runId, progressEntities, totalCount, countByEntity);

    const select = resolveSelect(entity, fields);

    // Checkpoint incremental: `run.connectionId` já foi validado como não-nulo acima (é
    // pré-requisito para termos `webhookUrl`), garantido pelo `throw` anterior a este loop.
    const hasPersistedWindow = entry.effectiveFrom !== undefined && entry.effectiveTo !== undefined;
    const mayResumeCursor =
      hasPersistedWindow &&
      entry.nextStart != null &&
      entry.nextStart > 0 &&
      entry.processed > 0 &&
      entry.pagesScanned < PAGE_SAFETY_CAP;
    let effectiveRange: PeriodRange | null;
    if (mayResumeCursor) {
      // Mesmo filtro da tentativa interrompida — o cursor só é válido neste conjunto.
      effectiveRange =
        entry.effectiveFrom === null && entry.effectiveTo === null
          ? null
          : {
              from: new Date(entry.effectiveFrom ?? 0),
              to: new Date(entry.effectiveTo ?? runNow),
            };
    } else {
      const checkpoint = await findEntityCheckpoint(
        organizationId,
        run.connectionId as string,
        entity,
        filters.period,
        runId,
        filters,
      );
      effectiveRange = applyCheckpoint(periodRange, checkpoint, runNow);
      if (checkpoint) {
        entry.resumedFrom = checkpoint.toISOString();
        logger.info(
          { organizationId, runId, entity, resumedFrom: entry.resumedFrom },
          '[bitrix] Extração retomando de checkpoint incremental — não reprocessando o período inteiro',
        );
      }
      entry.effectiveFrom = effectiveRange ? effectiveRange.from.toISOString() : null;
      entry.effectiveTo = effectiveRange ? effectiveRange.to.toISOString() : null;
      entry.processed = 0;
      entry.pagesScanned = 0;
      entry.nextStart = null;
    }
    const filter = buildFilter(entity, filters, effectiveRange);

    let entitySuccess = false;
    let entityAttempt = 1;
    const maxEntityAttempts = 2;
    // Retomada por cursor (FIX-BITRIX-BATCH-20261215): estado do segmento já gravado no spool.
    // Só é aproveitado quando a falha foi na BUSCA da página seguinte (cursor já avançou além
    // de tudo que está no spool); falha ao GRAVAR uma página marca `spoolUnsafe` e a
    // retentativa volta ao comportamento antigo (trunca e refaz a entidade) para nunca
    // duplicar registros de uma escrita parcial.
    let resumeStart = 0;
    let resumeRows = 0;
    let resumePages = 0;
    let spoolUnsafe = false;
    if (mayResumeCursor) {
      const spoolInfo = await inspectEntitySpool(organizationId, runId, entity);
      if (spoolInfo.exists && spoolInfo.rowCount > entry.processed) {
        // Crash entre gravar a página no spool e persistir o progresso: as linhas além do
        // cursor persistido seriam duplicadas na retomada — trunca para o ponto conhecido.
        await truncateEntitySpool(organizationId, runId, entity, entry.processed);
        spoolInfo.rowCount = entry.processed;
      }
      if (spoolInfo.exists && spoolInfo.rowCount === entry.processed) {
        resumeStart = entry.nextStart as number;
        resumeRows = entry.processed;
        resumePages = entry.pagesScanned;
        logger.info(
          { organizationId, runId, entity, resumeStart, resumeRows, resumePages },
          '[bitrix] Retomando entidade do cursor persistido após restart — sem refazer páginas gravadas',
        );
      } else {
        logger.warn(
          {
            organizationId,
            runId,
            entity,
            processed: entry.processed,
            spoolRowCount: spoolInfo.rowCount,
            spoolExists: spoolInfo.exists,
          },
          '[bitrix] Spool divergente do progresso persistido — refazendo entidade do zero',
        );
        entry.processed = 0;
        entry.pagesScanned = 0;
        entry.nextStart = null;
      }
    }

    while (entityAttempt <= maxEntityAttempts && !entitySuccess) {
      const resuming = resumeRows > 0 && resumeStart > 0 && !spoolUnsafe;
      const spool = await openEntitySpoolWriter(organizationId, runId, entity, {
        append: resuming,
        initialRowCount: resuming ? resumeRows : 0,
      });
      let segmentPages = 0;
      try {
        const { totalRows, pagesScanned, pagesExhausted, cancelled } = await extractEntityPages(
          organizationId,
          webhookUrl,
          entity,
          filter,
          select,
          correlationId,
          async (processedSoFar, nextStart) => {
            segmentPages++;
            entry.processed = processedSoFar;
            entry.pagesScanned = resumePages + segmentPages;
            entry.nextStart = nextStart;
            await persistProgress(
              organizationId,
              runId,
              progressEntities,
              totalCount + processedSoFar,
              countByEntity,
            );
            const cancelled = await isCancelled(organizationId, runId);
            if (cancelled) runAbortController.abort(); // propaga às chamadas HTTP em voo/seguintes
            return cancelled;
          },
          runAbortController.signal,
          async (pageRows) => {
            try {
              await spool.append(pageRows);
            } catch (err) {
              spoolUnsafe = true;
              throw err;
            }
          },
          {
            initialStart: resuming ? resumeStart : 0,
            initialTotalRows: resuming ? resumeRows : 0,
            maxPages: Math.max(PAGE_SAFETY_CAP - resumePages, 0),
          },
        );

        entry.pagesScanned = resumePages + pagesScanned;
        entry.pagesExhausted = pagesExhausted;
        entry.processed = totalRows;
        entry.status = cancelled ? 'pending' : 'done';
        countByEntity[entity] = totalRows;
        totalCount += totalRows;
        if (cancelled) {
          // Run cancelado — o spool parcial não alimenta nenhum arquivo; remove do disco.
          await spool.discard();
        } else {
          const closed = await spool.close();
          spooledDatasets.push({
            entity,
            label: EXTRACTION_ENTITY_SPECS[entity].label,
            rowCount: closed.rowCount,
            spoolPath: closed.spoolPath,
            sizeBytes: closed.sizeBytes,
          });
        }

        // Só avança o checkpoint quando a entidade de fato esgotou o portal sem cancelamento —
        // uma entidade que bateu no teto de segurança (`pagesExhausted: false`) ainda tem
        // registros não vistos dentro do próprio período pedido; gravar um checkpoint aqui
        // faria uma futura retomada PULAR esses registros nunca lidos, não só evitar reler os
        // já lidos. Sem cursor gravado, a próxima execução compatível simplesmente refaz o
        // período inteiro de novo para essa entidade (mesmo comportamento de hoje).
        if (pagesExhausted && !cancelled) {
          entry.checkpointTo = (effectiveRange?.to ?? runNow).toISOString();
        }

        await persistProgress(organizationId, runId, progressEntities, totalCount, countByEntity);

        if (!pagesExhausted && !cancelled) {
          incompleteEntities.push(entity);
          bitrixExtractionPartialTotal.inc({ tenant: organizationId, entity });
          logger.warn(
            { organizationId, runId, entity, pagesScanned },
            '[bitrix] Extração atingiu o teto de segurança de páginas antes de esgotar o portal — contagem desta entidade é parcial',
          );
        }
        if (cancelled) {
          wasCancelled = true;
        }
        entitySuccess = true;
      } catch (err: any) {
        // Cancelamento cooperativo (TAREFA-SANEAMENTO-046): o signal abortou porque a linha já
        // está 'cancelled' (gravado por cancelExtractionRun) — não é falha da extração. Mesmo
        // desfecho do cancelamento detectado entre páginas: nenhum arquivo gerado, histórico
        // preservado, sem incremento da métrica de falhas.
        if (err instanceof BitrixCallAbortedError) {
          await spool.discard().catch(() => undefined);
          entry.status = 'pending';
          entry.nextStart = null;
          wasCancelled = true;
          break;
        }
        if (err instanceof SpoolQuotaExceededError) {
          // Spool íntegro até a página anterior (a recusada não foi gravada): fecha e
          // aproveita o parcial, sem retentar (retentar cruzaria o mesmo teto) e sem
          // descartar. Checkpoint não avança (pagesExhausted=false), como no teto de páginas.
          const closed = await spool.close();
          entry.pagesScanned = resumePages + segmentPages;
          entry.pagesExhausted = false;
          entry.processed = closed.rowCount;
          entry.status = 'done';
          countByEntity[entity] = closed.rowCount;
          totalCount += closed.rowCount;
          spooledDatasets.push({
            entity,
            label: EXTRACTION_ENTITY_SPECS[entity].label,
            rowCount: closed.rowCount,
            spoolPath: closed.spoolPath,
            sizeBytes: closed.sizeBytes,
          });
          incompleteEntities.push(entity);
          quotaIncompleteEntities.push(entity);
          bitrixExtractionPartialTotal.inc({ tenant: organizationId, entity });
          logger.warn(
            {
              organizationId,
              runId,
              entity,
              scope: err.scope,
              limitBytes: err.limitBytes,
              usedBytes: err.usedBytes,
            },
            '[bitrix] Extração atingiu o teto de bytes do spool (enforce) — contagem desta entidade é parcial',
          );
          await persistProgress(organizationId, runId, progressEntities, totalCount, countByEntity);
          entitySuccess = true;
          break;
        }
        const isDefinitive =
          err instanceof BitrixDefinitiveError ||
          err?.statusCode === 401 ||
          err?.statusCode === 403 ||
          err?.statusCode === 400;

        if (
          isDefinitive ||
          entityAttempt >= maxEntityAttempts ||
          (await isCancelled(organizationId, runId))
        ) {
          await spool.discard().catch(() => undefined);
          entry.status = 'error';
          entry.error = err instanceof Error ? err.message : String(err);
          await persistProgress(organizationId, runId, progressEntities, totalCount, countByEntity);
          await failRun(organizationId, runId, entry.error, entity);
          return;
        }

        // Fecha (não descarta) o spool quando o cursor já avançou além das páginas gravadas:
        // a retentativa retoma do `nextStart` em modo append. Sem cursor aproveitável ou com
        // escrita parcial (`spoolUnsafe`), descarta e refaz a entidade do zero.
        if (!spoolUnsafe && entry.nextStart != null && entry.processed > 0) {
          await spool.close().catch(() => undefined);
          resumeStart = entry.nextStart;
          resumeRows = entry.processed;
          resumePages += segmentPages;
        } else {
          await spool.discard().catch(() => undefined);
          resumeStart = 0;
          resumeRows = 0;
          resumePages = 0;
          spoolUnsafe = false;
          entry.nextStart = null;
        }
        logger.warn(
          {
            organizationId,
            runId,
            entity,
            entityAttempt,
            maxEntityAttempts,
            resumeStart,
            resumeRows,
            err,
          },
          '[bitrix] Falha transitória na entidade durante extração — retentando com backoff (do cursor, quando aproveitável)',
        );
        bitrixExtractionRetriesTotal.inc({ tenant: organizationId, entity });
        await waitExtractionRetryBackoff(entityAttempt);
        entityAttempt++;
      }
    }

    if (wasCancelled) {
      break;
    }
  }

  if (wasCancelled) {
    logger.info(
      { organizationId, runId, correlationId },
      '[bitrix] Extração cancelada durante o processamento — nenhum arquivo gerado, contagem parcial preservada no histórico.',
    );
    return; // cancelExtractionRun já gravou status='cancelled'/cancelledAt — nada a sobrescrever aqui
  }

  // status='completed_partial' (valor de enum próprio — ver handoff
  // `.agents/handoffs/roadmap-v2-onda-1/06-para-01-status-extracao-parcial.md`, resolvido) sinaliza
  // que a extração terminou e gerou arquivo utilizável, mas não esgotou o portal para ao menos uma
  // entidade. `errorMessage` continua preenchido com o texto legível exibido na tela.
  const pageCapEntities = incompleteEntities.filter((e) => !quotaIncompleteEntities.includes(e));
  const partialReasons: string[] = [];
  if (pageCapEntities.length > 0) {
    partialReasons.push(
      `${pageCapEntities.map((e) => EXTRACTION_ENTITY_SPECS[e as BitrixExtractionEntity].label).join(', ')} atingiu o teto de segurança de páginas (${PAGE_SAFETY_CAP}) antes de esgotar o portal`,
    );
  }
  if (quotaIncompleteEntities.length > 0) {
    partialReasons.push(
      `${quotaIncompleteEntities.map((e) => EXTRACTION_ENTITY_SPECS[e as BitrixExtractionEntity].label).join(', ')} atingiu o teto de armazenamento da extração (quota de bytes do spool) antes de esgotar o portal`,
    );
  }
  const partialWarning =
    partialReasons.length > 0
      ? `Extração concluída, mas PARCIAL: ${partialReasons.join('; ')} — pode haver mais registros no Bitrix24 além dos capturados nesta execução. Rode uma nova extração com um filtro de período mais estreito para cobrir o restante.`
      : null;

  try {
    const files = await generateFiles(organizationId, runId, spooledDatasets);
    // Update condicional (FIX-BITRIX-BATCH-20261215): só finaliza se a linha continua
    // `running` DESTA organização. Um cancelamento durante `generateFiles` não pode ser
    // sobrescrito para completed/completed_partial (liberaria download de run cancelado).
    const finalized = await prisma.bitrixExtractionRun.updateMany({
      where: { id: runId, organizationId, status: 'running' },
      data: {
        status: partialWarning ? 'completed_partial' : 'completed',
        completedAt: new Date(),
        totalCount,
        countByEntity: countByEntity as unknown as Prisma.InputJsonValue,
        progress: { entities: progressEntities } as unknown as Prisma.InputJsonValue,
        files: files as unknown as Prisma.InputJsonValue,
        errorMessage: partialWarning,
      },
    });
    if (finalized.count !== 1) {
      logger.warn(
        { organizationId, runId, correlationId, totalCount },
        '[bitrix] Extração não finalizada: status mudou durante a geração de arquivos (cancelamento concorrente preservado)',
      );
      // Arquivos gerados de run cancelada não ficam órfãos em disco (dado pessoal sem dono
      // no histórico) — download já é bloqueado pelo status, isto fecha a retenção.
      await deleteExtractionRunFiles(organizationId, runId).catch((err) =>
        logger.warn(
          { err, organizationId, runId },
          '[bitrix] Falha ao limpar arquivos de extração cancelada na finalização',
        ),
      );
      return;
    }
    if (partialWarning) {
      logger.warn(
        { organizationId, runId, correlationId, totalCount, incompleteEntities },
        '[bitrix] Extração concluída de forma PARCIAL — registrado em errorMessage para ficar visível na tela',
      );
    } else {
      logger.info(
        { organizationId, runId, correlationId, totalCount },
        '[bitrix] Extração concluída',
      );
    }
  } catch (err: any) {
    await failRun(organizationId, runId, err instanceof Error ? err.message : String(err), 'run');
  }
}

export async function createExtractionRun(
  organizationId: string,
  userId: string,
  input: CreateExtractionRunInput,
) {
  if (!input.connectionId) throw new AppError('Informe qual portal Bitrix24 extrair.', 400);
  await getConnectionWebhookUrl(organizationId, input.connectionId); // valida tenant + existência da conexão

  const entities = Array.from(new Set(input.entities || []));
  if (entities.length === 0)
    throw new AppError('Selecione ao menos uma entidade para extrair.', 400);
  const invalid = entities.filter((e) => !isExtractionEntity(e));
  if (invalid.length > 0) {
    throw new AppError(
      `Entidade(s) desconhecida(s): ${invalid.join(', ')}. Válidas: ${ALL_EXTRACTION_ENTITIES.join(', ')}.`,
      400,
    );
  }

  // FIX-BITRIX-BATCH-8: `fields` ia cru para o `select` do Bitrix — chave de entidade
  // desconhecida, nome de campo malformado ou lista gigante só falhavam (ou pesavam) na
  // execução em segundo plano. Validação síncrona com teto por entidade.
  const FIELD_NAME_REGEX = /^[A-Za-z0-9_*]+$/;
  const MAX_FIELDS_PER_ENTITY = 200;
  for (const [entity, requested] of Object.entries(input.fields ?? {})) {
    if (!isExtractionEntity(entity)) {
      throw new AppError(`Campos informados para entidade desconhecida: ${entity}.`, 400);
    }
    if (!Array.isArray(requested) || requested.length > MAX_FIELDS_PER_ENTITY) {
      throw new AppError(
        `Lista de campos inválida para ${entity} (máximo ${MAX_FIELDS_PER_ENTITY}).`,
        400,
      );
    }
    const invalidField = requested.find(
      (field) => typeof field !== 'string' || !FIELD_NAME_REGEX.test(field),
    );
    if (invalidField !== undefined) {
      throw new AppError(`Nome de campo inválido para ${entity}: ${String(invalidField)}.`, 400);
    }
  }

  // FIX-BATCH-10: filtros iam crus ao Bitrix — id não numérico, stage malformado ou busca
  // gigante só falhavam/pesavam na execução em segundo plano. Validação síncrona.
  const { categoryId, stageId, assignedById, search } = input.filters ?? {};
  for (const [name, value] of [
    ['categoryId', categoryId],
    ['assignedById', assignedById],
  ] as const) {
    if (value !== undefined && !/^\d+$/.test(String(value))) {
      throw new AppError(`Filtro ${name} inválido: informe um id numérico.`, 400);
    }
  }
  if (stageId !== undefined && !/^[A-Za-z0-9_:-]{1,64}$/.test(String(stageId))) {
    throw new AppError('Filtro stageId inválido.', 400);
  }
  if (search !== undefined && (typeof search !== 'string' || search.length > 200)) {
    throw new AppError('Filtro search inválido (máximo 200 caracteres).', 400);
  }

  const period = input.filters?.period;
  if (!EXTRACTION_PERIODS.includes(period as BitrixExtractionPeriod)) {
    throw new AppError(`Período inválido. Válidos: ${EXTRACTION_PERIODS.join(', ')}.`, 400);
  }
  try {
    // Falha rápido (400 síncrono) em vez de só descobrir o período inválido na execução em
    // segundo plano, onde o único jeito de a pessoa saber seria reabrir o histórico.
    resolvePeriodRange(period as BitrixExtractionPeriod, {
      from: input.filters.customFrom,
      to: input.filters.customTo,
    });
  } catch (err: any) {
    if (err instanceof InvalidExtractionPeriodError) throw new AppError(err.message, 400);
    throw err;
  }

  // FIX-BITRIX-BATCH-6: uma extração ativa por organização+conexão — clique duplo/retry de
  // rede não dispara duas cargas massivas simultâneas contra o mesmo webhook (dobra chamadas,
  // disputa pacing e gera arquivos duplicados). Sem índice único no schema (fora do escopo),
  // resta uma janela de corrida estreita entre a checagem e o create, declarada.
  const activeRun = await prisma.bitrixExtractionRun.findFirst({
    where: {
      organizationId,
      connectionId: input.connectionId,
      status: { in: ['queued', 'running'] },
    },
    select: { id: true, status: true },
  });
  if (activeRun) {
    throw new AppError(
      'Já existe uma extração em andamento para este portal. Aguarde a conclusão ou cancele-a antes de iniciar outra.',
      409,
    );
  }

  const correlationId = randomUUID();
  const run = await prisma.bitrixExtractionRun.create({
    data: {
      organizationId,
      connectionId: input.connectionId,
      requestedBy: userId,
      entities,
      fields: (input.fields ?? {}) as unknown as Prisma.InputJsonValue,
      filters: input.filters as unknown as Prisma.InputJsonValue,
      status: 'queued',
      correlationId,
      schemaVersion: BITRIX_FIELD_MAP_VERSION,
    },
  });

  await AuditService.log({
    action: 'CREATE',
    entity: 'BitrixExtractionRun',
    entityId: run.id,
    tenantId: organizationId,
    afterState: { entities, connectionId: input.connectionId, period },
  });

  // Fire-and-forget dentro do próprio contexto de tenant da requisição (ver nota de arquitetura
  // no topo do arquivo) — mesmo padrão de `pushLeadToBitrix`. O `.catch` aqui é só uma rede de
  // segurança para um bug de programação genuíno (algo que escapou de todos os try/catch
  // internos de `executeExtractionRun`); o caminho normal de erro já grava status='failed'.
  void executeExtractionRun(organizationId, run.id).catch((err) => {
    logger.error(
      { err, organizationId, runId: run.id },
      '[bitrix] Execução da extração falhou de forma inesperada, fora do tratamento interno',
    );
  });

  return run;
}

export async function listExtractionRuns(organizationId: string, take = 50) {
  return prisma.bitrixExtractionRun.findMany({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    take: Number.isFinite(take) ? Math.min(Math.max(Math.floor(take), 1), 100) : 50,
  });
}

export async function getExtractionRun(organizationId: string, runId: string) {
  const run = await prisma.bitrixExtractionRun.findFirst({ where: { id: runId, organizationId } });
  if (!run) throw new AppError('Extração não encontrada.', 404);
  return run;
}

export async function cancelExtractionRun(organizationId: string, runId: string): Promise<void> {
  const { count } = await prisma.bitrixExtractionRun.updateMany({
    where: { id: runId, organizationId, status: { in: ['queued', 'running'] } },
    data: { status: 'cancelled', cancelledAt: new Date() },
  });
  if (count === 0) {
    const existing = await prisma.bitrixExtractionRun.findFirst({
      where: { id: runId, organizationId },
      select: { id: true },
    });
    if (!existing) throw new AppError('Extração não encontrada.', 404);
    throw new AppError('Esta extração já foi finalizada — não é possível cancelar.', 400);
  }
  await AuditService.log({
    action: 'UPDATE',
    entity: 'BitrixExtractionRun',
    entityId: runId,
    tenantId: organizationId,
    afterState: { status: 'cancelled' },
  });
}

/** Remove os arquivos gerados + a linha de histórico — a exclusão de uma extração precisa apagar o arquivo, não só o registro (ver handoff do schema, seção LGPD). */
export async function deleteExtractionRun(organizationId: string, runId: string): Promise<void> {
  const run = await prisma.bitrixExtractionRun.findFirst({
    where: { id: runId, organizationId },
    select: { id: true, status: true },
  });
  if (!run) throw new AppError('Extração não encontrada.', 404);
  // FIX-BATCH-9: excluir run ativa apagava arquivos/linha mas o executor continuava e
  // regenerava spool/arquivos órfãos com dado pessoal após a exclusão (LGPD). Exige cancelar
  // antes; a exclusão da linha é condicional e vem antes da remoção dos arquivos, para um
  // retry concorrente não perder os arquivos de uma run que voltou a ficar ativa.
  if (run.status === 'queued' || run.status === 'running') {
    throw new AppError('Cancele a extração em andamento antes de excluí-la.', 409);
  }
  const deleted = await prisma.bitrixExtractionRun.deleteMany({
    where: { id: runId, organizationId, status: { notIn: ['queued', 'running'] } },
  });
  if (deleted.count !== 1) {
    throw new AppError('Cancele a extração em andamento antes de excluí-la.', 409);
  }
  await deleteExtractionRunFiles(organizationId, runId);
  await prisma.bitrixExtractionRun.deleteMany({ where: { id: runId, organizationId } });
  await AuditService.log({
    action: 'DELETE',
    entity: 'BitrixExtractionRun',
    entityId: runId,
    tenantId: organizationId,
  });
}

export async function downloadExtractionFile(
  organizationId: string,
  runId: string,
  format: ExtractionFileFormat,
  entity?: string,
): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  const run = await prisma.bitrixExtractionRun.findFirst({ where: { id: runId, organizationId } });
  if (!run) throw new AppError('Extração não encontrada.', 404);
  if (run.status !== 'completed' && run.status !== 'completed_partial') {
    throw new AppError('Esta extração ainda não foi concluída — não há arquivo para baixar.', 400);
  }

  const files = (run.files as unknown as ExtractionFileMeta[] | null) ?? [];
  // CSV é sempre por entidade (uma aba não faz sentido fora de uma planilha); JSON/XLSX são
  // sempre o pacote consolidado — mesmo quando `entity` é passado por engano, ignora.
  const wantedEntity = format === 'csv' ? (entity ?? null) : null;
  const meta = files.find((f) => f.format === format && f.entity === wantedEntity);
  if (!meta) {
    throw new AppError(
      format === 'csv' && !entity
        ? 'Informe a entidade para baixar em CSV (um arquivo por entidade extraída).'
        : 'Arquivo não encontrado para este formato/entidade nesta extração.',
      400,
    );
  }

  const buffer = await readExtractionFile(organizationId, runId, meta.filename);
  if (!buffer) {
    throw new AppError(
      'Arquivo não está mais disponível neste servidor (armazenamento efêmero) — gere a extração novamente.',
      410,
    );
  }

  const contentType =
    format === 'csv'
      ? 'text/csv; charset=utf-8'
      : format === 'json'
        ? 'application/json; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return { buffer, filename: meta.filename, contentType };
}

/**
 * Retenta uma extração que falhou, foi cancelada ou terminou de forma parcial.
 * Valida autorização de tenant, limpa arquivos antigos, redefine status para 'queued',
 * registra auditoria e reinicia a execução em segundo plano.
 */
export async function retryExtractionRun(organizationId: string, runId: string) {
  const run = await prisma.bitrixExtractionRun.findFirst({
    where: { id: runId, organizationId },
  });
  if (!run) throw new AppError('Extração não encontrada.', 404);

  if (run.status === 'running' || run.status === 'queued') {
    throw new AppError('Esta extração já está em andamento ou na fila.', 400);
  }

  if (!run.connectionId) {
    throw new AppError('Extração sem conexão Bitrix24 associada.', 400);
  }
  // Valida que a conexão ainda existe e pertence à organização
  await getConnectionWebhookUrl(organizationId, run.connectionId);

  // Remove só os arquivos finais anteriores; o spool é preservado para a retomada por
  // cursor reaproveitar páginas já gravadas (FIX-BITRIX-BATCH-4). Spool divergente do
  // progresso é detectado na execução e a entidade é refeita — nunca duplicada.
  try {
    await deleteExtractionGeneratedFiles(organizationId, runId);
  } catch (err) {
    logger.warn(
      { err, runId, organizationId },
      '[bitrix] Falha ao limpar arquivos anteriores antes do retry',
    );
  }

  // Update condicional (FIX-BITRIX-BATCH-20261215): entre a leitura acima e esta escrita,
  // outro retry pode ter reenfileirado a mesma run — só vence quem ainda encontra um status
  // terminal DESTA organização; o perdedor recebe o mesmo erro de "já em andamento".
  const requeued = await prisma.bitrixExtractionRun.updateMany({
    where: {
      id: runId,
      organizationId,
      status: { in: ['completed', 'completed_partial', 'failed', 'cancelled'] },
    },
    data: {
      status: 'queued',
      errorMessage: null,
      completedAt: null,
      cancelledAt: null,
      startedAt: null,
    },
  });
  if (requeued.count !== 1) {
    throw new AppError('Esta extração já está em andamento ou na fila.', 400);
  }
  const updatedRun = {
    ...run,
    status: 'queued' as const,
    errorMessage: null,
    completedAt: null,
    cancelledAt: null,
    startedAt: null,
  };

  await AuditService.log({
    action: 'UPDATE',
    entity: 'BitrixExtractionRun',
    entityId: runId,
    tenantId: organizationId,
    afterState: { status: 'queued', retry: true, previousAttempts: run.attempts },
  });

  bitrixExtractionRetriesTotal.inc({ tenant: organizationId, entity: 'run' });

  void executeExtractionRun(organizationId, runId).catch((err) => {
    logger.error(
      { err, organizationId, runId },
      '[bitrix] Retentativa da extração falhou de forma inesperada, fora do tratamento interno',
    );
  });

  return updatedRun;
}

const DEFAULT_STUCK_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutos
const MAX_RUN_ATTEMPTS = 3;

/**
 * Reconcilia extrações que ficaram presas com status 'running'
 * (por exemplo, devido a reinício do processo HTTP, crash ou timeout).
 * Se a extração estiver presa por mais de stuckTimeoutMs:
 * - Se attempts < MAX_RUN_ATTEMPTS: reenfileira com status 'queued' para retry automático.
 * - Se attempts >= MAX_RUN_ATTEMPTS: marca como 'failed' com mensagem informativa.
 */
export async function reconcileStuckRuns(
  organizationId?: string,
  stuckTimeoutMs = DEFAULT_STUCK_TIMEOUT_MS,
): Promise<{ reconciledCount: number; retriedCount: number; failedCount: number }> {
  const cutoff = new Date(Date.now() - stuckTimeoutMs);
  // Heartbeat (FIX-BITRIX-BATCH-20261215): `persistProgress` grava progresso a cada página,
  // o que renova `updatedAt` (@updatedAt). Run longa ainda progredindo tem `startedAt` antigo
  // mas `updatedAt` recente — só é "presa" quem não progride há `stuckTimeoutMs`. Sem isto, o
  // reconciliador duplicava extração legítima longa disputando o mesmo spool.
  const where: Prisma.BitrixExtractionRunWhereInput = {
    status: 'running',
    startedAt: { lte: cutoff },
    updatedAt: { lte: cutoff },
  // FIX-BITRIX-BATCH-5: além de `running` presa, run `queued` órfã (processo morreu entre
  // criar/reenfileirar e o claim, sem worker de fila) também é reconciliada — antes ficava
  // em `queued` para sempre. O claim atômico queued->running protege o redisparo duplicado.
    OR: [
      { status: 'running', startedAt: { lte: cutoff }, updatedAt: { lte: cutoff } },
      { status: 'queued', updatedAt: { lte: cutoff } },
    ],
    ...(organizationId ? { organizationId } : {}),
  };

  const stuckRuns = await prisma.bitrixExtractionRun.findMany({
    where,
    select: { id: true, organizationId: true, attempts: true, correlationId: true, status: true },
  });

  let retriedCount = 0;
  let failedCount = 0;

  for (const run of stuckRuns) {
    if (run.status === 'queued') {
      if ((run.attempts ?? 0) < MAX_RUN_ATTEMPTS) {
        bitrixExtractionRetriesTotal.inc({ tenant: run.organizationId, entity: 'run' });
        void executeExtractionRun(run.organizationId, run.id).catch((err) =>
          logger.error(
            { err, organizationId: run.organizationId, runId: run.id },
            '[bitrix] Redisparo de extração queued órfã falhou de forma inesperada',
          ),
        );
        retriedCount++;
      } else {
        const failed = await prisma.bitrixExtractionRun.updateMany({
          where: {
            id: run.id,
            organizationId: run.organizationId,
            status: 'queued',
            updatedAt: { lte: cutoff },
          },
          data: {
            status: 'failed',
            errorMessage: `Extração interrompida após ${run.attempts} tentativas (timeout ou reinício do servidor).`,
            completedAt: new Date(),
          },
        });
        if (failed.count === 1) {
          bitrixExtractionFailuresTotal.inc({ tenant: run.organizationId, entity: 'run' });
          failedCount++;
        }
      }
      continue;
    }
    if ((run.attempts ?? 0) < MAX_RUN_ATTEMPTS) {
      // Update condicional com o MESMO critério de "presa": se a run voltou a progredir (ou
      // outro reconciliador já a reenfileirou) entre a leitura e esta escrita, count=0 e nada
      // é disparado — reconciliação única mesmo sob concorrência.
      const requeued = await prisma.bitrixExtractionRun.updateMany({
        where: {
          id: run.id,
          organizationId: run.organizationId,
          status: 'running',
          startedAt: { lte: cutoff },
          updatedAt: { lte: cutoff },
        },
        data: {
          status: 'queued',
          errorMessage: `Execução anterior interrompida (timeout ou reinício). Reenfileirada automaticamente (tentativa ${(run.attempts ?? 0) + 1} de ${MAX_RUN_ATTEMPTS}).`,
          startedAt: null,
        },
      });
      if (requeued.count !== 1) continue;
      bitrixExtractionRetriesTotal.inc({ tenant: run.organizationId, entity: 'run' });
      void executeExtractionRun(run.organizationId, run.id).catch((err) =>
        logger.error(
          { err, organizationId: run.organizationId, runId: run.id },
          '[bitrix] Reexecução reconciliada falhou de forma inesperada',
        ),
      );
      retriedCount++;
    } else {
      const failed = await failRun(
        run.organizationId,
        run.id,
        `Extração interrompida após ${run.attempts} tentativas (timeout ou reinício do servidor).`,
        'run',
        cutoff,
      );
      if (failed) failedCount++;
    }
  }

  return {
    reconciledCount: stuckRuns.length,
    retriedCount,
    failedCount,
  };
}
