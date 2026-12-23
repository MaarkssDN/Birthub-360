import fs from 'node:fs/promises';
import path from 'node:path';
import { logger } from '../../../../lib/logger.js';

/**
 * Reconciliação disco×banco de órfãos do storage de extrações Bitrix
 * (DSP-H50-SPOOL-ORFAOS-EXEC-20261218, plano h50-spool-orfaos-plano-2026-12-17.md).
 *
 * O expurgo LGPD é dirigido pelo banco: dir `<storage>/<org>/<run>` sem linha alcançável
 * (org removida com Cascade, run apagada por outra via, restore parcial, linha já expurgada
 * com dir restaurado) nunca é apagado, mesmo com PII em claro. Esta varredura lista o disco
 * (só metadados — nunca lê conteúdo), cruza com o banco e classifica:
 *  A dir sem linha · B linha expurgada com dir · C `.truncate-tmp` órfão ·
 *  D run queued/running (NUNCA apagar) · E entrada não conforme/symlink (só reportar).
 * Classe F (storage root antigo) fica fora do automático: inventário manual ao trocar a env.
 *
 * Salvaguardas: flag própria default DESLIGADA (quem chama decide via env), dry-run default
 * LIGADO (só reporta; remoção exige desligar o dry-run explicitamente), idade mínima pelo
 * mtime mais recente > retenção vigente, nome validado + caminho dentro da raiz, teto por
 * varredura, symlink nunca seguido (lstat), erro num dir não interrompe os demais.
 */

export type OrphanClass = 'A' | 'B' | 'C' | 'D' | 'E';

export interface OrphanRunRow {
  id: string;
  status: string;
  purgedAt: Date | string | null;
}

export interface OrphanFinding {
  orphanClass: OrphanClass;
  organizationId: string;
  runId: string | null;
  /** Nome da entrada (classe C/E) — nunca conteúdo de arquivo. */
  entry: string | null;
  bytes: number;
  ageDays: number;
  action: 'removed' | 'would-remove' | 'preserved-young' | 'report-only' | 'deferred-cap';
}

export interface OrphanSweepResult {
  enabled: boolean;
  dryRun: boolean;
  scannedOrganizations: number;
  scannedRuns: number;
  removed: number;
  wouldRemove: number;
  preservedYoung: number;
  stuckRuns: number;
  nonConforming: number;
  deferred: number;
  errors: number;
  candidateBytes: number;
  findings: OrphanFinding[];
}

export interface OrphanSweepDeps {
  enabled: boolean;
  /** Default true: só reporta. Remoção real exige `dryRun: false` explícito. */
  dryRun?: boolean;
  storageRoot: string;
  retentionDays: number;
  batchSize?: number;
  now?: Date;
  listOrganizationIds: () => Promise<string[]>;
  listRuns: (organizationId: string, runIds: string[]) => Promise<OrphanRunRow[]>;
  /** Auditoria por remoção real (nunca em dry-run). */
  auditRemoval?: (finding: OrphanFinding) => Promise<void>;
}

const DEFAULT_BATCH_SIZE = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
// Ids do sistema são cuid; charset fechado recusa traversal/nome plantado antes de montar caminho.
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
// Temp de truncate: legado `.jsonl.truncate-tmp` e atual com sufixo único
// `-<pid>-<uuid>` (extractionSpool.truncateEntitySpool). Estrito de propósito:
// sufixo fora deste formato não é reconhecido como temp removível.
const TRUNCATE_TMP_PATTERN = /\.jsonl\.truncate-tmp(?:-\d+-[0-9a-fA-F-]{36})?$/;

function isInsideRoot(root: string, target: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(target);
  return resolved === resolvedRoot || resolved.startsWith(resolvedRoot + path.sep);
}

interface DirStats {
  bytes: number;
  newestMtimeMs: number;
}

/** Soma bytes e mtime mais recente sem seguir symlink e sem ler conteúdo. */
async function statTree(target: string): Promise<DirStats> {
  const stat = await fs.lstat(target);
  let bytes = stat.isFile() ? stat.size : 0;
  let newest = stat.mtimeMs;
  if (stat.isDirectory()) {
    for (const entry of await fs.readdir(target)) {
      const child = await statTree(path.join(target, entry));
      bytes += child.bytes;
      newest = Math.max(newest, child.newestMtimeMs);
    }
  }
  return { bytes, newestMtimeMs: newest };
}

export async function runExtractionOrphanSweep(deps: OrphanSweepDeps): Promise<OrphanSweepResult> {
  const dryRun = deps.dryRun ?? true;
  const result: OrphanSweepResult = {
    enabled: deps.enabled,
    dryRun,
    scannedOrganizations: 0,
    scannedRuns: 0,
    removed: 0,
    wouldRemove: 0,
    preservedYoung: 0,
    stuckRuns: 0,
    nonConforming: 0,
    deferred: 0,
    errors: 0,
    candidateBytes: 0,
    findings: [],
  };

  if (!deps.enabled) {
    logger.info(
      '[bitrix] Varredura de órfãos de extração DESLIGADA (BITRIX_EXTRACTION_ORPHAN_SWEEP_ENABLED=false) — disco e banco não consultados.',
    );
    return result;
  }

  const root = path.resolve(deps.storageRoot);
  const nowMs = (deps.now ?? new Date()).getTime();
  const minAgeMs = deps.retentionDays * DAY_MS;
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  let acted = 0;

  const record = (finding: OrphanFinding) => result.findings.push(finding);

  /** Aplica idade mínima + teto + dry-run a um candidato removível (A/B/C). */
  async function actOnCandidate(
    orphanClass: 'A' | 'B' | 'C',
    organizationId: string,
    runId: string,
    entry: string | null,
    target: string,
    stats: DirStats,
  ): Promise<void> {
    const ageMs = nowMs - stats.newestMtimeMs;
    const base = {
      orphanClass,
      organizationId,
      runId,
      entry,
      bytes: stats.bytes,
      ageDays: Math.floor(ageMs / DAY_MS),
    };
    if (ageMs <= minAgeMs) {
      result.preservedYoung++;
      record({ ...base, action: 'preserved-young' });
      return;
    }
    result.candidateBytes += stats.bytes;
    if (acted >= batchSize) {
      result.deferred++;
      record({ ...base, action: 'deferred-cap' });
      return;
    }
    acted++;
    if (dryRun) {
      result.wouldRemove++;
      record({ ...base, action: 'would-remove' });
      logger.info(
        { ...base, dryRun: true },
        '[bitrix] Órfão de extração seria removido (dry-run, nada apagado)',
      );
      return;
    }
    if (!isInsideRoot(root, target) || target === root) {
      result.errors++;
      logger.error(
        { organizationId, runId },
        '[bitrix] Caminho de órfão fora da raiz de storage — remoção recusada',
      );
      return;
    }
    await fs.rm(target, { recursive: true, force: true });
    const finding: OrphanFinding = { ...base, action: 'removed' };
    result.removed++;
    record(finding);
    logger.info({ ...base }, '[bitrix] Órfão de extração removido');
    if (deps.auditRemoval) {
      try {
        await deps.auditRemoval(finding);
      } catch (err) {
        result.errors++;
        logger.error(
          { err, organizationId, runId },
          '[bitrix] Falha ao auditar remoção de órfão (remoção já feita)',
        );
      }
    }
  }

  let orgEntries: string[];
  try {
    orgEntries = await fs.readdir(root);
  } catch (err: any) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return result;
    throw err;
  }

  const knownOrgIds = new Set(await deps.listOrganizationIds());

  for (const orgEntry of orgEntries) {
    const orgPath = path.join(root, orgEntry);
    try {
      const orgStat = await fs.lstat(orgPath);
      if (!orgStat.isDirectory() || !SAFE_ID.test(orgEntry)) {
        result.nonConforming++;
        record({
          orphanClass: 'E',
          organizationId: orgEntry,
          runId: null,
          entry: orgEntry,
          bytes: orgStat.isFile() ? orgStat.size : 0,
          ageDays: Math.floor((nowMs - orgStat.mtimeMs) / DAY_MS),
          action: 'report-only',
        });
        continue;
      }
      result.scannedOrganizations++;

      const runEntries = await fs.readdir(orgPath);
      const conformingRuns: string[] = [];
      for (const runEntry of runEntries) {
        const runStat = await fs.lstat(path.join(orgPath, runEntry));
        if (!runStat.isDirectory() || !SAFE_ID.test(runEntry)) {
          result.nonConforming++;
          record({
            orphanClass: 'E',
            organizationId: orgEntry,
            runId: null,
            entry: runEntry,
            bytes: runStat.isFile() ? runStat.size : 0,
            ageDays: Math.floor((nowMs - runStat.mtimeMs) / DAY_MS),
            action: 'report-only',
          });
          continue;
        }
        conformingRuns.push(runEntry);
      }

      const orgKnown = knownOrgIds.has(orgEntry);
      const rows = orgKnown ? await deps.listRuns(orgEntry, conformingRuns) : [];
      const rowById = new Map(rows.map((row) => [row.id, row]));

      for (const runId of conformingRuns) {
        result.scannedRuns++;
        const runPath = path.join(orgPath, runId);
        try {
          const row = rowById.get(runId);
          if (!orgKnown || !row) {
            await actOnCandidate('A', orgEntry, runId, null, runPath, await statTree(runPath));
            continue;
          }
          if (row.purgedAt) {
            await actOnCandidate('B', orgEntry, runId, null, runPath, await statTree(runPath));
            continue;
          }
          if (row.status === 'queued' || row.status === 'running') {
            const stats = await statTree(runPath);
            result.stuckRuns++;
            record({
              orphanClass: 'D',
              organizationId: orgEntry,
              runId,
              entry: null,
              bytes: stats.bytes,
              ageDays: Math.floor((nowMs - stats.newestMtimeMs) / DAY_MS),
              action: 'report-only',
            });
            continue;
          }
          // Run terminal não expurgada: o dir é do expurgo; só o temp de truncate é órfão (C).
          const spoolPath = path.join(runPath, 'spool');
          let spoolEntries: string[] = [];
          try {
            spoolEntries = await fs.readdir(spoolPath);
          } catch (err: any) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
          }
          for (const entry of spoolEntries) {
            if (!TRUNCATE_TMP_PATTERN.test(entry)) continue;
            const tmpPath = path.join(spoolPath, entry);
            const tmpStat = await fs.lstat(tmpPath);
            if (!tmpStat.isFile()) {
              result.nonConforming++;
              record({
                orphanClass: 'E',
                organizationId: orgEntry,
                runId,
                entry,
                bytes: 0,
                ageDays: Math.floor((nowMs - tmpStat.mtimeMs) / DAY_MS),
                action: 'report-only',
              });
              continue;
            }
            await actOnCandidate('C', orgEntry, runId, entry, tmpPath, {
              bytes: tmpStat.size,
              newestMtimeMs: tmpStat.mtimeMs,
            });
          }
        } catch (err) {
          result.errors++;
          logger.error(
            { err, organizationId: orgEntry, runId },
            '[bitrix] Falha ao processar dir de extração na varredura de órfãos — seguindo',
          );
        }
      }
    } catch (err) {
      result.errors++;
      logger.error(
        { err, organizationId: orgEntry },
        '[bitrix] Falha ao processar organização na varredura de órfãos — seguindo',
      );
    }
  }

  logger.info(
    {
      dryRun,
      scannedOrganizations: result.scannedOrganizations,
      scannedRuns: result.scannedRuns,
      removed: result.removed,
      wouldRemove: result.wouldRemove,
      preservedYoung: result.preservedYoung,
      stuckRuns: result.stuckRuns,
      nonConforming: result.nonConforming,
      deferred: result.deferred,
      errors: result.errors,
      candidateBytes: result.candidateBytes,
    },
    '[bitrix] Varredura de órfãos de extração concluída',
  );
  return result;
}
