import { describe, expect, it } from 'vitest';
import {
  buildCheckpointerPrunePageQuery,
  buildCheckpointerThreadSummaryQuery,
  CheckpointerPruneAccumulator,
  isCheckpointerThreadStillEligible,
  classifyCheckpointerThread,
  planCheckpointerPrune,
  shouldRestartCheckpointerPruneSnapshot,
  type CheckpointerThreadSummary,
} from '../../../../src/lib/ai/checkpointerPrune.js';

/**
 * H70 prune checkpointer: o critério antigo era só o sufixo `-<13 dígitos>` do
 * thread_id — nome reutilizável com timestamp antigo apagava dado vivo e as
 * threads namespaceadas atuais (tenant:user:session:OPS/SDR/SWARM/agente)
 * nunca eram apagadas. O plano novo só autoriza apagar a classe legada quando
 * a inatividade está comprovada pelo `ts` dos checkpoints (fail-closed), e as
 * demais classes entram só no inventário dry-run até a decisão de retenção
 * por classe (Olavo 15).
 */

const NOW = Date.parse('2026-12-18T20:14:00.000Z');
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const OLD_SUFFIX = NOW - MAX_AGE_MS - 24 * 60 * 60 * 1000; // 31 dias atrás
const iso = (ms: number) => new Date(ms).toISOString();

function row(partial: Partial<CheckpointerThreadSummary> & { threadId: string }) {
  return {
    checkpointCount: 3,
    invalidTimestampCount: 0,
    lastCheckpointAt: iso(OLD_SUFFIX),
    ...partial,
  } satisfies CheckpointerThreadSummary;
}

describe('classifyCheckpointerThread', () => {
  it('classifica namespace atual, legado com timestamp e desconhecido', () => {
    expect(classifyCheckpointerThread('org1:user1:sessao-abc:OPS')).toBe('namespaced');
    expect(classifyCheckpointerThread('org1:system:sessao-abc:SDR')).toBe('namespaced');
    expect(classifyCheckpointerThread('system:user1:sessao-abc:SWARM')).toBe('namespaced');
    expect(classifyCheckpointerThread(`org1:sessao-OPS-${OLD_SUFFIX}`)).toBe('legacy-timestamp');
    expect(classifyCheckpointerThread(`session-OPS-${OLD_SUFFIX}`)).toBe('legacy-timestamp');
    expect(classifyCheckpointerThread('sessao-crua-sem-namespace')).toBe('unknown');
    expect(classifyCheckpointerThread('unknown-tenant:sessao')).toBe('unknown');
    expect(classifyCheckpointerThread('')).toBe('unknown');
  });
});

describe('planCheckpointerPrune', () => {
  it('apaga legado somente com inatividade comprovada pelo ts do checkpoint', () => {
    const plan = planCheckpointerPrune(
      [row({ threadId: `org1:sessao-OPS-${OLD_SUFFIX}` })],
      { nowMs: NOW, maxAgeMs: MAX_AGE_MS, batchLimit: 500 },
    );
    expect(plan.deleteThreadIds).toEqual([`org1:sessao-OPS-${OLD_SUFFIX}`]);
    expect(plan.counts['legacy-timestamp']).toMatchObject({ total: 1, inactive: 1, eligible: 1 });
  });

  it('não apaga legado reutilizado recentemente (sufixo antigo, checkpoint novo)', () => {
    const plan = planCheckpointerPrune(
      [
        row({
          threadId: `org1:sessao-OPS-${OLD_SUFFIX}`,
          lastCheckpointAt: iso(NOW - 60_000),
        }),
      ],
      { nowMs: NOW, maxAgeMs: MAX_AGE_MS, batchLimit: 500 },
    );
    expect(plan.deleteThreadIds).toEqual([]);
    expect(plan.counts['legacy-timestamp'].inactive).toBe(0);
  });

  it('fail-closed: ts ausente/inválido/futuro nunca apaga', () => {
    const plan = planCheckpointerPrune(
      [
        row({ threadId: `org1:a-OPS-${OLD_SUFFIX}`, invalidTimestampCount: 1 }),
        row({ threadId: `org1:b-OPS-${OLD_SUFFIX}`, lastCheckpointAt: 'não-é-data' }),
        row({ threadId: `org1:c-OPS-${OLD_SUFFIX}`, lastCheckpointAt: null }),
        row({ threadId: `org1:d-OPS-${OLD_SUFFIX}`, lastCheckpointAt: iso(NOW + 60_000) }),
        row({ threadId: `org1:e-OPS-${OLD_SUFFIX}`, checkpointCount: 0 }),
      ],
      { nowMs: NOW, maxAgeMs: MAX_AGE_MS, batchLimit: 500 },
    );
    expect(plan.deleteThreadIds).toEqual([]);
    expect(plan.counts['legacy-timestamp'].blockedInvalidTimestamp).toBe(5);
  });

  it('namespaceado e desconhecido inativos são só inventário dry-run, nunca apagados', () => {
    const plan = planCheckpointerPrune(
      [
        row({ threadId: 'org1:user1:sessao-abc:OPS' }),
        row({ threadId: 'sessao-crua' }),
      ],
      { nowMs: NOW, maxAgeMs: MAX_AGE_MS, batchLimit: 500 },
    );
    expect(plan.deleteThreadIds).toEqual([]);
    expect(plan.counts.namespaced).toMatchObject({ total: 1, inactive: 1, eligible: 0 });
    expect(plan.counts.unknown).toMatchObject({ total: 1, inactive: 1, eligible: 0 });
  });

  it('respeita teto de lote, ordena pelo mais antigo e sinaliza hasMore', () => {
    const rows = [3, 1, 2].map((days) =>
      row({
        threadId: `org1:s${days}-OPS-${OLD_SUFFIX - days * 1000}`,
        lastCheckpointAt: iso(OLD_SUFFIX - days * 24 * 60 * 60 * 1000),
      }),
    );
    const plan = planCheckpointerPrune(rows, {
      nowMs: NOW,
      maxAgeMs: MAX_AGE_MS,
      batchLimit: 2,
    });
    expect(plan.deleteThreadIds).toHaveLength(2);
    expect(plan.deleteThreadIds[0]).toContain('s3-OPS');
    expect(plan.hasMore).toBe(true);
  });

  it('parâmetros inválidos falham fechado', () => {
    expect(() =>
      planCheckpointerPrune([], { nowMs: Number.NaN, maxAgeMs: MAX_AGE_MS, batchLimit: 1 }),
    ).toThrow();
    expect(() =>
      planCheckpointerPrune([], { nowMs: NOW, maxAgeMs: 0, batchLimit: 1 }),
    ).toThrow();
    expect(() =>
      planCheckpointerPrune([], { nowMs: NOW, maxAgeMs: MAX_AGE_MS, batchLimit: 0 }),
    ).toThrow();
  });
});

describe('CheckpointerPruneAccumulator (páginas, retenção limitada)', () => {
  it('páginas equivalem ao plano único e retêm só os mais antigos do lote', () => {
    const rows = Array.from({ length: 50 }, (_, i) =>
      row({
        threadId: `org1:s${String(i).padStart(2, '0')}-OPS-${OLD_SUFFIX - i * 1000}`,
        lastCheckpointAt: iso(OLD_SUFFIX - i * 60_000),
      }),
    );
    const options = { nowMs: NOW, maxAgeMs: MAX_AGE_MS, batchLimit: 5 };
    const accumulator = new CheckpointerPruneAccumulator(options);
    // Páginas fora de ordem de idade: a poda não pode perder os mais antigos.
    accumulator.addPage(rows.slice(0, 20));
    accumulator.addPage(rows.slice(20));
    const paged = accumulator.plan();
    expect(paged).toEqual(planCheckpointerPrune(rows, options));
    expect(paged.deleteThreadIds).toHaveLength(5);
    expect(paged.deleteThreadIds[0]).toContain('s49-OPS');
    expect(paged.hasMore).toBe(true);
    expect(paged.counts['legacy-timestamp'].eligible).toBe(50);
  });

  it('query da página é keyset com LIMIT parametrizado, sem OFFSET', () => {
    const first = buildCheckpointerPrunePageQuery(null, 1000);
    expect(first.values).toEqual([null, 1000]);
    expect(first.text).toContain('thread_id > $1');
    expect(first.text).toContain('LIMIT $2');
    expect(first.text).not.toContain('OFFSET');
    const next = buildCheckpointerPrunePageQuery('org1:ultima', 1000);
    expect(next.values).toEqual(['org1:ultima', 1000]);
    expect(() => buildCheckpointerPrunePageQuery(null, 0)).toThrow();
  });
});

describe('revalidação pré-delete (snapshot velho não apaga thread reativada)', () => {
  const options = { nowMs: NOW, maxAgeMs: MAX_AGE_MS, batchLimit: 500 };
  const threadId = `org1:sessao-OPS-${OLD_SUFFIX}`;

  it('segue elegível só se o resumo fresco ainda está inativo e íntegro', () => {
    expect(isCheckpointerThreadStillEligible(row({ threadId }), options)).toBe(true);
    // Reativada entre a leitura do snapshot e a deleção.
    expect(
      isCheckpointerThreadStillEligible(
        row({ threadId, lastCheckpointAt: iso(NOW - 60_000) }),
        options,
      ),
    ).toBe(false);
    // Checkpoint novo sem ts válido bloqueia (fail-closed).
    expect(
      isCheckpointerThreadStillEligible(row({ threadId, invalidTimestampCount: 1 }), options),
    ).toBe(false);
    // Thread já sumiu: nada a apagar.
    expect(isCheckpointerThreadStillEligible(null, options)).toBe(false);
  });

  it('query do resumo fresco é por thread_id parametrizado', () => {
    const query = buildCheckpointerThreadSummaryQuery(threadId);
    expect(query.values).toEqual([threadId]);
    expect(query.text).toContain('c.thread_id = $1');
    expect(() => buildCheckpointerThreadSummaryQuery('')).toThrow();
  });
});

describe('segmento de snapshot (teto de horizonte xmin/vacuum)', () => {
  const base = {
    segmentStartedAtMs: NOW,
    nowMs: NOW,
    segmentPages: 1,
    maxSegmentMs: 60_000,
    maxSegmentPages: 20,
  };

  it('mantém o segmento dentro dos tetos e reinicia ao atingir tempo ou páginas', () => {
    expect(shouldRestartCheckpointerPruneSnapshot(base)).toBe(false);
    expect(
      shouldRestartCheckpointerPruneSnapshot({ ...base, nowMs: NOW + 59_999, segmentPages: 19 }),
    ).toBe(false);
    // Teto de tempo atingido: libera o xmin mesmo com poucas páginas.
    expect(shouldRestartCheckpointerPruneSnapshot({ ...base, nowMs: NOW + 60_000 })).toBe(true);
    // Teto de páginas atingido: libera o xmin mesmo rápido.
    expect(shouldRestartCheckpointerPruneSnapshot({ ...base, segmentPages: 20 })).toBe(true);
  });

  it('parâmetros inválidos falham fechado', () => {
    expect(() =>
      shouldRestartCheckpointerPruneSnapshot({ ...base, segmentStartedAtMs: Number.NaN }),
    ).toThrow();
    expect(() => shouldRestartCheckpointerPruneSnapshot({ ...base, nowMs: NOW - 1 })).toThrow();
    expect(() => shouldRestartCheckpointerPruneSnapshot({ ...base, segmentPages: -1 })).toThrow();
    expect(() => shouldRestartCheckpointerPruneSnapshot({ ...base, maxSegmentMs: 0 })).toThrow();
    expect(() =>
      shouldRestartCheckpointerPruneSnapshot({ ...base, maxSegmentPages: 0 }),
    ).toThrow();
  });
});
