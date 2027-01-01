import { describe, expect, it, vi } from 'vitest';

import { ObjectionMatrixUseCases } from '../objection-matrix/application/ObjectionMatrixUseCases.js';
import { QualificationMatrixUseCases } from '../qualification-matrix/application/QualificationMatrixUseCases.js';

function fakeRepository() {
  return {
    findAllWithFilters: vi.fn(async () => ({ data: [], meta: { total: 0 } })),
    create: vi.fn(async (organizationId: string, data: Record<string, unknown>) => ({
      id: 'item-1',
      organizationId,
      ...data,
    })),
    update: vi.fn(async (organizationId: string, id: string, data: Record<string, unknown>) => ({
      id,
      organizationId,
      ...data,
    })),
    delete: vi.fn(async () => undefined),
  };
}

describe('escrita das matrizes de playbook — cópia invisível/fullwidth (FIX-PLAYBOOKS-32)', () => {
  it('criação de qualificação casa brand/framework/categoria e grava segmento/persona limpos', async () => {
    const repository = fakeRepository();
    const useCases = new QualificationMatrixUseCases(repository as never);

    await useCases.createItem('ｏｒｇ-１\u200b', {
      brand: 'ｇｅｒａｌ\ufeff',
      segment: 'Ｓａúｄｅ\u200b',
      persona: 'Ｄｉｒｅｔｏｒ\u00a0Comercial',
      framework: 'ＳＰＩＮ',
      questionCategory: 'Ｓｉｔｕａçãｏ',
      questionText: 'Como vocês medem isso hoje?',
      idealAnswer: 'Com planilha manual.',
    } as never);

    expect(repository.create).toHaveBeenCalledWith('org-1', {
      brand: 'geral',
      segment: 'Saúde',
      persona: 'Diretor Comercial',
      framework: 'SPIN',
      questionCategory: 'Situação',
      questionText: 'Como vocês medem isso hoje?',
      idealAnswer: 'Com planilha manual.',
    });
  });

  it('criação/atualização de objeção limpa brand/segmento/persona e id; só-invisível segue rejeitado', async () => {
    const repository = fakeRepository();
    const useCases = new ObjectionMatrixUseCases(repository as never);

    await useCases.createItem('org-1', {
      brand: 'ｇｅｒａｌ',
      segment: 'Ｔｒａｎｓｐｏｒｔｅ\u200b',
      persona: 'Ｇｅｒｅｎｔｅ\u00a0de Operações',
      objectionTitle: 'Preço alto',
      objectionText: 'Está caro.',
      responseScript: 'Entendo; vamos olhar o retorno.',
      keyDifferentiator: 'Implantação assistida.',
    } as never);
    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        brand: 'geral',
        segment: 'Transporte',
        persona: 'Gerente de Operações',
      }),
    );

    await useCases.updateItem('ｏｒｇ-１', 'ｉｔｅｍ\u200b-１', {
      segment: 'Ｌｏｇíｓｔｉｃａ\ufeff',
    } as never);
    expect(repository.update).toHaveBeenCalledWith('org-1', 'item-1', { segment: 'Logística' });

    await expect(
      useCases.createItem('org-1', {
        brand: 'geral',
        segment: '\u200b\ufeff',
        persona: 'Gerente',
        objectionTitle: 'Preço alto',
        objectionText: 'Está caro.',
        responseScript: 'Entendo.',
        keyDifferentiator: 'Suporte.',
      } as never),
    ).rejects.toThrow();
    expect(repository.create).toHaveBeenCalledTimes(1);
  });
});
