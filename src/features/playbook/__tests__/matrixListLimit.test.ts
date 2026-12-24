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
  await controller.list(req, res, vi.fn());
  return res;
}

describe('listagem das matrizes de playbook — limit saneado (FIX-PLAYBOOKS-15)', () => {
  it('limit negativo, gigante, repetido ou ausente não vai cru ao repositório', async () => {
    for (const [query, expected] of [
      [{ limit: '-5' }, 200],
      [{ limit: '999999' }, 200],
      [{ limit: ['10', '20'] }, 200],
      [{ limit: 'abc' }, 200],
      [{}, 200],
      [{ limit: '25' }, 25],
    ] as const) {
      const qual = fakeUseCases();
      await listWith(new QualificationMatrixController(qual as never), { ...query });
      expect(qual.findItems).toHaveBeenCalledWith('org-1', undefined, 1, expected);

      const obj = fakeUseCases();
      await listWith(new ObjectionMatrixController(obj as never), { ...query });
      expect(obj.findItems).toHaveBeenCalledWith('org-1', undefined, 1, expected);
    }
  });
});
