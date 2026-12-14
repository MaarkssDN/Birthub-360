import { describe, expect, it } from 'vitest';
import {
  detectScoredDuplicates,
  planContactMerge,
  type ScoredCrmContact,
} from '../dedup.service.js';
import {
  buildDuplicateGroups,
  buildMergeJournal,
  evaluateMatchPairs,
  ignoreFingerprint,
  planHash,
  planRevert,
  suggestSurvivor,
  tierForReasons,
} from '../dedupGroups.js';

/**
 * Fatia 1a do desenho CRM-DEDUP-DESIGN-48 (G4 Silas R1/R2): tiers e
 * agrupamento, sobrevivente determinístico, journal+reversão de vínculos
 * e métricas de falso positivo em base sintética rotulada. Sem dado real.
 */

const contact = (over: Partial<ScoredCrmContact> & { id: string }): ScoredCrmContact => ({
  organizationId: 'org-1',
  name: 'Contato Sintetico',
  ...over,
});

describe('tierForReasons', () => {
  it('e-mail/documento = A, telefone = A-, nome = C; vale a razão mais forte', () => {
    expect(tierForReasons(['EMAIL'])).toBe('A');
    expect(tierForReasons(['DOCUMENT', 'FUZZY_NAME'])).toBe('A');
    expect(tierForReasons(['PHONE_E164', 'PHONETIC_NAME'])).toBe('A-');
    expect(tierForReasons(['PHONETIC_NAME'])).toBe('C');
    expect(tierForReasons(['FUZZY_NAME'])).toBe('C');
  });
});

describe('buildDuplicateGroups', () => {
  it('grupo inteiro em chave forte nasce pré-selecionado', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', email: 'ana@exemplo.com' }),
      contact({ id: 'c2', email: 'ANA@exemplo.com' }),
      contact({ id: 'c3', email: 'ana@exemplo.com' }),
    ]);
    const groups = buildDuplicateGroups(matches);
    expect(groups).toHaveLength(1);
    expect(groups[0].memberIds).toEqual(['c1', 'c2', 'c3']);
    expect(groups[0].tier).toBe('A');
    expect(groups[0].preselected).toBe(true);
  });

  it('cadeia A+C fica com o tier do elo mais fraco e não pré-seleciona', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', name: 'Felipe Souza', email: 'felipe@exemplo.com' }),
      contact({ id: 'c2', name: 'Felipe Souza', email: 'felipe@exemplo.com' }),
      // c3 só casa por nome fonético com o grupo
      contact({ id: 'c3', name: 'Phelipe Sousa', email: 'outro@exemplo.com' }),
    ]);
    const groups = buildDuplicateGroups(matches);
    const group = groups.find((g) => g.memberIds.includes('c1'));
    expect(group?.memberIds).toContain('c2');
    if (group?.memberIds.includes('c3')) {
      expect(group.tier).toBe('C');
      expect(group.preselected).toBe(false);
    }
  });

  it('nunca funde tenants diferentes', () => {
    const matches = detectScoredDuplicates([
      contact({ id: 'c1', email: 'ana@exemplo.com' }),
      contact({ id: 'c2', email: 'ana@exemplo.com', organizationId: 'org-2' }),
    ]);
    expect(matches).toHaveLength(0);
    expect(buildDuplicateGroups(matches)).toHaveLength(0);
  });
});

describe('suggestSurvivor', () => {
  it('vínculo externo vence; desempate determinístico por antiguidade e id', () => {
    const { survivorId, ranking } = suggestSurvivor([
      {
        id: 'c2',
        fields: { name: 'Ana', email: 'a@x.com' },
        relationCount: 50,
        createdAt: '2026-01-01',
      },
      { id: 'c1', fields: { name: 'Ana' }, hasExternalId: true, createdAt: '2026-02-01' },
    ]);
    expect(survivorId).toBe('c1');
    expect(ranking[0].reasons).toContain('vinculo-externo');

    const tie = suggestSurvivor([
      { id: 'c9', fields: { name: 'Ana' }, createdAt: '2026-01-01' },
      { id: 'c3', fields: { name: 'Ana' }, createdAt: '2026-01-01' },
    ]);
    expect(tie.survivorId).toBe('c3');
  });
});

describe('ignoreFingerprint e planHash', () => {
  it('ignore estável à ordem; muda se a chave forte mudar (DEDUP-20)', () => {
    const a = ignoreFingerprint('org-1', ['c2', 'c1'], ['email:ana@exemplo.com']);
    const b = ignoreFingerprint('org-1', ['c1', 'c2'], ['email:ana@exemplo.com']);
    const c = ignoreFingerprint('org-1', ['c1', 'c2'], ['email:nova@exemplo.com']);
    expect(a).toBe(b);
    expect(c).not.toBe(a);
  });

  it('planHash invalida quando um registro do grupo é editado (DEDUP-15)', () => {
    const before = planHash('org-1', [
      { id: 'c1', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'c2', updatedAt: '2026-01-01T00:00:00Z' },
    ]);
    const after = planHash('org-1', [
      { id: 'c1', updatedAt: '2026-01-02T00:00:00Z' },
      { id: 'c2', updatedAt: '2026-01-01T00:00:00Z' },
    ]);
    expect(after).not.toBe(before);
  });
});

describe('journal + reversão de vínculos (R2 / DEDUP-18/19)', () => {
  // Loja sintética em memória: contatos + relações (lead/atividade/nota).
  const buildStore = () => ({
    contacts: new Map([
      [
        'c1',
        {
          id: 'c1',
          deleted: false,
          fields: { name: 'Ana', email: 'ana@exemplo.com', phone: null },
        },
      ],
      [
        'c2',
        {
          id: 'c2',
          deleted: false,
          fields: { name: 'Ana S.', email: 'ana@exemplo.com', phone: '+5516999990000' },
        },
      ],
    ]),
    relations: [
      { type: 'lead', id: 'l1', contactId: 'c2' },
      { type: 'activity', id: 'a1', contactId: 'c2' },
      { type: 'note', id: 'n1', contactId: 'c1' },
    ],
  });

  it('merge move vínculos e reversão restaura exatamente o estado anterior', () => {
    const store = buildStore();
    const survivor = store.contacts.get('c1')!;
    const duplicate = store.contacts.get('c2')!;
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: survivor.fields },
      { id: 'c2', organizationId: 'org-1', fields: duplicate.fields },
    );
    const journal = buildMergeJournal({
      plan,
      survivorFieldsBefore: { ...survivor.fields },
      duplicateFieldsBefore: { ...duplicate.fields },
      movedRelations: store.relations
        .filter((r) => r.contactId === 'c2')
        .map(({ type, id }) => ({ type, id })),
      absorbedExternalIds: ['bitrix:123'],
      idempotencyKey: 'plan-1:c1:c2',
    });

    // Aplica o merge na loja sintética
    survivor.fields = { ...journal.survivorFieldsAfter } as typeof survivor.fields;
    duplicate.deleted = true;
    for (const rel of journal.movedRelations) {
      store.relations.find((r) => r.id === rel.id)!.contactId = rel.toId;
    }
    // Relação nova criada no sobrevivente depois do merge (DEDUP-18)
    store.relations.push({ type: 'lead', id: 'l2', contactId: 'c1' });

    const revert = planRevert(journal, survivor.fields);
    expect(revert.status).toBe('READY');
    if (revert.status !== 'READY') throw new Error('unreachable');
    survivor.fields = { ...revert.survivorFields } as typeof survivor.fields;
    duplicate.deleted = false;
    duplicate.fields = { ...revert.duplicateFields } as typeof duplicate.fields;
    for (const rel of revert.relationsBack) {
      store.relations.find((r) => r.id === rel.id)!.contactId = rel.toId;
    }

    expect(survivor.fields).toEqual({ name: 'Ana', email: 'ana@exemplo.com', phone: null });
    expect(duplicate.deleted).toBe(false);
    expect(duplicate.fields.phone).toBe('+5516999990000');
    expect(store.relations.find((r) => r.id === 'l1')!.contactId).toBe('c2');
    expect(store.relations.find((r) => r.id === 'a1')!.contactId).toBe('c2');
    // A relação nova não volta: só as do journal
    expect(store.relations.find((r) => r.id === 'l2')!.contactId).toBe('c1');
    expect(revert.releaseExternalIds).toEqual(['bitrix:123']);
  });

  it('campo editado depois do merge bloqueia a reversão (REVERT_CONFLICT)', () => {
    const plan = planContactMerge(
      { id: 'c1', organizationId: 'org-1', fields: { name: 'Ana', phone: null } },
      { id: 'c2', organizationId: 'org-1', fields: { name: 'Ana', phone: '+5516999990000' } },
    );
    const journal = buildMergeJournal({
      plan,
      survivorFieldsBefore: { name: 'Ana', phone: null },
      duplicateFieldsBefore: { name: 'Ana', phone: '+5516999990000' },
      movedRelations: [],
      idempotencyKey: 'plan-1:c1:c2',
    });
    const revert = planRevert(journal, { name: 'Ana', phone: '+5516111112222' });
    expect(revert.status).toBe('REVERT_CONFLICT');
    if (revert.status === 'REVERT_CONFLICT') expect(revert.changedFields).toEqual(['phone']);
  });
});

describe('métricas em base sintética rotulada (R1)', () => {
  // Verdade: 3 pares duplicados reais. Negativos difíceis: telefone
  // compartilhado (família), homônimos, nome parecido de pessoa distinta.
  const dataset: ScoredCrmContact[] = [
    contact({ id: 'd1a', name: 'Ana Lima', email: 'ana@exemplo.com' }),
    contact({ id: 'd1b', name: 'Ana Lima', email: 'ANA@exemplo.com' }),
    contact({ id: 'd2a', name: 'Bruno Reis', phone: '(16) 99999-0001' }),
    contact({ id: 'd2b', name: 'Bruno Reis', phone: '+55 16 99999-0001' }),
    contact({ id: 'd3a', name: 'Carla Mota', document: '123.456.789-09' }),
    contact({ id: 'd3b', name: 'Carla Mota', document: '12345678909' }),
    // negativos difíceis
    contact({ id: 'n1', name: 'Diego Pai', phone: '(16) 3333-0000' }),
    contact({ id: 'n2', name: 'Diego Filho', phone: '+551633330000' }),
    contact({ id: 'n3', name: 'Maria Silva', email: 'maria1@exemplo.com' }),
    contact({ id: 'n4', name: 'Maria Silva', email: 'maria2@exemplo.com' }),
    contact({ id: 'n5', name: 'Joao Pedro Santos', email: 'jp@exemplo.com' }),
    contact({ id: 'n6', name: 'Joao Paulo Santos', email: 'jpaulo@exemplo.com' }),
  ];
  const truth = [
    { aId: 'd1a', bId: 'd1b' },
    { aId: 'd2a', bId: 'd2b' },
    { aId: 'd3a', bId: 'd3b' },
  ];

  it('tier A: precisão total nesta base; telefone compartilhado fica fora', () => {
    const matches = detectScoredDuplicates(dataset);
    const tierA = matches
      .filter((m) => tierForReasons(m.reasons) === 'A')
      .map((m) => ({ aId: m.primaryId, bId: m.duplicateId }));
    const metrics = evaluateMatchPairs(tierA, truth);
    expect(metrics.falsePositives).toBe(0);
    expect(metrics.precision).toBe(1);
    // d2 (só telefone, A-) não entra no tier A: recall parcial é esperado
    expect(metrics.truePositives).toBe(2);
  });

  it('A + A-: recall sobe e o falso positivo do telefone compartilhado aparece medido', () => {
    const matches = detectScoredDuplicates(dataset);
    const strong = matches
      .filter((m) => ['A', 'A-'].includes(tierForReasons(m.reasons)))
      .map((m) => ({ aId: m.primaryId, bId: m.duplicateId }));
    const metrics = evaluateMatchPairs(strong, truth);
    expect(metrics.recall).toBe(1);
    // n1×n2 (telefone da família) é o falso positivo conhecido do tier A-
    expect(metrics.falsePositives).toBe(1);
    expect(metrics.precision).toBeCloseTo(3 / 4);
  });

  it('incluir tier C (nome) derruba a precisão — por isso C nunca pré-seleciona', () => {
    const matches = detectScoredDuplicates(dataset);
    const all = matches.map((m) => ({ aId: m.primaryId, bId: m.duplicateId }));
    const metrics = evaluateMatchPairs(all, truth);
    expect(metrics.falsePositives).toBeGreaterThanOrEqual(2);
    expect(metrics.precision).toBeLessThan(3 / 4);
  });
});
