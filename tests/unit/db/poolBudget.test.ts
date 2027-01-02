import { describe, expect, it } from 'vitest';
import { recommendPoolBudget, validatePoolBudget } from '../../../src/lib/db/poolBudget.js';

/**
 * C37 (10 Mara) — orçamento cruzado de conexões.
 * Teto de referência: pooler em modo session, pool_size 15 (documentado em
 * src/lib/prisma.ts). Defaults históricos: prisma 10 + checkpointer 5.
 */
describe('validatePoolBudget', () => {
  it('reprova a configuração histórica 10+5 num processo só (sem reserva, teto 15)', () => {
    const result = validatePoolBudget({
      environment: 'production',
      poolerLimit: 15,
      processes: [{ name: 'api', replicas: 1, prismaMax: 10, checkpointerMax: 5 }],
    });
    expect(result.ok).toBe(false);
    expect(result.totals.fleet).toBe(15);
    expect(result.totals.reserve).toBe(2);
    expect(result.errors.join(' ')).toContain('estoura o pooler');
  });

  it('reprova pool auxiliar sem max explícito (prune caindo no default pg=10)', () => {
    const result = validatePoolBudget({
      environment: 'production',
      poolerLimit: 15,
      processes: [
        {
          name: 'worker',
          replicas: 1,
          prismaMax: 9,
          checkpointerMax: 3,
          auxPools: [{ name: 'checkpointer-prune' }],
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toContain('checkpointer-prune');
    // A soma conta o default conhecido (10), não finge que o pool não existe.
    expect(result.totals.fleet).toBe(22);
  });

  it('aprova o dimensionamento recomendado p/ 1 processo (9+3+1, reserva 2)', () => {
    const result = validatePoolBudget({
      environment: 'production',
      poolerLimit: 15,
      processes: [
        {
          name: 'api',
          replicas: 1,
          prismaMax: 9,
          checkpointerMax: 3,
          auxPools: [{ name: 'checkpointer-prune', max: 1 }],
        },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.totals).toMatchObject({ fleet: 13, reserve: 2, headroom: 0 });
  });

  it('reprova 2 réplicas de 10+5 mesmo com cada processo "dentro do teto"', () => {
    const result = validatePoolBudget({
      environment: 'production',
      poolerLimit: 15,
      processes: [{ name: 'api', replicas: 2, prismaMax: 10, checkpointerMax: 5 }],
    });
    expect(result.ok).toBe(false);
    expect(result.totals.fleet).toBe(30);
  });

  it('aprova api+worker dimensionados (4+1+1 e 4+1+1, frota 12)', () => {
    const result = validatePoolBudget({
      environment: 'production',
      poolerLimit: 15,
      processes: [
        { name: 'api', replicas: 1, prismaMax: 4, checkpointerMax: 1, auxPools: [{ name: 'aux', max: 1 }] },
        { name: 'worker', replicas: 1, prismaMax: 4, checkpointerMax: 1, auxPools: [{ name: 'checkpointer-prune', max: 1 }] },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.totals.fleet).toBe(12);
    expect(result.totals.headroom).toBe(1);
  });

  it('reprova valores inválidos vindos de parse de env (0, negativo, NaN, fracionário)', () => {
    for (const prismaMax of [0, -3, Number.NaN, 2.5]) {
      const result = validatePoolBudget({
        environment: 'production',
        poolerLimit: 15,
        processes: [{ name: 'api', replicas: 1, prismaMax, checkpointerMax: 3 }],
      });
      expect(result.ok).toBe(false);
    }
  });

  it('production sem poolerLimit declarado falha fechado; test sem teto só avisa', () => {
    const prod = validatePoolBudget({
      environment: 'production',
      poolerLimit: null,
      processes: [{ name: 'api', replicas: 1, prismaMax: 10, checkpointerMax: 5 }],
    });
    expect(prod.ok).toBe(false);

    const test = validatePoolBudget({
      environment: 'test',
      poolerLimit: null,
      processes: [{ name: 'api', replicas: 1, prismaMax: 25, checkpointerMax: 5 }],
    });
    expect(test.ok).toBe(true);
    expect(test.warnings.length).toBeGreaterThan(0);
    expect(test.totals.headroom).toBeNull();
  });

  it('cota por tenant é informativa: tenants > prismaMax avisa fila, não reprova', () => {
    const result = validatePoolBudget({
      environment: 'production',
      poolerLimit: 15,
      activeTenants: 30,
      processes: [
        { name: 'api', replicas: 1, prismaMax: 9, checkpointerMax: 3, auxPools: [{ name: 'aux', max: 1 }] },
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.totals.maxConcurrentPerTenant).toBe(1);
    expect(result.warnings.join(' ')).toContain('tenants ativos');
  });
});

describe('recommendPoolBudget', () => {
  it('pooler 15, 1 processo: prisma 9 + checkpointer 3 + aux 1, reserva 2', () => {
    expect(recommendPoolBudget({ poolerLimit: 15, processCount: 1 })).toMatchObject({
      feasible: true,
      prismaMax: 9,
      checkpointerMax: 3,
      auxMax: 1,
      reserve: 2,
      fleet: 13,
    });
  });

  it('pooler 15, 2 processos: prisma 4 + checkpointer 1 + aux 1 por processo', () => {
    expect(recommendPoolBudget({ poolerLimit: 15, processCount: 2 })).toMatchObject({
      feasible: true,
      prismaMax: 4,
      checkpointerMax: 1,
      auxMax: 1,
      fleet: 12,
    });
  });

  it('recomendação sempre passa no validador (propriedade)', () => {
    for (const processCount of [1, 2, 3]) {
      const rec = recommendPoolBudget({ poolerLimit: 15, processCount });
      expect(rec.feasible).toBe(true);
      const result = validatePoolBudget({
        environment: 'production',
        poolerLimit: 15,
        reserve: rec.reserve,
        processes: Array.from({ length: processCount }, (_, i) => ({
          name: `proc-${i}`,
          replicas: 1,
          prismaMax: rec.prismaMax,
          checkpointerMax: rec.checkpointerMax,
          auxPools: [{ name: 'aux', max: rec.auxMax }],
        })),
      });
      expect(result.ok).toBe(true);
    }
  });

  it('inviável quando o teto não comporta os processos (não aperta até fingir)', () => {
    const rec = recommendPoolBudget({ poolerLimit: 15, processCount: 6 });
    expect(rec.feasible).toBe(false);
    expect(rec.reason).toContain('Suba o pool_size');
  });
});
