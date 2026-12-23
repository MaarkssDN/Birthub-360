import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Ciclo de vida do relatório assíncrono + token de download (Lia 29, 4ª frente).
 *
 * Máquina de estados fechada: transição inválida lança em vez de "corrigir" em
 * silêncio, estado terminal não reabre, e `ready` exige artefato + expiração
 * futura. O token de download é HMAC sobre (tenant, job, expiração): trocar o
 * tenant ou o job invalida a assinatura, e a emissão recusa TTL acima do teto —
 * URL de relatório com dado de tenant não vira link permanente.
 */

export type ExportJobState = 'queued' | 'running' | 'ready' | 'failed' | 'expired' | 'cancelled';

export interface ExportJob {
  id: string;
  organizationId: string;
  state: ExportJobState;
  artifactKey?: string;
  expiresAtMs?: number;
  updatedAtMs: number;
}

const TRANSITIONS: Record<ExportJobState, ExportJobState[]> = {
  queued: ['running', 'cancelled'],
  running: ['ready', 'failed', 'cancelled'],
  ready: ['expired'],
  failed: ['queued'], // requeue explícito de um job falho
  expired: [],
  cancelled: [],
};

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Export job ${field} is required`);
  }
  return value.trim();
}

export function createExportJob(input: {
  id: string;
  organizationId: string;
  nowMs: number;
}): ExportJob {
  return {
    id: requireNonEmpty(input.id, 'id'),
    organizationId: requireNonEmpty(input.organizationId, 'organizationId'),
    state: 'queued',
    updatedAtMs: input.nowMs,
  };
}

export function transitionExportJob(
  job: ExportJob,
  next: ExportJobState,
  input: { nowMs: number; artifactKey?: string; expiresAtMs?: number },
): ExportJob {
  if (!TRANSITIONS[job.state].includes(next)) {
    throw new Error(`Export job transition ${job.state} -> ${next} is not allowed`);
  }
  if (next === 'ready') {
    const artifactKey = requireNonEmpty(input.artifactKey, 'artifactKey');
    if (
      typeof input.expiresAtMs !== 'number' ||
      !Number.isFinite(input.expiresAtMs) ||
      input.expiresAtMs <= input.nowMs
    ) {
      throw new Error('Export job ready requires a future expiresAtMs');
    }
    return {
      ...job,
      state: next,
      artifactKey,
      expiresAtMs: input.expiresAtMs,
      updatedAtMs: input.nowMs,
    };
  }
  if (next === 'expired' && (job.expiresAtMs === undefined || input.nowMs < job.expiresAtMs)) {
    throw new Error('Export job cannot expire before its expiresAtMs');
  }
  return { ...job, state: next, updatedAtMs: input.nowMs };
}

const MIN_SECRET_LENGTH = 16;
const MAX_DOWNLOAD_TTL_SECONDS = 24 * 60 * 60;

function downloadSignature(
  secret: string,
  organizationId: string,
  jobId: string,
  expiresAtSeconds: number,
): string {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['export-download', organizationId, jobId, expiresAtSeconds]))
    .digest('hex');
}

export function signExportDownloadToken(input: {
  secret: string;
  organizationId: string;
  jobId: string;
  expiresAtSeconds: number;
  nowSeconds: number;
}): string {
  if (typeof input.secret !== 'string' || input.secret.length < MIN_SECRET_LENGTH) {
    throw new Error('Export download secret missing or too short');
  }
  const organizationId = requireNonEmpty(input.organizationId, 'organizationId');
  const jobId = requireNonEmpty(input.jobId, 'id');
  if (!Number.isInteger(input.expiresAtSeconds) || !Number.isFinite(input.nowSeconds)) {
    throw new Error('Export download expiry must be unix seconds');
  }
  const ttl = input.expiresAtSeconds - input.nowSeconds;
  if (ttl <= 0 || ttl > MAX_DOWNLOAD_TTL_SECONDS) {
    throw new Error(`Export download TTL must be within (0, ${MAX_DOWNLOAD_TTL_SECONDS}] seconds`);
  }
  const signature = downloadSignature(input.secret, organizationId, jobId, input.expiresAtSeconds);
  return `v1.${input.expiresAtSeconds}.${signature}`;
}

export function verifyExportDownloadToken(input: {
  secret: string;
  organizationId: string;
  jobId: string;
  token: string;
  nowSeconds: number;
}): boolean {
  if (typeof input.secret !== 'string' || input.secret.length < MIN_SECRET_LENGTH) return false;
  const match = /^v1\.(\d+)\.([0-9a-f]{64})$/.exec(input.token ?? '');
  if (!match) return false;
  const expiresAtSeconds = Number(match[1]);
  if (!Number.isFinite(input.nowSeconds) || input.nowSeconds >= expiresAtSeconds) return false;
  const expected = Buffer.from(
    downloadSignature(input.secret, input.organizationId, input.jobId, expiresAtSeconds),
    'hex',
  );
  const candidate = Buffer.from(match[2], 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
