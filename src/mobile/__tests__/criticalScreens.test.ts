import { describe, expect, it } from 'vitest';
import {
  buildMobileInboxView,
  buildMobilePipelineView,
  buildMobileTasksView,
  resolveMobileScreenState,
} from '../parity/criticalScreens.js';

/**
 * N81 — Paridade das telas críticas (86 Alana). Dados 100% sintéticos.
 * "Agora" fixo: 2027-01-02T12:00 local.
 */
const NOW = new Date(2027, 0, 2, 12, 0, 0).getTime();
const DAY = 24 * 60 * 60 * 1000;

describe('[86 · Alana] N81 estado de tela mobile (§25)', () => {
  it('erro vence loading; loading sem itens; vazio; stale; ready', () => {
    expect(
      resolveMobileScreenState({ isLoading: true, errorMessage: 'Falhou', itemCount: 0, now: NOW }),
    ).toBe('error');
    expect(resolveMobileScreenState({ isLoading: true, itemCount: 0, now: NOW })).toBe('loading');
    expect(resolveMobileScreenState({ isLoading: false, itemCount: 0, now: NOW })).toBe('empty');
    expect(
      resolveMobileScreenState({ isLoading: false, itemCount: 3, lastSyncedAt: null, now: NOW }),
    ).toBe('stale');
    expect(
      resolveMobileScreenState({
        isLoading: false,
        itemCount: 3,
        lastSyncedAt: NOW - 60_000,
        now: NOW,
      }),
    ).toBe('ready');
  });
});

describe('[86 · Alana] N81 pipeline mobile', () => {
  it('agrupa por etapa na ordem recebida, soma só valores informados e sinaliza parado', () => {
    const view = buildMobilePipelineView(
      [
        {
          id: 'd1',
          title: 'Proposta A',
          stageId: 'prop',
          stageLabel: 'Proposta',
          valueBrl: 10000,
          lastInteractionAt: NOW - DAY,
        },
        {
          id: 'd2',
          title: 'Proposta B',
          stageId: 'prop',
          stageLabel: 'Proposta',
          valueBrl: null,
          lastInteractionAt: NOW - 10 * DAY,
        },
        { id: 'd3', title: 'Novo C', stageId: 'novo', stageLabel: 'Novo', valueBrl: 5000 },
      ],
      { now: NOW },
    );
    expect(view.stages.map((s) => s.stageId)).toEqual(['prop', 'novo']);
    expect(view.stages[0].totalValueBrl).toBe(10000);
    expect(view.stages[0].dealsWithoutValue).toBe(1);
    expect(view.stages[0].deals[1].valueLabel).toBe('Sem valor');
    expect(view.stages[0].deals[1].isStale).toBe(true);
    expect(view.stages[0].deals[1].staleDays).toBe(10);
    expect(view.staleDeals).toBe(1);
    expect(view.totalDeals).toBe(3);
  });

  it('etapa só com valores ausentes/inválidos não inventa total zero', () => {
    const view = buildMobilePipelineView(
      [
        { id: 'd1', title: 'A', stageId: 'novo', stageLabel: 'Novo', valueBrl: Number.NaN },
        { id: 'd2', title: 'B', stageId: 'novo', stageLabel: 'Novo', valueBrl: -5 },
      ],
      { now: NOW },
    );
    expect(view.stages[0].totalValueBrl).toBeNull();
    expect(view.stages[0].totalValueLabel).toBe('Sem valor informado');
    expect(view.stages[0].dealsWithoutValue).toBe(2);
  });
});

describe('[86 · Alana] N81 tarefas mobile', () => {
  it('fila vencidas → hoje → próximas → sem prazo; concluída fora; data inválida é sem prazo', () => {
    const view = buildMobileTasksView(
      [
        { id: 't-sem', title: 'Sem prazo', dueAt: 'não-é-data' },
        { id: 't-prox', title: 'Próxima', dueAt: NOW + 2 * DAY },
        { id: 't-hoje', title: 'Hoje', dueAt: NOW + 60 * 60 * 1000 },
        { id: 't-venc', title: 'Vencida', dueAt: NOW - 2 * DAY },
        { id: 't-feita', title: 'Feita', dueAt: NOW - 5 * DAY, done: true },
      ],
      { now: NOW },
    );
    expect(view.queue.map((t) => t.id)).toEqual(['t-venc', 't-hoje', 't-prox', 't-sem']);
    expect(view.overdueCount).toBe(1);
    expect(view.pendingCount).toBe(4);
    expect(view.queue[0].dueLabel).toMatch(/^Venceu/);
    expect(view.queue[3].dueLabel).toBe('Sem prazo');
  });
});

describe('[86 · Alana] N81 inbox mobile', () => {
  it('não lidas primeiro por maior espera, canal em pt-BR, espera inválida é null', () => {
    const view = buildMobileInboxView(
      [
        {
          id: 'c1',
          contactName: 'Ana',
          channel: 'whatsapp',
          unreadCount: 0,
          waitingSince: NOW - 5 * 60 * 1000,
        },
        {
          id: 'c2',
          contactName: 'Bruno',
          channel: 'email',
          unreadCount: 2,
          waitingSince: NOW - 3 * 60 * 60 * 1000,
        },
        {
          id: 'c3',
          contactName: 'Carla',
          channel: 'whatsapp',
          unreadCount: 1,
          waitingSince: NOW + DAY,
        },
      ],
      { now: NOW },
    );
    expect(view.threads.map((t) => t.id)).toEqual(['c2', 'c3', 'c1']);
    expect(view.threads[0].channelLabel).toBe('E-mail');
    expect(view.threads[0].waitingLabel).toBe('Aguardando há 3 h');
    expect(view.threads[1].waitingMinutes).toBeNull();
    expect(view.unreadThreads).toBe(2);
    expect(view.totalUnread).toBe(3);
  });
});
