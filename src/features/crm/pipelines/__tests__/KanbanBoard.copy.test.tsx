// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  applyOptimisticStageMove,
  dedupeKanbanCards,
  dedupeKanbanStages,
  KanbanBoard,
  type KanbanCardItem,
  type KanbanStageColumn,
} from '../KanbanBoard.js';

describe('[42 · Lívia] KanbanBoard — identidade/rótulo na variante de cópia (FIX-PIPELINES-49)', () => {
  it('card com stageId fullwidth/invisível cai na coluna limpa, não em "Sem estágio"', () => {
    const stages: KanbanStageColumn[] = [
      { id: 'qualificacao', name: 'Ｑｕａｌｉｆｉｃａçãｏ​' },
      { id: 'proposta', name: 'Proposta' },
    ];
    const cards: KanbanCardItem[] = [
      {
        id: 'ｃ-１​',
        title: 'Ｃｌíｎｉｃａ​ São Lucas',
        stageId: 'ｑｕａｌｉｆｉｃａｃａｏ​',
        valueCents: 120_000,
      },
    ];
    render(
      <KanbanBoard
        initialCards={cards}
        stages={stages}
        onPersistStageMove={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const column = screen.getByTestId('kanban-stage-qualificacao');
    expect(column.textContent).toContain('Qualificação');
    expect(column.textContent).toContain('Clínica São Lucas');
    expect(screen.queryByText('Sem estágio')).toBeNull();
    expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe(
      'qualificacao',
    );
  });

  it('mesmo card/estágio nas duas grafias renderiza uma vez e persiste ids limpos', async () => {
    const onPersist = vi.fn().mockResolvedValue(undefined);
    const stages: KanbanStageColumn[] = [
      { id: 'qualificacao', name: 'Qualificação' },
      { id: 'ｑｕａｌｉｆｉｃａｃａｏ​', name: 'Qualificação (cópia)' },
      { id: 'proposta', name: 'Proposta' },
    ];
    const cards: KanbanCardItem[] = [
      { id: 'c-1', title: 'Clínica São Lucas', stageId: 'qualificacao', valueCents: 120_000 },
      {
        id: 'ｃ-１​',
        title: 'Clínica São Lucas',
        stageId: 'ｑｕａｌｉｆｉｃａｃａｏ​',
        valueCents: 120_000,
      },
    ];
    render(<KanbanBoard initialCards={cards} stages={stages} onPersistStageMove={onPersist} />);

    expect(screen.getAllByTestId('kanban-card-c-1')).toHaveLength(1);
    expect(screen.queryByText('Qualificação (cópia)')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Mover para Proposta' }));
    await waitFor(() => {
      expect(onPersist).toHaveBeenCalledWith('c-1', 'qualificacao', 'proposta');
    });
  });

  it('título/nome só-invisível ganham rótulo visível e card órfão real segue em "Sem estágio"', () => {
    const stages: KanbanStageColumn[] = [{ id: 'qualificacao', name: '​﻿' }];
    const cards: KanbanCardItem[] = [
      { id: 'c-1', title: '​﻿', stageId: 'qualificacao', valueCents: 1 },
      { id: 'c-2', title: 'Hospital Norte', stageId: 'etapa-removida', valueCents: 2 },
    ];
    render(
      <KanbanBoard
        initialCards={cards}
        stages={stages}
        onPersistStageMove={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByTestId('kanban-stage-qualificacao').textContent).toContain('Sem nome');
    expect(screen.getByTestId('kanban-card-c-1').textContent).toContain('Sem título');
    expect(screen.getByText('Sem estágio')).toBeTruthy();
    expect(screen.getByTestId('kanban-card-c-2')).toBeTruthy();
  });

  it('helpers puros casam a grafia variante sem duplicar', () => {
    const cards = dedupeKanbanCards([
      { id: 'ｃ-１​', title: 'Ａ​', stageId: 'ｐｒｏｐｏｓｔａ​', valueCents: 1 },
      { id: 'c-1', title: 'A', stageId: 'proposta', valueCents: 1 },
    ]);
    expect(cards).toEqual([{ id: 'c-1', title: 'A', stageId: 'proposta', valueCents: 1 }]);

    const stages = dedupeKanbanStages([
      { id: 'ｐｒｏｐｏｓｔａ​', name: 'Ｐｒｏｐｏｓｔａ​' },
      { id: 'proposta', name: 'Proposta' },
    ]);
    expect(stages).toEqual([{ id: 'proposta', name: 'Proposta' }]);

    const moved = applyOptimisticStageMove(cards, 'ｃ-１​', 'ｇａｎｈｏ​');
    expect(moved.previousStageId).toBe('proposta');
    expect(moved.nextCards[0]?.stageId).toBe('ganho');
  });
});
