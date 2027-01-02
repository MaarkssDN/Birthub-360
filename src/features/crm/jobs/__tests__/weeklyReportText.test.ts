import { describe, expect, it } from 'vitest';
import {
  buildWeeklyReportText,
  weeklyDeltaPercent,
  type WeeklyReportInput,
} from '../weeklyReportText.js';

function input(overrides: Partial<WeeklyReportInput> = {}): WeeklyReportInput {
  return {
    weekly: {
      periodStart: '2026-12-26T23:00:00.000Z',
      periodEnd: '2027-01-02T23:00:00.000Z',
      current: { newLeads: 12, wonCount: 3, wonRevenue: 45000, lostCount: 2 },
      previous: { newLeads: 10, wonCount: 2, wonRevenue: 30000, lostCount: 4 },
    },
    funnel: [
      { label: 'Lead recebido', count: 40, conversionFromPrevious: null },
      { label: 'Proposta enviada', count: 10, conversionFromPrevious: 25 },
    ],
    pendingActivities: 8,
    overdueActivities: 3,
    pipelineValue: 120000,
    topLostReasons: [
      { label: 'Preço', count: 5 },
      { label: 'Sem retorno', count: 3 },
      { label: 'Concorrência', count: 2 },
      { label: 'Outro', count: 1 },
    ],
    performanceReport: [{ agent: 'Ana', isAi: false, leadsQualified: 7 }],
    isEmpty: false,
    ...overrides,
  };
}

describe('weeklyDeltaPercent (N99)', () => {
  it('calcula variação com base na semana anterior', () => {
    expect(weeklyDeltaPercent(45000, 30000)).toBeCloseTo(50);
    expect(weeklyDeltaPercent(2, 4)).toBeCloseTo(-50);
  });

  it('sem base (anterior 0 ou ausente) é null, nunca Infinity', () => {
    expect(weeklyDeltaPercent(5, 0)).toBeNull();
    expect(weeklyDeltaPercent(5, null)).toBeNull();
    expect(weeklyDeltaPercent(null, 5)).toBeNull();
  });
});

describe('buildWeeklyReportText (N99)', () => {
  it('traz receita, funil e alertas da semana com variação vs. semana anterior', () => {
    const text = buildWeeklyReportText(input());
    expect(text).toContain('Relatório Semanal de Vendas');
    expect(text).toContain('Receita e resultado da semana');
    expect(text).toContain('R$');
    expect(text).toContain('+50,0% vs. semana anterior');
    expect(text).toContain('Negócios ganhos: 3');
    expect(text).toContain('Novos leads: 12');
    expect(text).toContain('Funil atual');
    expect(text).toContain('Proposta enviada: 10 — conversão da etapa anterior: 25,0%');
    expect(text).toContain('Alertas');
    expect(text).toContain('Atividades vencidas aguardando ação: 3');
    expect(text).toContain('Preço: 5');
    expect(text).not.toContain('Outro: 1'); // só top 3 motivos
    expect(text).toContain('Ana (Humano): 7 qualificados');
  });

  it('receita sem valor registrado é "não disponível", nunca R$ 0 fabricado', () => {
    const text = buildWeeklyReportText(
      input({
        weekly: {
          periodStart: '2026-12-26T23:00:00.000Z',
          periodEnd: '2027-01-02T23:00:00.000Z',
          current: { newLeads: 1, wonCount: 1, wonRevenue: null, lostCount: 0 },
          previous: { newLeads: 0, wonCount: 0, wonRevenue: null, lostCount: 0 },
        },
        pipelineValue: null,
      }),
    );
    expect(text).toContain('Receita ganha: não disponível (sem valor registrado)');
    expect(text).toContain('Pipeline aberto hoje: não disponível');
    expect(text).toContain('sem base de comparação na semana anterior');
    expect(text).not.toContain('Infinity');
    expect(text).not.toContain('NaN');
  });

  it('organização sem dados recebe estado vazio honesto, sem zeros disfarçados', () => {
    const text = buildWeeklyReportText(input({ isEmpty: true }));
    expect(text).toContain('Ainda não há dados comerciais registrados');
    expect(text).not.toContain('Receita ganha:');
    expect(text).not.toContain('Funil atual');
  });

  it('funil e performance vazios são declarados, não omitidos em silêncio', () => {
    const text = buildWeeklyReportText(
      input({ funnel: [], performanceReport: [], topLostReasons: [] }),
    );
    expect(text).toContain('Funil sem etapas registradas.');
    expect(text).toContain('Nenhum motivo de perda registrado até aqui.');
    expect(text).toContain('Sem agentes com leads atribuídos.');
  });
});
