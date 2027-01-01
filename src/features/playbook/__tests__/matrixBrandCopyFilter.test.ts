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

describe('listagem das matrizes de playbook — filtro brand de cópia (FIX-PLAYBOOKS-29)', () => {
  it('brand fullwidth/invisível casa a forma limpa, repetido em variante deduplica e só-invisível é sem filtro', async () => {
    for (const [query, expected] of [
      [{ brand: 'ｇｅｒａｌ' }, 'geral'],
      [{ brand: 'geral\u200b' }, 'geral'],
      [{ brand: ['geral', 'ｇｅｒａｌ\ufeff'] }, 'geral'],
      [{ brand: '\u200b\ufeff' }, undefined],
    ] as const) {
      const qual = fakeUseCases();
      const qualResult = await listWith(new QualificationMatrixController(qual as never), {
        ...query,
      });
      expect(qualResult.next).not.toHaveBeenCalled();
      expect(qual.findItems).toHaveBeenCalledWith('org-1', expected, 1, 200);

      const obj = fakeUseCases();
      const objResult = await listWith(new ObjectionMatrixController(obj as never), { ...query });
      expect(objResult.next).not.toHaveBeenCalled();
      expect(obj.findItems).toHaveBeenCalledWith('org-1', expected, 1, 200);
    }
  });
});
