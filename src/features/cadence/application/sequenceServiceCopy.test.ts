import { describe, expect, it, vi } from 'vitest';
import {
  type CadenceSequenceRepository,
  type CadenceSequenceRow,
  deactivateCadenceSequence,
} from './sequenceService.js';

/**
 * FIX-CADENCIAS-53 — artefato de cópia (fullwidth/zero-width) no id da sequência
 * (colado de planilha/chat na rota de deactivate) consultava fantasma: 404 falso
 * e a sequência seguia ativa/escolhível em novos runs. Variante casa a forma
 * limpa gravada; só-invisível vale ausente sem consultar nem desativar nada.
 */

function buildSequence(overrides: Partial<CadenceSequenceRow> = {}): CadenceSequenceRow {
  return {
    id: 'seq-1',
    organizationId: 'org-1',
    name: 'Sequência de teste',
    description: null,
    touches: [{ order: 1, channel: 'email', delayHoursFromPrevious: 0 }],
    active: true,
    createdBy: 'user-1',
    createdAt: new Date('2026-12-22T09:00:00Z'),
    updatedAt: new Date('2026-12-22T09:00:00Z'),
    deletedAt: null,
    ...overrides,
  };
}

function repoFor(row: CadenceSequenceRow | null) {
  return {
    findById: vi.fn(async (organizationId: string, id: string) =>
      row && row.organizationId === organizationId && row.id === id ? row : null,
    ),
    setActive: vi.fn(async (_organizationId: string, _id: string, active: boolean) =>
      buildSequence({ active }),
    ),
  };
}

describe('deactivateCadenceSequence — cópia em variante', () => {
  it('id/organização fullwidth + invisível casam a forma limpa e desativam', async () => {
    const repo = repoFor(buildSequence({ active: true }));

    const result = await deactivateCadenceSequence(
      repo as unknown as CadenceSequenceRepository,
      'ｏｒｇ－１',
      'ｓｅｑ​－１',
    );

    expect(repo.findById).toHaveBeenCalledWith('org-1', 'seq-1');
    expect(repo.setActive).toHaveBeenCalledWith('org-1', 'seq-1', false);
    expect(result?.active).toBe(false);
  });

  it('já encerrada em variante segue idempotente, sem setActive', async () => {
    const inactive = buildSequence({ active: false });
    const repo = repoFor(inactive);

    const result = await deactivateCadenceSequence(
      repo as unknown as CadenceSequenceRepository,
      'org-1',
      ' seq-1﻿ ',
    );

    expect(result).toEqual(inactive);
    expect(repo.setActive).not.toHaveBeenCalled();
  });

  it('id ou organização só-invisível vale ausente: null sem consultar nem desativar', async () => {
    const repo = repoFor(buildSequence({ active: true }));

    await expect(
      deactivateCadenceSequence(repo as unknown as CadenceSequenceRepository, 'org-1', '​﻿'),
    ).resolves.toBeNull();
    await expect(
      deactivateCadenceSequence(repo as unknown as CadenceSequenceRepository, '­', 'seq-1'),
    ).resolves.toBeNull();

    expect(repo.findById).not.toHaveBeenCalled();
    expect(repo.setActive).not.toHaveBeenCalled();
  });

  it('id inexistente em variante segue null (404 da rota), sem inventar sequência', async () => {
    const repo = repoFor(buildSequence({ active: true }));

    const result = await deactivateCadenceSequence(
      repo as unknown as CadenceSequenceRepository,
      'org-1',
      'ｓｅｑ－９',
    );

    expect(result).toBeNull();
    expect(repo.setActive).not.toHaveBeenCalled();
  });
});
