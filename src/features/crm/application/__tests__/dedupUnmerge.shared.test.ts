import { describe, expect, it, vi } from 'vitest';
import {
  assertKnownUnmergeRelations,
  confirmedGroupKey,
  planDedupUnmerge,
  reassignRelationsForMerge,
  restoreRelationsForUnmerge,
  type DedupRelationDelegate,
} from '../dedupUnmerge.shared.js';

const LABELS = { fn: 'planLeadUnmerge', mergeAction: 'LEAD_MERGE' };
const details = (afterState: Record<string, unknown>) => JSON.stringify({ afterState });
const VALID = {
  survivorId: 'surv',
  duplicateIds: ['dup-1', 'dup-2'],
  reassignedIds: { note: { 'dup-1': ['n1'], 'dup-2': [] } },
  reassignedIdsTruncated: false,
};

describe('planDedupUnmerge — trilha inválida/truncada/legada', () => {
  it('aceita trilha válida e preserva IDs por duplicado', () => {
    expect(planDedupUnmerge(details(VALID), LABELS)).toEqual({
      survivorId: 'surv',
      duplicateIds: ['dup-1', 'dup-2'],
      reassignedIds: VALID.reassignedIds,
      reassignedIdsTruncated: false,
    });
  });

  it('rejeita sem details, JSON inválido e afterState ausente', () => {
    expect(() => planDedupUnmerge(null, LABELS)).toThrow('trilha sem details');
    expect(() => planDedupUnmerge(undefined, LABELS)).toThrow('trilha sem details');
    expect(() => planDedupUnmerge('{quebrado', LABELS)).toThrow('não é JSON válido');
    expect(() => planDedupUnmerge('{}', LABELS)).toThrow('LEAD_MERGE incompleta');
    expect(() => planDedupUnmerge('null', LABELS)).toThrow('LEAD_MERGE incompleta');
  });

  it('rejeita sobrevivente vazio, duplicado repetido e sobrevivente entre duplicados', () => {
    expect(() => planDedupUnmerge(details({ ...VALID, survivorId: '' }), LABELS)).toThrow(
      'incompleta',
    );
    expect(() =>
      planDedupUnmerge(details({ ...VALID, duplicateIds: ['dup-1', 'dup-1'] }), LABELS),
    ).toThrow('incompleta');
    expect(() =>
      planDedupUnmerge(details({ ...VALID, duplicateIds: ['surv'] }), LABELS),
    ).toThrow('incompleta');
    expect(() => planDedupUnmerge(details({ ...VALID, duplicateIds: [] }), LABELS)).toThrow(
      'incompleta',
    );
  });

  it('rejeita trilha truncada e formato antigo plano (legado)', () => {
    expect(() =>
      planDedupUnmerge(details({ ...VALID, reassignedIdsTruncated: true }), LABELS),
    ).toThrow('trilha truncada');
    expect(() =>
      planDedupUnmerge(details({ ...VALID, reassignedIds: { note: ['n1'] } }), LABELS),
    ).toThrow('trilha antiga sem IDs por duplicado em note');
  });

  it('rejeita reassignedIds nulo/array e IDs de duplicado desconhecido ou inválidos', () => {
    expect(() => planDedupUnmerge(details({ ...VALID, reassignedIds: null }), LABELS)).not.toThrow();
    expect(() => planDedupUnmerge(details({ ...VALID, reassignedIds: [] }), LABELS)).toThrow(
      'incompleta',
    );
    expect(() =>
      planDedupUnmerge(
        details({ ...VALID, reassignedIds: { note: { outro: ['n1'] } } }),
        LABELS,
      ),
    ).toThrow('incompleta em note');
    expect(() =>
      planDedupUnmerge(
        details({ ...VALID, reassignedIds: { note: { 'dup-1': [''] } } }),
        LABELS,
      ),
    ).toThrow('incompleta em note');
  });

  it('sem reassignedIds na trilha, plano nasce vazio (merge sem relações)', () => {
    const { reassignedIds: _omit, ...semRelacoes } = VALID;
    expect(planDedupUnmerge(details(semRelacoes), LABELS).reassignedIds).toEqual({});
  });
});

function delegate(rows: Array<Record<string, unknown>>, count = rows.length) {
  return {
    findMany: vi.fn(async () => rows),
    updateMany: vi.fn(async () => ({ count })),
  } satisfies DedupRelationDelegate;
}

describe('reassignRelationsForMerge — captura da trilha', () => {
  it('captura por duplicado, ignora dono desconhecido e conta updateMany', async () => {
    const note = delegate([
      { id: 'n1', leadId: 'dup-1' },
      { id: 'n2', leadId: 'desconhecido' },
      { id: 'n3', leadId: null },
    ]);
    const result = await reassignRelationsForMerge({
      delegates: { note },
      duplicateIds: ['dup-1'],
      survivorId: 'surv',
      foreignKey: 'leadId',
      whereFor: () => ({ leadId: { in: ['dup-1'] } }),
      initialCounts: { accountRecommendation: 2 },
    });
    expect(result.reassignedIds).toEqual({ note: { 'dup-1': ['n1'] } });
    expect(result.counts).toEqual({ accountRecommendation: 2, note: 3 });
    expect(result.reassignedIdsTruncated).toBe(false);
    expect(note.updateMany).toHaveBeenCalledWith({
      where: { leadId: { in: ['dup-1'] } },
      data: { leadId: 'surv' },
    });
  });

  it('trunca no teto com flag, mas reatribui mesmo assim', async () => {
    const rows = Array.from({ length: 5001 }, (_, i) => ({ id: `n${i}`, leadId: 'dup-1' }));
    const note = delegate(rows, 5001);
    const activity = delegate([{ id: 'a1', leadId: 'dup-1' }]);
    const result = await reassignRelationsForMerge({
      delegates: { note, activity },
      duplicateIds: ['dup-1'],
      survivorId: 'surv',
      foreignKey: 'leadId',
      whereFor: () => ({}),
    });
    expect(result.reassignedIdsTruncated).toBe(true);
    expect(result.reassignedIds.note['dup-1']).toHaveLength(5000);
    expect(result.reassignedIds.activity).toBeUndefined();
    expect(activity.updateMany).toHaveBeenCalled();
    expect(result.counts).toEqual({ note: 5001, activity: 1 });
  });
});

describe('restoreRelationsForUnmerge + assertKnownUnmergeRelations', () => {
  const plan = planDedupUnmerge(details(VALID), LABELS);

  it('devolve linhas ao duplicado, pula lista vazia e conta por relação', async () => {
    const note = delegate([], 1);
    const counts = await restoreRelationsForUnmerge({
      plan,
      delegates: { note },
      foreignKey: 'leadId',
      whereFor: (_relation, ids) => ({ id: { in: ids }, leadId: 'surv' }),
      labels: { fn: 'executeLeadUnmerge', style: 'paren' },
    });
    expect(counts).toEqual({ note: 1 });
    expect(note.updateMany).toHaveBeenCalledTimes(1);
    expect(note.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['n1'] }, leadId: 'surv' },
      data: { leadId: 'dup-1' },
    });
  });

  it('relação desconhecida aborta nos dois estilos de mensagem', async () => {
    expect(() =>
      assertKnownUnmergeRelations(plan, {}, { fn: 'executeLeadUnmerge', style: 'paren' }),
    ).toThrow('relação desconhecida na trilha (note)');
    await expect(
      restoreRelationsForUnmerge({
        plan,
        delegates: {},
        foreignKey: 'companyId',
        whereFor: () => ({}),
        labels: { fn: 'executeCompanyUnmerge', style: 'colon' },
      }),
    ).rejects.toThrow('relação desconhecida na trilha: note');
  });
});

describe('confirmedGroupKey', () => {
  it('mesma chave independente da ordem dos duplicados', () => {
    expect(confirmedGroupKey('surv', ['b', 'a'])).toBe(confirmedGroupKey('surv', ['a', 'b']));
    expect(confirmedGroupKey('surv', ['a'])).not.toBe(confirmedGroupKey('outro', ['a']));
  });
});
