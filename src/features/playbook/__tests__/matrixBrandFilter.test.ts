import { describe, expect, it, vi } from 'vitest';

// O controller de objeções importa o gerador (IA/Prisma) no topo; a listagem
// não o usa — mock para o teste não carregar gateway/banco.
vi.mock('../objection-matrix/application/objectionGenerator.service.js', () => ({
  generateObjectionSuggestions: vi.fn(),
}));

import { ObjectionMatrixController } from '../objection-matrix/presentation/ObjectionMatrixController.js';
import { QualificationMatrixController } from '../qualification-matrix/presentation/QualificationMatrixController.js';

function fakeUseCases() {
  return {
    findItems: vi.fn(async () => ({ data: [], meta: { total: 0 } })),
  };
}

async function listWith(
  controller: { list: (req: never, res: never, next: never) => Promise<void> },
  query: Record<string, unknown>,
) {
  const req = { query, user: { organizationId: 'org-1' } };
  const res = { json: vi.fn() };
  const next = vi.fn();
  await controller.list(req, res, next);
  return { res, next };
}

describe('listagem das matrizes de playbook — filtro brand (FIX-PLAYBOOKS-16)', () => {
  it('brand com bordas apara, repetido igual deduplica e vazio é sem filtro', async () => {
    for (const [query, expected] of [
      [{ brand: ' geral ' }, 'geral'],
      [{ brand: ['geral', ' geral '] }, 'geral'],
      [{ brand: '   ' }, undefined],
      [{ brand: '' }, undefined],
      [{}, undefined],
    ] as const) {
      const qual = fakeUseCases();
      await listWith(new QualificationMatrixController(qual as never), { ...query });
      expect(qual.findItems).toHaveBeenCalledWith('org-1', expected, 1, 200);

      const obj = fakeUseCases();
      await listWith(new ObjectionMatrixController(obj as never), { ...query });
      expect(obj.findItems).toHaveBeenCalledWith('org-1', expected, 1, 200);
    }
  });

  it('brand repetido com valores diferentes é 400 sem consultar', async () => {
    const qual = fakeUseCases();
    const { next } = await listWith(new QualificationMatrixController(qual as never), {
      brand: ['geral', 'outra'],
    });
    expect(qual.findItems).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));

    const obj = fakeUseCases();
    const objResult = await listWith(new ObjectionMatrixController(obj as never), {
      brand: { x: 'geral' },
    });
    expect(obj.findItems).not.toHaveBeenCalled();
    expect(objResult.next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
