import { describe, expect, it } from 'vitest';
import {
  applyPageResult,
  backoffMs,
  cancelBackfill,
  computeProgress,
  createBackfillJob,
  guidedNextStep,
  pauseBackfill,
  recordPageFailure,
  restoreCheckpoint,
  resumeBackfill,
  serializeCheckpoint,
  startBackfill,
  type BackfillJob,
} from './backfill.js';

const T0 = '2027-01-02T12:00:00.000Z';
const T1 = '2027-01-02T12:01:00.000Z';
const T2 = '2027-01-02T12:02:00.000Z';

function job(extra: Partial<Parameters<typeof createBackfillJob>[0]> = {}): BackfillJob {
  return createBackfillJob({
    jobId: 'job-1', tenantId: 'tenant-1', connectionId: 'conn-1', mode: 'full',
    entities: [{ entityKind: 'deal', totalEstimate: 250 }, { entityKind: 'contact' }],
    pageSize: 100, now: T0, ...extra,
  });
}

function running(): BackfillJob {
  return startBackfill(job(), T0);
}

function page(entityKind: string, pageKey: string, counts: Partial<{ imported: number; updated: number; skipped: number; failed: number }> = {}, hasMore = true) {
  return {
    entityKind, pageKey, hasMore,
    nextCursor: hasMore ? `cursor-${pageKey}` : null,
    imported: 0, updated: 0, skipped: 0, failed: 0, ...counts, now: T1,
  };
}

describe('createBackfillJob — plano validado (N13)', () => {
  it('cria job na fila com checkpoint zerado por entidade', () => {
    const j = job();
    expect(j.status).toBe('queued');
    expect(j.entities).toHaveLength(2);
    expect(j.entities[0]).toMatchObject({ entityKind: 'deal', status: 'pending', processed: 0, cursor: null });
  });

  it('rejeita entidade repetida, lista vazia, pageSize fora da faixa e modo inválido', () => {
    expect(() => createBackfillJob({ jobId: 'j', tenantId: 't', connectionId: 'c', mode: 'full', entities: [{ entityKind: 'deal' }, { entityKind: 'deal' }], now: T0 })).toThrow(/repetida/);
    expect(() => createBackfillJob({ jobId: 'j', tenantId: 't', connectionId: 'c', mode: 'full', entities: [], now: T0 })).toThrow(/ao menos uma/);
    expect(() => job({ pageSize: 501 })).toThrow(/pageSize/);
    expect(() => job({ mode: 'turbo' })).toThrow(/Modo/);
  });

  it('incremental/repair exigem janela válida; full aceita sem janela', () => {
    expect(() => job({ mode: 'incremental' })).toThrow(/janela/);
    expect(() => job({ mode: 'repair', window: { from: T1, to: T0 } })).toThrow(/Janela inválida/);
    expect(job({ mode: 'incremental', window: { from: T0, to: T1 } }).window).toEqual({ from: T0, to: T1 });
  });
});

describe('ciclo de vida e retomada', () => {
  it('start → página → pausa preserva cursor → retoma de onde parou', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 100 })).job;
    j = pauseBackfill(j, T1);
    expect(j.entities[0]).toMatchObject({ cursor: 'cursor-p1', processed: 100 });
    expect(guidedNextStep(j).action).toBe('resume');
    j = resumeBackfill(j, T2);
    expect(j.status).toBe('running');
    expect(j.entities[0]?.processed).toBe(100);
  });

  it('transições inválidas falham fechado', () => {
    expect(() => pauseBackfill(job(), T0)).toThrow(/pausar/);
    expect(() => resumeBackfill(running(), T0)).toThrow(/retomar/);
    expect(() => startBackfill(running(), T0)).toThrow(/iniciar/);
    expect(() => applyPageResult(job(), page('deal', 'p1'))).toThrow(/em execução/);
  });

  it('cancelar job encerrado falha; cancelar em execução encerra', () => {
    const cancelled = cancelBackfill(running(), T1);
    expect(cancelled.status).toBe('cancelled');
    expect(() => cancelBackfill(cancelled, T2)).toThrow(/já encerrado/);
  });
});

describe('applyPageResult — idempotência e conclusão honesta', () => {
  it('reaplicar a mesma página não conta duas vezes (retry do worker)', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 80, updated: 20 })).job;
    const replay = applyPageResult(j, page('deal', 'p1', { imported: 80, updated: 20 }));
    expect(replay.duplicate).toBe(true);
    expect(replay.job.entities[0]?.processed).toBe(100);
    expect(replay.job.audit.at(-1)?.type).toBe('page-duplicate');
  });

  it('só conclui com todas as entidades encerradas; parcial nunca é completed (B-12)', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 100 }, false)).job;
    expect(j.status).toBe('running');
    expect(computeProgress(j).isPartial).toBe(true);
    j = applyPageResult(j, page('contact', 'c1', { imported: 10 }, false)).job;
    expect(j.status).toBe('completed');
    expect(computeProgress(j).percent).toBe(100);
  });

  it('com registros com erro, estado final é completed_with_errors e guia pede reparo', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 90, failed: 10 }, false)).job;
    j = applyPageResult(j, page('contact', 'c1', { imported: 5 }, false)).job;
    expect(j.status).toBe('completed_with_errors');
    expect(guidedNextStep(j).action).toBe('repair');
    expect(guidedNextStep(j).label).toContain('10 registros com erro');
  });

  it('rejeita página maior que pageSize, cursor incoerente e entidade fora do plano', () => {
    const j = running();
    expect(() => applyPageResult(j, page('deal', 'p1', { imported: 101 }))).toThrow(/pageSize/);
    expect(() => applyPageResult(j, { ...page('deal', 'p1'), nextCursor: null })).toThrow(/nextCursor/);
    expect(() => applyPageResult(j, page('company', 'p1'))).toThrow(/fora do plano/);
    expect(() => applyPageResult(j, page('deal', 'p1', { imported: -1 }))).toThrow(/Contagem inválida/);
  });
});

describe('falha, backoff e limite de tentativas', () => {
  it('falha retentável para visível, preserva checkpoint e retoma', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 100 })).job;
    j = recordPageFailure(j, { entityKind: 'deal', code: 'CRM_TIMEOUT', retryable: true, now: T1 });
    expect(j.status).toBe('failed');
    expect(j.entities[0]).toMatchObject({ cursor: 'cursor-p1', processed: 100, lastErrorCode: 'CRM_TIMEOUT' });
    expect(guidedNextStep(j).action).toBe('resume');
    j = resumeBackfill(j, T2);
    expect(j).toMatchObject({ status: 'running', failure: null, attempt: 2 });
  });

  it('falha não retentável ou tentativas esgotadas não retomam', () => {
    let j = recordPageFailure(running(), { entityKind: 'deal', code: 'AUTH_REVOKED', retryable: false, now: T1 });
    expect(() => resumeBackfill(j, T2)).toThrow(/não retentável/);
    expect(guidedNextStep(j).action).toBe('fix-and-recreate');

    let k = startBackfill(job({ maxAttempts: 1 }), T0);
    k = recordPageFailure(k, { entityKind: 'deal', code: 'CRM_TIMEOUT', retryable: true, now: T1 });
    expect(() => resumeBackfill(k, T2)).toThrow(/Limite de tentativas/);
  });

  it('backoff exponencial com teto', () => {
    expect(backoffMs(1)).toBe(1000);
    expect(backoffMs(3)).toBe(4000);
    expect(backoffMs(20)).toBe(60000);
    expect(() => backoffMs(0)).toThrow(/attempt/);
  });
});

describe('computeProgress — progresso visível e honesto', () => {
  it('sem total de todas as entidades, percentual é null (nunca inventado)', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 100 })).job;
    const p = computeProgress(j, T1);
    expect(p.percent).toBeNull();
    expect(p.totalEstimate).toBeNull();
    expect(p.etaSeconds).toBeNull();
    expect(p.perEntity[0]?.percent).toBe(40);
    expect(p.perEntity[1]?.percent).toBeNull();
  });

  it('com totais conhecidos, percentual trava em 99 antes de concluir e ETA usa taxa real', () => {
    let j = startBackfill(createBackfillJob({
      jobId: 'job-2', tenantId: 'tenant-1', connectionId: 'conn-1', mode: 'full',
      entities: [{ entityKind: 'deal', totalEstimate: 100 }], pageSize: 100, now: T0,
    }), T0);
    j = applyPageResult(j, page('deal', 'p1', { imported: 100 })).job; // processou o total, mas hasMore
    const p = computeProgress(j, T1);
    expect(p.percent).toBe(99);
    expect(p.etaSeconds).toBeNull(); // nada restante pela estimativa: sem ETA fabricado
  });

  it('dry-run é visível no passo guiado', () => {
    expect(guidedNextStep(job({ dryRun: true })).label).toContain('simulação');
  });
});

describe('checkpoint serializável — retomada entre processos', () => {
  it('round-trip preserva cursores/contagens e permite continuar', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 100 })).job;
    j = pauseBackfill(j, T1);
    const restored = restoreCheckpoint(serializeCheckpoint(j), { tenantId: 'tenant-1', connectionId: 'conn-1' });
    expect(restored).toEqual(j);
    expect(resumeBackfill(restored, T2).entities[0]?.cursor).toBe('cursor-p1');
  });

  it('checkpoint de outro tenant/conexão é recusado (isolamento §26)', () => {
    const token = serializeCheckpoint(running());
    expect(() => restoreCheckpoint(token, { tenantId: 'tenant-2', connectionId: 'conn-1' })).toThrow(/outro tenant/);
    expect(() => restoreCheckpoint(token, { tenantId: 'tenant-1', connectionId: 'conn-2' })).toThrow(/outro tenant/);
  });

  it('checkpoint adulterado ou ilegível é recusado', () => {
    const token = serializeCheckpoint(running());
    const tampered = Buffer.from(
      JSON.stringify({ version: 1, payload: '{"version":1,"job":{}}', checksum: 'x' }), 'utf8',
    ).toString('base64url');
    expect(() => restoreCheckpoint(tampered, { tenantId: 'tenant-1', connectionId: 'conn-1' })).toThrow(/adulterado/);
    expect(() => restoreCheckpoint('!!!', { tenantId: 'tenant-1', connectionId: 'conn-1' })).toThrow(/ilegível|formato/);
    expect(token.length).toBeGreaterThan(0);
  });

  it('auditoria não guarda valores de registro (sem PII)', () => {
    let j = running();
    j = applyPageResult(j, page('deal', 'p1', { imported: 3, failed: 1 })).job;
    const auditJson = JSON.stringify(j.audit);
    expect(auditJson).not.toContain('cursor-p1');
    expect(j.audit.map((e) => e.type)).toEqual(['created', 'started', 'page-applied']);
  });
});
