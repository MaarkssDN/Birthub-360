// N13 — Backfill e re-sync guiado (52 Lino, Squad 50).
//
// Reimportar histórico de um CRM conectado com progresso visível e retomada
// segura após pausa, falha ou reinício do worker. Este módulo é o núcleo
// puro da operação: sem rede, sem banco, sem relógio próprio (quem chama
// passa `now` e persiste o job/checkpoint). O executor (fila/worker, donos
// 23/24) busca cada página no adapter do CRM e entrega o resultado aqui;
// a UI (Squad 30) só lê `computeProgress`/`guidedNextStep`.
//
// Garantias:
//  - Parcial nunca vira definitivo (B-12): job só chega a 'completed' com
//    todas as entidades encerradas; com erros de registro, o estado final
//    é 'completed_with_errors', distinto e visível.
//  - Progresso honesto (§25/§30): percentual só existe se o total de TODAS
//    as entidades for conhecido; sem total, é null (indeterminado) — nunca
//    um número inventado. Antes de concluir, o percentual trava em 99.
//  - Retomada idempotente: cada página tem chave; reaplicar a mesma página
//    (retry do worker) não conta duas vezes.
//  - Checkpoint íntegro e isolado: serialização versionada com checksum
//    SHA-256; restaurar exige tenant/conexão esperados (§26) e recusa
//    checkpoint adulterado ou de outro tenant.
//  - Trilha sem PII: auditoria guarda ids, entidade e contagens, nunca
//    valores de registro.

import { createHash } from 'node:crypto';

export type BackfillMode = 'full' | 'incremental' | 'repair';

export type BackfillStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'failed'
  | 'cancelled'
  | 'completed'
  | 'completed_with_errors';

export type EntityStatus = 'pending' | 'running' | 'done' | 'failed';

export interface BackfillEntityPlan {
  entityKind: string;
  /** Total estimado/confirmado no CRM; omitido = desconhecido (progresso indeterminado). */
  totalEstimate?: number;
}

export interface EntityCheckpoint {
  entityKind: string;
  status: EntityStatus;
  /** Cursor opaco do adapter para a próxima página; null = ainda não começou ou encerrou. */
  cursor: string | null;
  totalEstimate: number | null;
  pagesApplied: number;
  processed: number;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
  /** Chaves de páginas já aplicadas (idempotência de retry). */
  appliedPageKeys: string[];
  lastErrorCode: string | null;
}

export interface BackfillAuditEvent {
  at: string;
  type: 'created' | 'started' | 'paused' | 'resumed' | 'cancelled' | 'page-applied' | 'page-duplicate' | 'page-failed' | 'completed' | 'completed_with_errors';
  entityKind?: string;
  processed?: number;
  failed?: number;
}

export interface BackfillJob {
  jobId: string;
  tenantId: string;
  connectionId: string;
  mode: BackfillMode;
  /** Simulação: executor não grava; contagens vêm como skipped. Visível na UI. */
  dryRun: boolean;
  window: { from: string; to: string } | null;
  pageSize: number;
  status: BackfillStatus;
  attempt: number;
  maxAttempts: number;
  failure: { code: string; retryable: boolean; entityKind: string; at: string } | null;
  entities: EntityCheckpoint[];
  audit: BackfillAuditEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateBackfillInput {
  jobId: string;
  tenantId: string;
  connectionId: string;
  mode: BackfillMode;
  entities: BackfillEntityPlan[];
  /** Janela histórica (ISO 8601); obrigatória em 'incremental'/'repair', opcional em 'full'. */
  window?: { from: string; to: string };
  pageSize?: number;
  dryRun?: boolean;
  maxAttempts?: number;
  now: string;
}

export interface PageResult {
  entityKind: string;
  /** Chave estável da página (ex.: hash de cursor+entidade); retry repete a mesma. */
  pageKey: string;
  /** Cursor da próxima página; null quando hasMore=false. */
  nextCursor: string | null;
  hasMore: boolean;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
  /** Total confirmado pelo CRM nesta página, se o adapter souber. */
  totalEstimate?: number;
  now: string;
}

export interface BackfillProgress {
  status: BackfillStatus;
  processed: number;
  imported: number;
  updated: number;
  skipped: number;
  failed: number;
  /** null = indeterminado (total desconhecido). Nunca fabricado. */
  percent: number | null;
  totalEstimate: number | null;
  entitiesDone: number;
  entitiesTotal: number;
  /** Segundos estimados restantes; null sem taxa/total confiáveis. */
  etaSeconds: number | null;
  isPartial: boolean;
  perEntity: Array<{
    entityKind: string;
    status: EntityStatus;
    processed: number;
    failed: number;
    percent: number | null;
  }>;
}

const MODES: BackfillMode[] = ['full', 'incremental', 'repair'];
const TERMINAL: BackfillStatus[] = ['cancelled', 'completed', 'completed_with_errors'];

function fail(message: string): never {
  throw new Error(message);
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(`Campo obrigatório ausente: ${field}.`);
  return value;
}

function requireIso(value: unknown, field: string): string {
  const text = requireText(value, field);
  if (Number.isNaN(Date.parse(text))) fail(`Data inválida em ${field}: esperado ISO 8601.`);
  return text;
}

function requireCount(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    fail(`Contagem inválida em ${field}: esperado inteiro >= 0.`);
  }
  return value;
}

function clone(job: BackfillJob): BackfillJob {
  return structuredClone(job);
}

function touch(job: BackfillJob, now: string, event: BackfillAuditEvent): BackfillJob {
  job.updatedAt = now;
  job.audit.push(event);
  return job;
}

export function createBackfillJob(input: CreateBackfillInput): BackfillJob {
  const now = requireIso(input.now, 'now');
  if (!MODES.includes(input.mode)) fail(`Modo de backfill inválido: ${String(input.mode)}.`);
  if (!Array.isArray(input.entities) || input.entities.length === 0) {
    fail('Informe ao menos uma entidade para reimportar.');
  }
  const seen = new Set<string>();
  const entities: EntityCheckpoint[] = input.entities.map((plan) => {
    const entityKind = requireText(plan?.entityKind, 'entities[].entityKind');
    if (seen.has(entityKind)) fail(`Entidade repetida no plano: ${entityKind}.`);
    seen.add(entityKind);
    const totalEstimate =
      plan.totalEstimate === undefined ? null : requireCount(plan.totalEstimate, 'totalEstimate');
    return {
      entityKind, status: 'pending', cursor: null, totalEstimate,
      pagesApplied: 0, processed: 0, imported: 0, updated: 0, skipped: 0,
      failed: 0, appliedPageKeys: [], lastErrorCode: null,
    };
  });

  let window: BackfillJob['window'] = null;
  if (input.window !== undefined) {
    const from = requireIso(input.window.from, 'window.from');
    const to = requireIso(input.window.to, 'window.to');
    if (Date.parse(from) >= Date.parse(to)) fail('Janela inválida: início deve ser anterior ao fim.');
    window = { from, to };
  } else if (input.mode !== 'full') {
    fail(`Modo '${input.mode}' exige janela histórica (window.from/window.to).`);
  }

  const pageSize = input.pageSize ?? 100;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) {
    fail('pageSize deve ser inteiro entre 1 e 500.');
  }
  const maxAttempts = input.maxAttempts ?? 3;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    fail('maxAttempts deve ser inteiro entre 1 e 10.');
  }

  return {
    jobId: requireText(input.jobId, 'jobId'),
    tenantId: requireText(input.tenantId, 'tenantId'),
    connectionId: requireText(input.connectionId, 'connectionId'),
    mode: input.mode,
    dryRun: input.dryRun === true,
    window, pageSize,
    status: 'queued', attempt: 0, maxAttempts, failure: null,
    entities,
    audit: [{ at: now, type: 'created' }],
    createdAt: now, updatedAt: now,
  };
}

export function startBackfill(job: BackfillJob, now: string): BackfillJob {
  requireIso(now, 'now');
  if (job.status !== 'queued') fail(`Só é possível iniciar job na fila (estado atual: ${job.status}).`);
  const next = clone(job);
  next.status = 'running';
  next.attempt += 1;
  return touch(next, now, { at: now, type: 'started' });
}

export function pauseBackfill(job: BackfillJob, now: string): BackfillJob {
  requireIso(now, 'now');
  if (job.status !== 'running') fail(`Só é possível pausar job em execução (estado atual: ${job.status}).`);
  const next = clone(job);
  next.status = 'paused'; // checkpoint (cursores/contagens) preservado p/ retomada
  return touch(next, now, { at: now, type: 'paused' });
}

export function cancelBackfill(job: BackfillJob, now: string): BackfillJob {
  requireIso(now, 'now');
  if (TERMINAL.includes(job.status)) fail(`Job já encerrado (${job.status}); nada a cancelar.`);
  const next = clone(job);
  next.status = 'cancelled';
  return touch(next, now, { at: now, type: 'cancelled' });
}

/** Retoma de pausa ou de falha retentável, do cursor salvo — nunca do zero. */
export function resumeBackfill(job: BackfillJob, now: string): BackfillJob {
  requireIso(now, 'now');
  if (job.status === 'failed') {
    if (!job.failure?.retryable) fail('Falha não retentável: corrija a causa e crie um novo backfill.');
    if (job.attempt >= job.maxAttempts) {
      fail(`Limite de tentativas atingido (${job.maxAttempts}); intervenção manual necessária.`);
    }
  } else if (job.status !== 'paused') {
    fail(`Só é possível retomar job pausado ou falho retentável (estado atual: ${job.status}).`);
  }
  const next = clone(job);
  next.status = 'running';
  next.attempt += 1;
  next.failure = null;
  for (const entity of next.entities) {
    if (entity.status === 'failed') entity.status = 'running';
  }
  return touch(next, now, { at: now, type: 'resumed' });
}

/**
 * Aplica o resultado de uma página já buscada/gravada pelo executor.
 * Reaplicar a mesma pageKey é no-op auditado (duplicate=true).
 * Ao encerrar a última entidade, fecha o job — com erros, estado próprio.
 */
export function applyPageResult(
  job: BackfillJob,
  page: PageResult,
): { job: BackfillJob; duplicate: boolean } {
  const now = requireIso(page.now, 'now');
  if (job.status !== 'running') fail(`Página só pode ser aplicada em job em execução (estado atual: ${job.status}).`);
  const entityKind = requireText(page.entityKind, 'entityKind');
  const pageKey = requireText(page.pageKey, 'pageKey');
  const imported = requireCount(page.imported, 'imported');
  const updated = requireCount(page.updated, 'updated');
  const skipped = requireCount(page.skipped, 'skipped');
  const failed = requireCount(page.failed, 'failed');
  const pageProcessed = imported + updated + skipped + failed;
  if (pageProcessed > job.pageSize) {
    fail(`Página com ${pageProcessed} registros excede pageSize=${job.pageSize}.`);
  }
  if (page.hasMore && (typeof page.nextCursor !== 'string' || page.nextCursor === '')) {
    fail('hasMore=true exige nextCursor para a retomada.');
  }
  if (!page.hasMore && page.nextCursor !== null) {
    fail('hasMore=false exige nextCursor=null (entidade encerrada).');
  }

  const next = clone(job);
  const entity = next.entities.find((e) => e.entityKind === entityKind);
  if (!entity) fail(`Entidade fora do plano do job: ${entityKind}.`);
  if (entity.status === 'done') fail(`Entidade já encerrada: ${entityKind}.`);

  if (entity.appliedPageKeys.includes(pageKey)) {
    touch(next, now, { at: now, type: 'page-duplicate', entityKind });
    return { job: next, duplicate: true };
  }

  entity.appliedPageKeys.push(pageKey);
  entity.pagesApplied += 1;
  entity.processed += pageProcessed;
  entity.imported += imported;
  entity.updated += updated;
  entity.skipped += skipped;
  entity.failed += failed;
  entity.cursor = page.nextCursor;
  entity.status = page.hasMore ? 'running' : 'done';
  entity.lastErrorCode = null;
  if (page.totalEstimate !== undefined) {
    entity.totalEstimate = requireCount(page.totalEstimate, 'totalEstimate');
  }
  touch(next, now, { at: now, type: 'page-applied', entityKind, processed: pageProcessed, failed });

  if (next.entities.every((e) => e.status === 'done')) {
    const withErrors = next.entities.some((e) => e.failed > 0);
    next.status = withErrors ? 'completed_with_errors' : 'completed';
    touch(next, now, { at: now, type: next.status });
  }
  return { job: next, duplicate: false };
}

/** Registra falha de página/entidade: job para visível, checkpoint intacto. */
export function recordPageFailure(
  job: BackfillJob,
  input: { entityKind: string; code: string; retryable: boolean; now: string },
): BackfillJob {
  const now = requireIso(input.now, 'now');
  if (job.status !== 'running') fail(`Falha só pode ser registrada em job em execução (estado atual: ${job.status}).`);
  const entityKind = requireText(input.entityKind, 'entityKind');
  const code = requireText(input.code, 'code');
  const next = clone(job);
  const entity = next.entities.find((e) => e.entityKind === entityKind);
  if (!entity) fail(`Entidade fora do plano do job: ${entityKind}.`);
  entity.status = 'failed';
  entity.lastErrorCode = code; // cursor/contagens preservados: retomada continua daqui
  next.status = 'failed';
  next.failure = { code, retryable: input.retryable === true, entityKind, at: now };
  return touch(next, now, { at: now, type: 'page-failed', entityKind });
}

/** Backoff exponencial determinístico com teto (executor agenda; N14 limita taxa). */
export function backoffMs(attempt: number, baseMs = 1_000, capMs = 60_000): number {
  if (!Number.isInteger(attempt) || attempt < 1) fail('attempt deve ser inteiro >= 1.');
  return Math.min(capMs, baseMs * 2 ** (attempt - 1));
}

function entityPercent(entity: EntityCheckpoint): number | null {
  if (entity.status === 'done') return 100;
  if (entity.totalEstimate === null || entity.totalEstimate === 0) return null;
  return Math.min(99, Math.floor((entity.processed / entity.totalEstimate) * 100));
}

export function computeProgress(job: BackfillJob, now?: string): BackfillProgress {
  const sum = (pick: (e: EntityCheckpoint) => number) => job.entities.reduce((acc, e) => acc + pick(e), 0);
  const processed = sum((e) => e.processed);
  const allTotalsKnown = job.entities.every((e) => e.totalEstimate !== null);
  const totalEstimate = allTotalsKnown ? sum((e) => e.totalEstimate ?? 0) : null;
  const terminalOk = job.status === 'completed' || job.status === 'completed_with_errors';

  let percent: number | null = null;
  if (terminalOk) percent = 100;
  else if (totalEstimate !== null && totalEstimate > 0) {
    percent = Math.min(99, Math.floor((processed / totalEstimate) * 100));
  }

  let etaSeconds: number | null = null;
  if (job.status === 'running' && now !== undefined && totalEstimate !== null && processed > 0) {
    const elapsed = (Date.parse(requireIso(now, 'now')) - Date.parse(job.createdAt)) / 1000;
    const remaining = totalEstimate - processed;
    if (elapsed > 0 && remaining > 0) etaSeconds = Math.ceil(remaining / (processed / elapsed));
  }

  return {
    status: job.status,
    processed,
    imported: sum((e) => e.imported),
    updated: sum((e) => e.updated),
    skipped: sum((e) => e.skipped),
    failed: sum((e) => e.failed),
    percent,
    totalEstimate,
    entitiesDone: job.entities.filter((e) => e.status === 'done').length,
    entitiesTotal: job.entities.length,
    etaSeconds,
    isPartial: !terminalOk && processed > 0,
    perEntity: job.entities.map((e) => ({
      entityKind: e.entityKind, status: e.status,
      processed: e.processed, failed: e.failed, percent: entityPercent(e),
    })),
  };
}

/** Próximo passo guiado em pt-BR para a UI — sempre derivado do estado real. */
export function guidedNextStep(job: BackfillJob): { action: string; label: string } {
  const progress = computeProgress(job);
  switch (job.status) {
    case 'queued':
      return { action: 'start', label: job.dryRun ? 'Iniciar simulação (nada será gravado)' : 'Iniciar reimportação' };
    case 'running':
      return { action: 'wait-or-pause', label: `Reimportando: ${progress.processed} registros processados — você pode pausar e retomar depois` };
    case 'paused':
      return { action: 'resume', label: `Pausado com ${progress.processed} registros processados — retomar de onde parou` };
    case 'failed':
      return job.failure?.retryable && job.attempt < job.maxAttempts
        ? { action: 'resume', label: `Falhou em ${job.failure.entityKind} (${job.failure.code}) — retomar de onde parou` }
        : { action: 'fix-and-recreate', label: `Falhou em ${job.failure?.entityKind ?? 'entidade'} (${job.failure?.code ?? 'erro'}) — corrija a causa e crie um novo backfill` };
    case 'cancelled':
      return { action: 'recreate', label: 'Cancelado — crie um novo backfill para reimportar' };
    case 'completed_with_errors':
      return { action: 'repair', label: `Concluído com ${progress.failed} registros com erro — revisar e rodar re-sync de reparo (mode=repair)` };
    case 'completed':
      return { action: 'done', label: `Concluído: ${progress.processed} registros processados` };
  }
}

// --- Checkpoint serializável (retomada entre processos/workers) ---

function checksum(payload: string): string {
  return createHash('sha256').update(payload).digest('hex');
}

export function serializeCheckpoint(job: BackfillJob): string {
  const payload = JSON.stringify({ version: 1, job });
  const envelope = JSON.stringify({ version: 1, payload, checksum: checksum(payload) });
  return Buffer.from(envelope, 'utf8').toString('base64url');
}

export function restoreCheckpoint(
  token: string,
  expected: { tenantId: string; connectionId: string },
): BackfillJob {
  requireText(token, 'token');
  let envelope: { version?: unknown; payload?: unknown; checksum?: unknown };
  try {
    envelope = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    fail('Checkpoint ilegível.');
  }
  if (envelope.version !== 1 || typeof envelope.payload !== 'string' || typeof envelope.checksum !== 'string') {
    fail('Checkpoint em formato não suportado.');
  }
  if (checksum(envelope.payload) !== envelope.checksum) {
    fail('Checkpoint adulterado ou corrompido (checksum não confere).');
  }
  const parsed = JSON.parse(envelope.payload) as { version?: unknown; job?: BackfillJob };
  if (parsed.version !== 1 || !parsed.job) fail('Checkpoint sem job válido.');
  const job = parsed.job;
  if (job.tenantId !== expected.tenantId || job.connectionId !== expected.connectionId) {
    fail('Checkpoint pertence a outro tenant/conexão (isolamento).');
  }
  return job;
}
