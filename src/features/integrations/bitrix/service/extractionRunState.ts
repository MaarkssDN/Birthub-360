import type { Prisma } from '@prisma/client';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import type { ExtractionEntityProgress } from './extractionCheckpoint.js';
import { type ExtractionFileFormat, writeExtractionFile } from './extractionFiles.js';
import {
  buildXlsxWorkbookFromSpools,
  deleteExtractionSpool,
  type SpooledDatasetMeta,
  writeCsvFromSpool,
  writeJsonFromSpools,
} from './extractionSpool.js';
import { bitrixExtractionFailuresTotal } from './metrics.js';

// Estado persistido de uma run de extração Bitrix — extraído de `extraction.ts`
// (hotspot >1000 linhas, gate check:hotspots do PR #1414) sem mudança de comportamento:
// cancelamento, progresso, falha terminal e geração dos arquivos finais a partir dos spools.

export interface ExtractionFileMeta {
  format: ExtractionFileFormat;
  /** `null` = arquivo consolidado (todas as entidades, ver JSON/XLSX abaixo). CSV é sempre por entidade. */
  entity: string | null;
  filename: string;
  sizeBytes: number;
  generatedAt: string;
}

export async function isCancelled(organizationId: string, runId: string): Promise<boolean> {
  const row = await prisma.bitrixExtractionRun.findFirst({
    where: { id: runId, organizationId },
    select: { status: true },
  });
  return row?.status === 'cancelled';
}

export async function persistProgress(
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

export async function failRun(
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

export async function generateFiles(
  organizationId: string,
  runId: string,
  datasets: SpooledDatasetMeta[],
): Promise<ExtractionFileMeta[]> {
  const files: ExtractionFileMeta[] = [];
  const now = new Date().toISOString();

  // ONDA-022/P1-03 item 5: CSV/JSON são gerados em STREAMING a partir dos spools em disco —
  // o conteúdo nunca é montado inteiro em heap. XLSX continua O(n) por natureza do formato
  // (limitação documentada em extractionSpool.ts).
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
  const xlsxBuffer = await buildXlsxWorkbookFromSpools(datasets);
  const xlsxMeta = await writeExtractionFile(organizationId, runId, xlsxFilename, xlsxBuffer);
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
