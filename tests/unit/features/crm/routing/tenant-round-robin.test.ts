import { describe, expect, it } from 'vitest';
import { selectTenantRoundRobinDeterministic, type SalesRepCandidate } from '@/features/crm/routing/round-robin.js';

/**
 * SQUAD40-47-ROUTING — round-robin determinístico escopado por tenant.
 * Função pura: estado (cursor) é injetado e devolvido; nenhum Redis/DB global.
 */
describe('selectTenantRoundRobinDeterministic', () => {
  const rep = (id: string, over: Partial<SalesRepCandidate> = {}): SalesRepCandidate => ({
    id,
    name: `Rep ${id}`,
    routingActive: true,
    ...over,
  });

  const threeReps = [rep('rep-a'), rep('rep-b'), rep('rep-c')];

  it('é determinístico: mesma entrada produz o mesmo candidato', () => {
    const d1 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: threeReps,
      cursor: 4,
    });
    const d2 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: threeReps,
      cursor: 4,
    });
    expect(d1.assignedRepId).toBe(d2.assignedRepId);
    expect(d1.tenantOffset).toBe(d2.tenantOffset);
  });

  it('não depende da ordem do array de candidatos (ordenação canônica por id)', () => {
    const shuffled = [rep('rep-c'), rep('rep-a'), rep('rep-b')];
    const d1 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: threeReps,
      cursor: 2,
    });
    const d2 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: shuffled,
      cursor: 2,
    });
    expect(d2.assignedRepId).toBe(d1.assignedRepId);
    expect(d2.eligibleRepIds).toEqual(['rep-a', 'rep-b', 'rep-c']);
  });

  it('ignora candidatos inativos ou de férias e distribui só entre elegíveis', () => {
    const candidates = [
      rep('rep-a'),
      rep('rep-b', {
        vacationStartsAt: new Date('2020-01-01T00:00:00Z'),
        vacationEndsAt: new Date('2100-01-01T00:00:00Z'),
      }),
      rep('rep-c', { routingActive: false }),
      rep('rep-d'),
    ];
    const counts = new Map<string, number>();
    let cursor = 0;
    for (let i = 0; i < 6; i++) {
      const d = selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates,
        cursor,
      });
      counts.set(d.assignedRepId, (counts.get(d.assignedRepId) ?? 0) + 1);
      cursor = d.nextCursor;
    }
    expect([...counts.keys()].sort()).toEqual(['rep-a', 'rep-d']);
    expect(counts.get('rep-a')).toBe(3);
    expect(counts.get('rep-d')).toBe(3);
    expect(counts.has('rep-b')).toBe(false);
    expect(counts.has('rep-c')).toBe(false);
  });

  it('distribuição equilibrada: N atribuições sobre M elegíveis → cada um recebe N/M', () => {
    const counts = new Map<string, number>();
    let cursor = 0;
    for (let i = 0; i < 12; i++) {
      const d = selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates: threeReps,
        cursor,
      });
      counts.set(d.assignedRepId, (counts.get(d.assignedRepId) ?? 0) + 1);
      cursor = d.nextCursor;
      expect(d.nextCursor).toBe(i + 1);
    }
    expect(counts.size).toBe(3);
    for (const c of threeReps) {
      expect(counts.get(c.id)).toBe(4);
    }
  });

  it('redistribuição justa quando disponibilidade muda no meio da sequência', () => {
    // rep-b sai de férias após a 3ª atribuição.
    const counts = new Map<string, number>();
    let cursor = 0;
    for (let i = 0; i < 9; i++) {
      const candidates =
        i < 3
          ? [rep('rep-a'), rep('rep-b'), rep('rep-c')]
          : [
              rep('rep-a'),
              rep('rep-b', {
                vacationStartsAt: new Date('2020-01-01T00:00:00Z'),
                vacationEndsAt: new Date('2100-01-01T00:00:00Z'),
              }),
              rep('rep-c'),
            ];
      const d = selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates,
        cursor,
      });
      counts.set(d.assignedRepId, (counts.get(d.assignedRepId) ?? 0) + 1);
      cursor = d.nextCursor;
    }
    // rep-b recebeu no máximo as 3 primeiras atribuições; rep-a/rep-c absorvem o resto
    // com diferença de no máximo 1 entre si.
    const a = counts.get('rep-a') ?? 0;
    const c = counts.get('rep-c') ?? 0;
    const b = counts.get('rep-b') ?? 0;
    expect(Math.abs(a - c)).toBeLessThanOrEqual(1);
    expect(b).toBeLessThanOrEqual(3);
    expect(a + b + c).toBe(9);
  });

  it('tenants distintos têm cursores independentes e offsets próprios', () => {
    const dA0 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-A',
      candidates: threeReps,
      cursor: 0,
    });
    const dB0 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-B',
      candidates: threeReps,
      cursor: 0,
    });
    // Mesmo cursor, tenants diferentes → decisão independente (offsets podem coincidir,
    // mas a trilha registra o tenant de cada um).
    expect(dA0.nextCursor).toBe(1);
    expect(dB0.nextCursor).toBe(1);
    expect(dA0.reason).toContain('tenant=tenant-A');
    expect(dB0.reason).toContain('tenant=tenant-B');

    // O cursor de um tenant não altera a sequência do outro.
    const dA5 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-A',
      candidates: threeReps,
      cursor: 5,
    });
    const dB0again = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-B',
      candidates: threeReps,
      cursor: 0,
    });
    expect(dB0again.assignedRepId).toBe(dB0.assignedRepId);
    expect(dA5.assignedRepId).toBe(
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-A',
        candidates: threeReps,
        cursor: 5,
      }).assignedRepId,
    );
  });

  it('lança erro observável quando não há nenhum elegível', () => {
    expect(() =>
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates: [
          rep('rep-x', { routingActive: false }),
          rep('rep-y', {
            vacationStartsAt: new Date('2020-01-01T00:00:00Z'),
            vacationEndsAt: new Date('2100-01-01T00:00:00Z'),
          }),
        ],
        cursor: 0,
      }),
    ).toThrow('Nenhum vendedor ativo e disponível');
    expect(() =>
      selectTenantRoundRobinDeterministic({ tenantId: 'tenant-1', candidates: [], cursor: 0 }),
    ).toThrow('Nenhum vendedor ativo e disponível');
  });

  it('rejeita entradas inválidas: tenantId vazio e cursor não inteiro', () => {
    expect(() =>
      selectTenantRoundRobinDeterministic({
        tenantId: '   ',
        candidates: threeReps,
        cursor: 0,
      }),
    ).toThrow('tenantId é obrigatório');
    expect(() =>
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates: threeReps,
        cursor: 1.5,
      }),
    ).toThrow('Cursor de roteamento inválido');
  });

  it('retorna trilha de decisão completa para auditoria (sem PII)', () => {
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: [
        rep('rep-b'),
        rep('rep-a', {
          vacationStartsAt: new Date('2020-01-01T00:00:00Z'),
          vacationEndsAt: new Date('2100-01-01T00:00:00Z'),
        }),
      ],
      cursor: 3,
    });
    expect(d.eligibleRepIds).toEqual(['rep-b']);
    expect(d.assignedRepId).toBe('rep-b');
    expect(d.tenantOffset).toBe(0); // único elegível → offset sempre 0
    expect(d.nextCursor).toBe(4);
    expect(d.reason).toContain('cursor=3');
    expect(d.strategy).toBe('tenant-weighted-round-robin-v2');
    expect(JSON.stringify(d)).not.toContain('Rep '); // sem nomes (PII fora da trilha)
  });

  it('rejeita cursor negativo', () => {
    expect(() =>
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates: threeReps,
        cursor: -1,
      }),
    ).toThrow('Cursor de roteamento inválido');
  });

  it('ordem canônica createdAt-id: entrada mais antiga primeiro, empate por id', () => {
    const candidates = [
      rep('rep-z', { createdAt: new Date('2026-01-01') }),
      rep('rep-a', { createdAt: new Date('2026-01-01') }),
      rep('rep-m', { createdAt: new Date('2025-12-31') }),
      rep('rep-sem-data'),
    ];
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates,
      cursor: 0,
      canonicalOrder: 'createdAt-id',
    });
    expect(d.eligibleRepIds).toEqual(['rep-m', 'rep-a', 'rep-z', 'rep-sem-data']);
    expect(d.reason).toContain('order=createdAt-id');
  });

  it('lockedUntil futuro exclui do rodízio com motivo bloqueado na trilha', () => {
    const now = new Date('2026-12-13T12:00:00Z');
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: [
        rep('rep-a', { lockedUntil: new Date('2026-12-13T13:00:00Z') }),
        rep('rep-b', { lockedUntil: new Date('2026-12-13T11:00:00Z') }), // já venceu
        rep('rep-c', { lockedUntil: null }),
      ],
      cursor: 0,
      now,
    });
    expect(d.eligibleRepIds).toEqual(['rep-b', 'rep-c']);
    expect(d.excluded).toEqual([{ repId: 'rep-a', reason: 'bloqueado' }]);
    expect(d.reason).toContain('excluded=rep-a:bloqueado');
    expect(d.assignedRepId).not.toBe('rep-a');
  });

  it('lockedUntil inválido não exclui (mesma semântica da autenticação)', () => {
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: [rep('rep-a', { lockedUntil: 'não-é-data' })],
      cursor: 0,
      now: new Date('2026-12-13T12:00:00Z'),
    });
    expect(d.assignedRepId).toBe('rep-a');
    expect(d.excluded).toEqual([]);
  });

  it('todos bloqueados: lança erro observável, sem atribuição silenciosa', () => {
    const now = new Date('2026-12-13T12:00:00Z');
    expect(() =>
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates: [
          rep('rep-a', { lockedUntil: new Date('2026-12-14T00:00:00Z') }),
          rep('rep-b', {
            vacationStartsAt: new Date('2020-01-01T00:00:00Z'),
            vacationEndsAt: new Date('2100-01-01T00:00:00Z'),
          }),
        ],
        cursor: 0,
        now,
      }),
    ).toThrow('Nenhum vendedor ativo e disponível');
  });

  it('ids duplicados contam uma vez só', () => {
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: [rep('rep-a'), rep('rep-a'), rep('rep-b')],
      cursor: 0,
    });
    expect(d.eligibleRepIds).toEqual(['rep-a', 'rep-b']);
  });
});

describe('Fatia 2 — pesos, férias [início, fim) e score quente (opção A)', () => {
  const rep = (id: string, over: Partial<SalesRepCandidate> = {}): SalesRepCandidate => ({
    id,
    name: `Rep ${id}`,
    routingActive: true,
    ...over,
  });

  function distribute(
    candidates: SalesRepCandidate[],
    total: number,
    over: { score?: number | null; now?: Date } = {},
  ) {
    const counts = new Map<string, number>();
    const sequence: string[] = [];
    let cursor = 0;
    for (let i = 0; i < total; i++) {
      const d = selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates,
        cursor,
        ...over,
      });
      counts.set(d.assignedRepId, (counts.get(d.assignedRepId) ?? 0) + 1);
      sequence.push(d.assignedRepId);
      cursor = d.nextCursor;
    }
    return { counts, sequence };
  }

  it('proporção exata: pesos 5/1/1 em 700 atribuições ⇒ 500/100/100', () => {
    const { counts } = distribute(
      [
        rep('rep-a', { performanceWeight: 5 }),
        rep('rep-b', { performanceWeight: 1 }),
        rep('rep-c', { performanceWeight: 1 }),
      ],
      700,
    );
    expect(counts.get('rep-a')).toBe(500);
    expect(counts.get('rep-b')).toBe(100);
    expect(counts.get('rep-c')).toBe(100);
  });

  it('suavidade: peso 5 com outros no pool não recebe 5 seguidos no ciclo', () => {
    const { sequence } = distribute(
      [
        rep('rep-a', { performanceWeight: 5 }),
        rep('rep-b', { performanceWeight: 1 }),
        rep('rep-c', { performanceWeight: 1 }),
      ],
      70,
    );
    let run = 1;
    let maxRun = 1;
    for (let i = 1; i < sequence.length; i++) {
      run = sequence[i] === sequence[i - 1] ? run + 1 : 1;
      maxRun = Math.max(maxRun, run);
    }
    expect(maxRun).toBeLessThan(5);
  });

  it('pesos iguais ⇒ idêntico ao round-robin anterior (ordem canônica, regressão)', () => {
    const candidates = [rep('rep-a'), rep('rep-b'), rep('rep-c')];
    const { sequence } = distribute(candidates, 9);
    // Sequência é a ordem canônica rotacionada pelo offset do tenant.
    const canonical = ['rep-a', 'rep-b', 'rep-c'];
    const start = canonical.indexOf(sequence[0]);
    const expected = Array.from({ length: 9 }, (_, i) => canonical[(start + i) % 3]);
    expect(sequence).toEqual(expected);
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates,
      cursor: 0,
    });
    expect(d.cycleLength).toBe(3);
    expect(d.scoreBand).toBe('comum');
  });

  it('fronteira de férias [início, fim) UTC: início exclui, fim reentra', () => {
    const vacation = {
      vacationStartsAt: new Date('2026-12-20T00:00:00Z'),
      vacationEndsAt: new Date('2027-01-05T00:00:00Z'),
    };
    const candidates = [rep('rep-a', vacation), rep('rep-b')];
    const at = (iso: string) =>
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates,
        cursor: 0,
        now: new Date(iso),
      });

    // Antes do início: elegível.
    expect(at('2026-12-19T23:59:59Z').eligibleRepIds).toEqual(['rep-a', 'rep-b']);
    // No instante do início: de férias.
    const atStart = at('2026-12-20T00:00:00Z');
    expect(atStart.eligibleRepIds).toEqual(['rep-b']);
    expect(atStart.excluded).toEqual([{ repId: 'rep-a', reason: 'ferias' }]);
    // Um segundo antes do fim: ainda de férias.
    expect(at('2027-01-04T23:59:59Z').eligibleRepIds).toEqual(['rep-b']);
    // No instante do fim: voltou.
    expect(at('2027-01-05T00:00:00Z').eligibleRepIds).toEqual(['rep-a', 'rep-b']);
  });

  it('precedência de motivo: inativo → ferias → bloqueado', () => {
    const now = new Date('2026-12-25T00:00:00Z');
    const vacation = {
      vacationStartsAt: new Date('2026-12-20T00:00:00Z'),
      vacationEndsAt: new Date('2027-01-05T00:00:00Z'),
    };
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: [
        rep('rep-a', { routingActive: false, ...vacation }),
        rep('rep-b', { ...vacation, lockedUntil: new Date('2027-01-01T00:00:00Z') }),
        rep('rep-c'),
      ],
      cursor: 0,
      now,
    });
    expect(d.excluded).toEqual([
      { repId: 'rep-a', reason: 'inativo' },
      { repId: 'rep-b', reason: 'ferias' },
    ]);
    expect(d.assignedRepId).toBe('rep-c');
  });

  it('férias no meio da sequência redistribui proporcional entre restantes', () => {
    const now = new Date('2026-12-25T00:00:00Z');
    const { counts } = distribute(
      [
        rep('rep-a', {
          performanceWeight: 5,
          vacationStartsAt: new Date('2026-12-20T00:00:00Z'),
          vacationEndsAt: new Date('2027-01-05T00:00:00Z'),
        }),
        rep('rep-b', { performanceWeight: 3 }),
        rep('rep-c', { performanceWeight: 1 }),
      ],
      400,
      { now },
    );
    expect(counts.has('rep-a')).toBe(false);
    expect(counts.get('rep-b')).toBe(300);
    expect(counts.get('rep-c')).toBe(100);
  });

  it('score quente (opção A): só faixa de peso ≥ limiar, proporcional dentro dela', () => {
    const candidates = [
      rep('rep-a', { performanceWeight: 5 }),
      rep('rep-b', { performanceWeight: 3 }),
      rep('rep-c', { performanceWeight: 1 }),
    ];
    const { counts } = distribute(candidates, 800, { score: 90 });
    expect(counts.get('rep-a')).toBe(500);
    expect(counts.get('rep-b')).toBe(300);
    expect(counts.has('rep-c')).toBe(false);
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates,
      cursor: 0,
      score: 75, // limiar é inclusivo
    });
    expect(d.scoreBand).toBe('quente');
    expect(d.cycleLength).toBe(8);
  });

  it('faixa quente vazia cai para o pool inteiro com motivo na trilha', () => {
    const candidates = [rep('rep-a', { performanceWeight: 2 }), rep('rep-b')];
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates,
      cursor: 0,
      score: 100,
    });
    expect(d.scoreBand).toBe('faixa_quente_vazia');
    expect(['rep-a', 'rep-b']).toContain(d.assignedRepId);
    expect(d.reason).toContain('band=faixa_quente_vazia');
  });

  it('score null ou abaixo do limiar = faixa comum (pool inteiro)', () => {
    const candidates = [rep('rep-a', { performanceWeight: 5 }), rep('rep-b')];
    for (const score of [null, 74]) {
      const d = selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates,
        cursor: 0,
        score,
      });
      expect(d.scoreBand).toBe('comum');
      expect(d.cycleLength).toBe(6);
    }
  });

  it('limiares configuráveis por org são respeitados', () => {
    const candidates = [rep('rep-a', { performanceWeight: 2 }), rep('rep-b')];
    const d = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates,
      cursor: 0,
      score: 50,
      hotScoreThreshold: 50,
      hotWeightThreshold: 2,
    });
    expect(d.scoreBand).toBe('quente');
    expect(d.assignedRepId).toBe('rep-a');
  });

  it('peso inválido e score inválido: erro observável, sem atribuição silenciosa', () => {
    for (const performanceWeight of [0, 6, 1.5, Number.NaN]) {
      expect(() =>
        selectTenantRoundRobinDeterministic({
          tenantId: 'tenant-1',
          candidates: [rep('rep-a', { performanceWeight }), rep('rep-b')],
          cursor: 0,
        }),
      ).toThrow('Peso de roteamento inválido');
    }
    for (const score of [-1, 101, Number.NaN]) {
      expect(() =>
        selectTenantRoundRobinDeterministic({
          tenantId: 'tenant-1',
          candidates: [rep('rep-a')],
          cursor: 0,
          score,
        }),
      ).toThrow('Score de roteamento inválido');
    }
  });

  it('período de férias incompleto ou invertido: erro observável', () => {
    expect(() =>
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates: [rep('rep-a', { vacationStartsAt: new Date('2026-12-20T00:00:00Z') })],
        cursor: 0,
      }),
    ).toThrow('Período de férias incompleto');
    expect(() =>
      selectTenantRoundRobinDeterministic({
        tenantId: 'tenant-1',
        candidates: [
          rep('rep-a', {
            vacationStartsAt: new Date('2027-01-05T00:00:00Z'),
            vacationEndsAt: new Date('2026-12-20T00:00:00Z'),
          }),
        ],
        cursor: 0,
      }),
    ).toThrow('Período de férias inválido');
  });

  it('trilha v2 reproduzível: snapshot com pesos, hash estável e sem PII', () => {
    const candidates = [
      rep('rep-a', { performanceWeight: 5 }),
      rep('rep-b', { routingActive: false }),
      rep('rep-c', { performanceWeight: 2 }),
    ];
    const d1 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates,
      cursor: 3,
      score: 90,
    });
    const d2 = selectTenantRoundRobinDeterministic({
      tenantId: 'tenant-1',
      candidates: [...candidates].reverse(),
      cursor: 3,
      score: 90,
    });
    expect(d1.assignedRepId).toBe(d2.assignedRepId);
    expect(d1.snapshotHash).toBe(d2.snapshotHash);
    expect(d1.eligibleWeights).toEqual([
      { repId: 'rep-a', weight: 5 },
      { repId: 'rep-c', weight: 2 },
    ]);
    expect(d1.strategy).toBe('tenant-weighted-round-robin-v2');
    expect(JSON.stringify(d1)).not.toContain('Rep ');
  });
});
