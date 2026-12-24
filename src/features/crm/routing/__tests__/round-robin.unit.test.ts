import { describe, expect, it } from 'vitest';
import {
  assignLeadRoundRobinAvailableOnly,
  assignLeadWeightedByScore,
  type SalesRepCandidate,
  type WeightedSalesRepCandidate,
} from '../round-robin.js';

describe('Trilha C.2 — Round-Robin de Distribuição de Leads', () => {
  const candidates: readonly SalesRepCandidate[] = [
    { id: 'rep-1', name: 'Ana', active: true, onVacation: false },
    { id: 'rep-2', name: 'Carlos', active: true, onVacation: true }, // Férias
    { id: 'rep-3', name: 'Beatriz', active: false, onVacation: false }, // Inativo
    { id: 'rep-4', name: 'Daniel', active: true, onVacation: false },
  ];

  it('assignLeadRoundRobinAvailableOnly: ignora vendedores inativos ou de férias', () => {
    // Disponíveis: Ana (rep-1) e Daniel (rep-4)
    const first = assignLeadRoundRobinAvailableOnly({
      candidates,
      lastAssignedIndex: -1,
    });
    expect(first.assignedRep.id).toBe('rep-1');
    expect(first.nextIndex).toBe(0);

    const second = assignLeadRoundRobinAvailableOnly({
      candidates,
      lastAssignedIndex: first.nextIndex,
    });
    expect(second.assignedRep.id).toBe('rep-4');
    expect(second.nextIndex).toBe(1);

    const third = assignLeadRoundRobinAvailableOnly({
      candidates,
      lastAssignedIndex: second.nextIndex,
    });
    expect(third.assignedRep.id).toBe('rep-1');
    expect(third.nextIndex).toBe(0);
  });

  it('assignLeadRoundRobinAvailableOnly: lança erro se não houver vendedor disponível', () => {
    expect(() =>
      assignLeadRoundRobinAvailableOnly({
        candidates: [{ id: 'rep-x', name: 'X', active: false, onVacation: false }],
        lastAssignedIndex: 0,
      }),
    ).toThrow('Nenhum vendedor ativo e disponível');
  });

  describe('assignLeadWeightedByScore — roteamento ponderado por score', () => {
    const weightedCandidates: readonly WeightedSalesRepCandidate[] = [
      {
        id: 'rep-junior-1',
        name: 'Junior 1',
        active: true,
        onVacation: false,
        performanceWeight: 1,
      },
      {
        id: 'rep-senior-1',
        name: 'Senior 1',
        active: true,
        onVacation: false,
        performanceWeight: 3,
      }, // Top performer
      {
        id: 'rep-junior-2',
        name: 'Junior 2',
        active: true,
        onVacation: false,
        performanceWeight: 1,
      },
      {
        id: 'rep-senior-2',
        name: 'Senior 2',
        active: true,
        onVacation: false,
        performanceWeight: 2,
      }, // Top performer
    ];

    it('direciona leads quentes (score >= 75) para os top performers (peso >= 2)', () => {
      // Top performers: Senior 1 e Senior 2
      const first = assignLeadWeightedByScore({
        candidates: weightedCandidates,
        leadScore: 90,
        lastAssignedIndex: -1,
      });
      expect(first.assignedRep.id).toBe('rep-senior-1');

      const second = assignLeadWeightedByScore({
        candidates: weightedCandidates,
        leadScore: 80,
        lastAssignedIndex: first.nextIndex,
      });
      expect(second.assignedRep.id).toBe('rep-senior-2');
    });

    it('distribui leads normais (score < 75) entre todos os disponíveis', () => {
      // Todos os 4 disponíveis
      const first = assignLeadWeightedByScore({
        candidates: weightedCandidates,
        leadScore: 50,
        lastAssignedIndex: -1,
      });
      expect(first.assignedRep.id).toBe('rep-junior-1');

      const second = assignLeadWeightedByScore({
        candidates: weightedCandidates,
        leadScore: 40,
        lastAssignedIndex: first.nextIndex,
      });
      expect(second.assignedRep.id).toBe('rep-senior-1');
    });

    it('cursor único: alternar quente/normal não repete vendedor nem reinicia o rodízio', () => {
      const hot = assignLeadWeightedByScore({
        candidates: weightedCandidates,
        leadScore: 90,
        lastAssignedIndex: -1,
      });
      expect(hot.assignedRep.id).toBe('rep-senior-1');
      expect(hot.nextIndex).toBe(1); // posição na lista completa, não no subconjunto

      const normal = assignLeadWeightedByScore({
        candidates: weightedCandidates,
        leadScore: 50,
        lastAssignedIndex: hot.nextIndex,
      });
      expect(normal.assignedRep.id).toBe('rep-junior-2');

      const hotAgain = assignLeadWeightedByScore({
        candidates: weightedCandidates,
        leadScore: 90,
        lastAssignedIndex: normal.nextIndex,
      });
      expect(hotAgain.assignedRep.id).toBe('rep-senior-2');
    });

    it('faz fallback para distribuição normal se não houver top performer disponível', () => {
      const juniorsOnly: readonly WeightedSalesRepCandidate[] = [
        { id: 'rep-j1', name: 'J1', active: true, onVacation: false, performanceWeight: 1 },
        { id: 'rep-j2', name: 'J2', active: true, onVacation: false, performanceWeight: 1 },
      ];

      const res = assignLeadWeightedByScore({
        candidates: juniorsOnly,
        leadScore: 95,
        lastAssignedIndex: -1,
      });
      expect(res.assignedRep.id).toBe('rep-j1');
    });
  });
  describe('robustez de estado/entrada (2ª frente FIX-PLAYBOOKS-ROTEAMENTO-2)', () => {
    it('lastAssignedIndex corrompido lança erro em vez de assignedRep undefined', () => {
      for (const bad of [-2, Number.NaN, 0.5, Number.POSITIVE_INFINITY]) {
        expect(() =>
          assignLeadRoundRobinAvailableOnly({ candidates, lastAssignedIndex: bad }),
        ).toThrow('lastAssignedIndex inválido');
        expect(() =>
          assignLeadWeightedByScore({ candidates, leadScore: 90, lastAssignedIndex: bad }),
        ).toThrow('lastAssignedIndex inválido');
      }
    });

    it('candidato duplicado por id não ocupa duas posições do rodízio', () => {
      const duplicated: readonly SalesRepCandidate[] = [
        { id: 'rep-1', name: 'Ana', active: true, onVacation: false },
        { id: 'rep-1', name: 'Ana (join duplicado)', active: true, onVacation: false },
        { id: 'rep-4', name: 'Daniel', active: true, onVacation: false },
      ];
      const first = assignLeadRoundRobinAvailableOnly({
        candidates: duplicated,
        lastAssignedIndex: -1,
      });
      const second = assignLeadRoundRobinAvailableOnly({
        candidates: duplicated,
        lastAssignedIndex: first.nextIndex,
      });
      expect(first.assignedRep.id).toBe('rep-1');
      expect(second.assignedRep.id).toBe('rep-4');
    });

    it('duplicata inelegível primeiro não bloqueia ocorrência elegível do mesmo id', () => {
      // Linha velha do join (inativa/de férias) antes da linha atual: o
      // vendedor está disponível e tem de entrar no rodízio uma vez só,
      // na posição da primeira aparição do id.
      const duplicated: readonly SalesRepCandidate[] = [
        { id: 'rep-1', name: 'Ana (linha velha)', active: false, onVacation: true },
        { id: 'rep-4', name: 'Daniel', active: true, onVacation: false },
        { id: 'rep-1', name: 'Ana', active: true, onVacation: false },
      ];
      const first = assignLeadRoundRobinAvailableOnly({
        candidates: duplicated,
        lastAssignedIndex: -1,
      });
      const second = assignLeadRoundRobinAvailableOnly({
        candidates: duplicated,
        lastAssignedIndex: first.nextIndex,
      });
      expect(first.assignedRep.id).toBe('rep-1');
      expect(first.assignedRep.name).toBe('Ana');
      expect(second.assignedRep.id).toBe('rep-4');
    });

    it('id com espaços de borda deduplica e é devolvido sem espaços', () => {
      const duplicated: readonly SalesRepCandidate[] = [
        { id: ' rep-1 ', name: 'Ana', active: true, onVacation: false },
        { id: 'rep-1', name: 'Ana (join duplicado)', active: true, onVacation: false },
        { id: 'rep-4', name: 'Daniel', active: true, onVacation: false },
      ];
      const first = assignLeadRoundRobinAvailableOnly({
        candidates: duplicated,
        lastAssignedIndex: -1,
      });
      const second = assignLeadRoundRobinAvailableOnly({
        candidates: duplicated,
        lastAssignedIndex: first.nextIndex,
      });
      expect(first.assignedRep.id).toBe('rep-1');
      expect(second.assignedRep.id).toBe('rep-4');
    });

    it('candidato sem id é erro observável', () => {
      expect(() =>
        assignLeadRoundRobinAvailableOnly({
          candidates: [{ id: '  ', name: 'Sem id', active: true, onVacation: false }],
          lastAssignedIndex: -1,
        }),
      ).toThrow('sem id válido');
    });

    it('leadScore não finito lança erro; peso inválido não vira top performer', () => {
      expect(() =>
        assignLeadWeightedByScore({
          candidates,
          leadScore: Number.NaN,
          lastAssignedIndex: -1,
        }),
      ).toThrow('leadScore inválido');

      const invalidWeights: readonly WeightedSalesRepCandidate[] = [
        {
          id: 'rep-nan',
          name: 'NaN',
          active: true,
          onVacation: false,
          performanceWeight: Number.NaN,
        },
        {
          id: 'rep-inf',
          name: 'Inf',
          active: true,
          onVacation: false,
          performanceWeight: Number.POSITIVE_INFINITY,
        },
        { id: 'rep-ok', name: 'Ok', active: true, onVacation: false, performanceWeight: 2 },
      ];
      const res = assignLeadWeightedByScore({
        candidates: invalidWeights,
        leadScore: 95,
        lastAssignedIndex: -1,
      });
      expect(res.assignedRep.id).toBe('rep-ok');
    });
  });
});
