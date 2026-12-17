// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  type DealRecord,
  type DealRepositoryPort,
  DealsService,
  type DealUpdatePatch,
  InvalidDealPatchError,
  MAX_DEAL_BATCH_SIZE,
} from '../../deals/deals.service.js';
import {
  KanbanBoard,
  type KanbanCardItem,
  type KanbanStageColumn,
  UNASSIGNED_STAGE_ID,
} from '../KanbanBoard.js';

const STAGES: KanbanStageColumn[] = [
  { id: 'qualificacao', name: 'Qualificação' },
  { id: 'proposta', name: 'Proposta' },
];

const CARDS: KanbanCardItem[] = [
  { id: 'c-1', title: 'Clínica São Lucas', stageId: 'qualificacao', valueCents: 120_000 },
  { id: 'c-2', title: 'Hospital Norte', stageId: 'proposta', valueCents: 80_000 },
];

function renderBoard(overrides?: {
  initialCards?: KanbanCardItem[];
  onPersistStageMove?: (cardId: string, from: string, to: string) => Promise<void>;
}) {
  return render(
    <KanbanBoard
      initialCards={overrides?.initialCards ?? CARDS}
      stages={STAGES}
      onPersistStageMove={overrides?.onPersistStageMove ?? vi.fn().mockResolvedValue(undefined)}
    />,
  );
}

describe('[42 · Lívia] KanbanBoard — sincronização, rollback e consistência de estágios', () => {
  it('persiste a movimentação com from/to corretos e move o card de coluna', async () => {
    const onPersist = vi.fn().mockResolvedValue(undefined);
    renderBoard({ onPersistStageMove: onPersist });

    fireEvent.click(screen.getByRole('button', { name: 'Mover para Proposta' }));

    await waitFor(() => {
      expect(onPersist).toHaveBeenCalledWith('c-1', 'qualificacao', 'proposta');
    });
    await waitFor(() => {
      expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe('proposta');
    });
  });

  it('re-sincroniza os cards quando initialCards muda (refetch do servidor)', () => {
    const { rerender } = render(
      <KanbanBoard
        initialCards={CARDS}
        stages={STAGES}
        onPersistStageMove={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const updated = CARDS.map((c) =>
      c.id === 'c-1' ? { ...c, stageId: 'proposta', title: 'Clínica Renomeada' } : c,
    );
    rerender(
      <KanbanBoard
        initialCards={updated}
        stages={STAGES}
        onPersistStageMove={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe('proposta');
    expect(screen.getByText('Clínica Renomeada')).toBeTruthy();
  });

  it('mantém o movimento otimista durante o refetch enquanto a persistência está em voo', async () => {
    let resolvePersist: (() => void) | null = null;
    const onPersist = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePersist = resolve;
        }),
    );

    const { rerender } = render(
      <KanbanBoard initialCards={CARDS} stages={STAGES} onPersistStageMove={onPersist} />,
    );

    // Move c-1 para proposta (otimista) — persistência fica pendente
    fireEvent.click(screen.getByRole('button', { name: 'Mover para Proposta' }));
    await waitFor(() => {
      expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe('proposta');
    });

    // Refetch chega ANTES do servidor confirmar: snapshot antigo (c-1 ainda em qualificacao)
    rerender(<KanbanBoard initialCards={CARDS} stages={STAGES} onPersistStageMove={onPersist} />);

    // O movimento otimista não pode ser apagado pelo snapshot antigo
    expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe('proposta');

    resolvePersist?.();
    await waitFor(() => {
      expect(onPersist).toHaveBeenCalledTimes(1);
    });
  });

  it('serializa movimentos do mesmo card: 2ª persistência só após a 1ª assentar', async () => {
    // FIX-PIPELINES-DEALS-5: sem fila, os dois movimentos persistiam em voo e fora de
    // ordem; se ambos falhassem, o rollback devolvia o card a um estágio intermediário
    // nunca persistido. Serializado, cada movimento lê o estado assentado do anterior.
    const deferred: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];
    const onPersist = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          deferred.push({ resolve, reject });
        }),
    );

    const threeStages: KanbanStageColumn[] = [...STAGES, { id: 'negociacao', name: 'Negociação' }];
    render(
      <KanbanBoard initialCards={CARDS} stages={threeStages} onPersistStageMove={onPersist} />,
    );

    const clickMove = (label: string) => {
      const card = screen.getByTestId('kanban-card-c-1');
      const btn = Array.from(card.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;
      fireEvent.click(btn);
    };

    clickMove('Proposta');
    await waitFor(() => {
      expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe('proposta');
    });
    clickMove('Negociação');

    // 2º movimento está na fila: nenhuma 2ª persistência ainda, card segue em proposta.
    expect(onPersist).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe('proposta');

    deferred[0].resolve();
    await waitFor(() => {
      expect(onPersist).toHaveBeenCalledTimes(2);
    });
    expect(onPersist).toHaveBeenLastCalledWith('c-1', 'proposta', 'negociacao');
    await waitFor(() => {
      expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe(
        'negociacao',
      );
    });
    deferred[1].resolve();
  });

  it('ambos os movimentos falhando: card volta ao estágio original persistido', async () => {
    const deferred: Array<{ resolve: () => void; reject: (e: Error) => void }> = [];
    const onPersist = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          deferred.push({ resolve, reject });
        }),
    );
    const threeStages: KanbanStageColumn[] = [...STAGES, { id: 'negociacao', name: 'Negociação' }];
    render(
      <KanbanBoard initialCards={CARDS} stages={threeStages} onPersistStageMove={onPersist} />,
    );
    const clickMove = (label: string) => {
      const card = screen.getByTestId('kanban-card-c-1');
      const btn = Array.from(card.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(label),
      ) as HTMLButtonElement;
      fireEvent.click(btn);
    };

    clickMove('Proposta');
    await waitFor(() => {
      expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe('proposta');
    });
    clickMove('Negociação');

    deferred[0].reject(new Error('falha move 1'));
    // Move 2 sai da fila a partir do estágio real (qualificacao, após rollback do 1).
    await waitFor(() => {
      expect(onPersist).toHaveBeenCalledTimes(2);
    });
    expect(onPersist).toHaveBeenLastCalledWith('c-1', 'qualificacao', 'negociacao');
    deferred[1].reject(new Error('falha move 2'));
    await waitFor(() => {
      expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe(
        'qualificacao',
      );
    });
    expect(screen.getByTestId('kanban-rollback-alert')).toBeTruthy();
  });

  it('snapshot com card/estágio duplicado renderiza uma única vez', () => {
    render(
      <KanbanBoard
        initialCards={[...CARDS, { ...CARDS[0], stageId: 'proposta' }]}
        stages={[...STAGES, STAGES[0]]}
        onPersistStageMove={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(screen.getAllByTestId('kanban-card-c-1')).toHaveLength(1);
    expect(screen.getAllByTestId('kanban-stage-qualificacao')).toHaveLength(1);
    expect(screen.getByTestId('kanban-card-c-1').getAttribute('data-stage-id')).toBe(
      'qualificacao',
    );
  });

  it('exibe card com stageId inexistente na coluna "Sem estágio" em vez de escondê-lo', () => {
    const orphan: KanbanCardItem[] = [
      { id: 'c-9', title: 'Deal Órfão', stageId: 'stage-que-nao-existe', valueCents: 10_000 },
    ];
    renderBoard({ initialCards: orphan });

    const section = screen.getByTestId(`kanban-stage-${UNASSIGNED_STAGE_ID}`);
    expect(section).toBeTruthy();
    expect(screen.getByText('Deal Órfão')).toBeTruthy();
    // Card órfão pode ser movido para qualquer estágio real
    expect(screen.getByRole('button', { name: 'Mover para Qualificação' })).toBeTruthy();
  });
});

describe('[42 · Lívia] DealsService — validação de patch e lote', () => {
  function makeRepo(): DealRepositoryPort {
    const store = new Map<string, DealRecord>();
    return {
      async findById(tenantId, dealId) {
        const item = store.get(dealId);
        return item && item.tenantId === tenantId ? item : null;
      },
      async updateIfVersionMatches({ tenantId, dealId, expectedVersion, patch }) {
        const current = store.get(dealId);
        if (!current || current.tenantId !== tenantId || current.version !== expectedVersion) {
          return null;
        }
        const updated: DealRecord = {
          ...current,
          ...patch,
          version: current.version + 1,
          updatedAt: new Date(),
        };
        store.set(dealId, updated);
        return updated;
      },
      async runInTransaction(fn) {
        const snapshot = new Map(store);
        try {
          return await fn(this);
        } catch (err) {
          store.clear();
          for (const [k, v] of snapshot) store.set(k, v);
          throw err;
        }
      },
    };
  }

  it('rejeita patch vazio sem tocar no repositório', async () => {
    const repo = makeRepo();
    const spy = vi.spyOn(repo, 'updateIfVersionMatches');
    const service = new DealsService(repo);

    await expect(
      service.updateDealWithOptimisticLock({
        tenantId: 't-1',
        dealId: 'd-1',
        expectedVersion: 1,
        patch: {},
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejeita patch nulo/não-objeto e campos com tipo errado sem TypeError', async () => {
    const repo = makeRepo();
    const spy = vi.spyOn(repo, 'updateIfVersionMatches');
    const service = new DealsService(repo);
    const base = { tenantId: 't-1', dealId: 'd-1', expectedVersion: 1 };

    await expect(
      service.updateDealWithOptimisticLock({
        ...base,
        patch: null as unknown as DealUpdatePatch,
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    await expect(
      service.updateDealWithOptimisticLock({
        ...base,
        patch: { title: 42 as unknown as string },
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    await expect(
      service.updateDealWithOptimisticLock({
        ...base,
        patch: { stageId: {} as unknown as string },
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejeita valueCents negativo/não inteiro e stageId vazio', async () => {
    const service = new DealsService(makeRepo());
    const base = { tenantId: 't-1', dealId: 'd-1', expectedVersion: 1 };

    await expect(
      service.updateDealWithOptimisticLock({ ...base, patch: { valueCents: -5 } }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    await expect(
      service.updateDealWithOptimisticLock({ ...base, patch: { valueCents: 10.5 } }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    await expect(
      service.updateDealWithOptimisticLock({ ...base, patch: { stageId: '   ' } }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
  });

  it('rejeita lote com dealId duplicado e targetStageId vazio antes da transação', async () => {
    const repo = makeRepo();
    const txSpy = vi.spyOn(repo, 'runInTransaction');
    const service = new DealsService(repo);

    await expect(
      service.batchUpdateDealStagesAtomically({
        tenantId: 't-1',
        targetStageId: 'won',
        deals: [
          { dealId: 'd-1', expectedVersion: 1 },
          { dealId: 'd-1', expectedVersion: 2 },
        ],
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);

    await expect(
      service.batchUpdateDealStagesAtomically({
        tenantId: 't-1',
        targetStageId: '  ',
        deals: [{ dealId: 'd-1', expectedVersion: 1 }],
      }),
    ).rejects.toThrow(/targetStageId/);

    await expect(
      service.batchUpdateDealStagesAtomically({
        tenantId: 't-1',
        targetStageId: 'won',
        deals: [],
      }),
    ).rejects.toThrow(/vazia/);

    expect(txSpy).not.toHaveBeenCalled();
  });

  it('rejeita chave desconhecida no patch (mass assignment) sem tocar no repositório', async () => {
    const repo = makeRepo();
    const spy = vi.spyOn(repo, 'updateIfVersionMatches');
    const service = new DealsService(repo);
    const base = { tenantId: 't-1', dealId: 'd-1', expectedVersion: 1 };

    await expect(
      service.updateDealWithOptimisticLock({
        ...base,
        patch: { tenantId: 'outro-tenant' } as unknown as DealUpdatePatch,
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    await expect(
      service.updateDealWithOptimisticLock({
        ...base,
        patch: { title: 'Novo', version: 99 } as unknown as DealUpdatePatch,
      }),
    ).rejects.toThrow(/version/);
    expect(spy).not.toHaveBeenCalled();
  });

  it('normaliza trim de ids/title/stageId antes de repassar ao repositório', async () => {
    const repo = makeRepo();
    const spy = vi.spyOn(repo, 'updateIfVersionMatches').mockResolvedValue({
      id: 'd-1',
      tenantId: 't-1',
      title: 'Clínica',
      stageId: 'won',
      valueCents: 100,
      version: 2,
      updatedAt: new Date(),
    });
    const service = new DealsService(repo);

    await service.updateDealWithOptimisticLock({
      tenantId: ' t-1 ',
      dealId: ' d-1 ',
      expectedVersion: 1,
      patch: { title: '  Clínica  ', stageId: ' won ' },
    });

    expect(spy).toHaveBeenCalledWith({
      tenantId: 't-1',
      dealId: 'd-1',
      expectedVersion: 1,
      patch: { title: 'Clínica', stageId: 'won' },
    });
  });

  it('rejeita valueCents fora do inteiro seguro e lote acima do teto/duplicado com trim', async () => {
    const repo = makeRepo();
    const txSpy = vi.spyOn(repo, 'runInTransaction');
    const service = new DealsService(repo);
    const base = { tenantId: 't-1', dealId: 'd-1', expectedVersion: 1 };

    await expect(
      service.updateDealWithOptimisticLock({
        ...base,
        patch: { valueCents: Number.MAX_SAFE_INTEGER + 1 },
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);

    await expect(
      service.batchUpdateDealStagesAtomically({
        tenantId: 't-1',
        targetStageId: 'won',
        deals: [
          { dealId: 'd-1', expectedVersion: 1 },
          { dealId: ' d-1 ', expectedVersion: 1 },
        ],
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);

    await expect(
      service.batchUpdateDealStagesAtomically({
        tenantId: 't-1',
        targetStageId: 'won',
        deals: Array.from({ length: MAX_DEAL_BATCH_SIZE + 1 }, (_, i) => ({
          dealId: `d-${i}`,
          expectedVersion: 1,
        })),
      }),
    ).rejects.toBeInstanceOf(InvalidDealPatchError);
    expect(txSpy).not.toHaveBeenCalled();
  });
});
