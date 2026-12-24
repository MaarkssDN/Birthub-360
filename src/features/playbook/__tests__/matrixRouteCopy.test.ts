import { describe, expect, it, vi } from 'vitest';

// O controller de objeções importa o gerador (IA/Prisma) no topo; a listagem
// não o usa — mock para o teste não carregar gateway/banco.
vi.mock('../objection-matrix/application/objectionGenerator.service.js', () => ({
  generateObjectionSuggestions: vi.fn(),
}));

import { validateRequest } from '../../../shared/middlewares/validateRequest.js';
import { cleanMatrixBodyCopyMiddleware } from '../brandFilter.js';
import { ObjectionMatrixController } from '../objection-matrix/presentation/ObjectionMatrixController.js';
import { objectionMatrixItemSchema, qualificationMatrixItemSchema } from '../playbook.schema.js';
import { QualificationMatrixController } from '../qualification-matrix/presentation/QualificationMatrixController.js';

async function runChain(
  middlewares: Array<(req: never, res: never, next: (error?: unknown) => void) => unknown>,
  req: Record<string, unknown>,
) {
  let error: unknown;
  for (const middleware of middlewares) {
    await middleware(req as never, {} as never, (nextError?: unknown) => {
      error = nextError;
    });
    if (error) break;
  }
  return error;
}

describe('fronteira HTTP das matrizes de playbook — cópia invisível/fullwidth (FIX-PLAYBOOKS-35)', () => {
  it('rota limpa campo máquina/rótulo antes de validar: brand/framework/categoria copiados não são rejeitados', async () => {
    const qualificationReq: Record<string, unknown> = {
      body: {
        brand: 'ｇｅｒａｌ\ufeff',
        segment: 'Ｓａúｄｅ\u200b',
        persona: 'Ｄｉｒｅｔｏｒ Comercial',
        framework: 'ＳＰＩＮ',
        questionCategory: 'Ｓｉｔｕａçãｏ',
        questionText: 'Como vocês medem isso hoje?\u200b',
        idealAnswer: 'Com planilha manual.',
      },
    };
    const qualificationError = await runChain(
      [
        cleanMatrixBodyCopyMiddleware(
          ['brand', 'segment', 'persona', 'framework', 'questionCategory'],
          ['questionText', 'idealAnswer'],
        ) as never,
        validateRequest(qualificationMatrixItemSchema) as never,
      ],
      qualificationReq,
    );
    expect(qualificationError).toBeUndefined();
    expect(qualificationReq.body).toEqual({
      brand: 'geral',
      segment: 'Saúde',
      persona: 'Diretor Comercial',
      framework: 'SPIN',
      questionCategory: 'Situação',
      questionText: 'Como vocês medem isso hoje?',
      idealAnswer: 'Com planilha manual.',
    });

    const objectionReq: Record<string, unknown> = {
      body: {
        brand: 'ｇｅｒａｌ',
        segment: 'Ｔｒａｎｓｐｏｒｔｅ\u200b',
        persona: 'Ｇｅｒｅｎｔｅ de Operações',
        objectionTitle: 'Ｐｒｅçｏ alto',
        objectionText: 'Está caro.',
        responseScript: 'Entendo; vamos olhar o retorno.',
        keyDifferentiator: 'Implantação assistida.',
      },
    };
    const objectionError = await runChain(
      [
        cleanMatrixBodyCopyMiddleware(
          ['brand', 'segment', 'persona'],
          ['objectionTitle', 'objectionText', 'responseScript', 'keyDifferentiator'],
        ) as never,
        validateRequest(objectionMatrixItemSchema) as never,
      ],
      objectionReq,
    );
    expect(objectionError).toBeUndefined();
    // Rótulo casa a forma limpa; texto livre preserva a grafia fullwidth.
    expect(objectionReq.body).toMatchObject({
      brand: 'geral',
      segment: 'Transporte',
      persona: 'Gerente de Operações',
      objectionTitle: 'Ｐｒｅçｏ alto',
    });
  });

  it('só-invisível em campo obrigatório é rejeitado na validação, não passa como presente', async () => {
    const req: Record<string, unknown> = {
      body: {
        brand: 'geral',
        segment: 'Transporte',
        persona: 'Gerente',
        objectionTitle: '\u200b\ufeff',
        objectionText: 'Está caro.',
        responseScript: 'Entendo.',
        keyDifferentiator: 'Suporte.',
      },
    };
    const error = await runChain(
      [
        cleanMatrixBodyCopyMiddleware(
          ['brand', 'segment', 'persona'],
          ['objectionTitle', 'objectionText', 'responseScript', 'keyDifferentiator'],
        ) as never,
        validateRequest(objectionMatrixItemSchema) as never,
      ],
      req,
    );
    expect(error).toBeDefined();
  });

  it('listagem casa page/limit copiados em largura total ou com zero-width', async () => {
    for (const Controller of [QualificationMatrixController, ObjectionMatrixController]) {
      const useCases = { findItems: vi.fn(async () => ({ data: [], meta: { total: 0 } })) };
      const controller = new Controller(useCases as never);
      const req = {
        query: { page: '２\u200b', limit: '２５\ufeff' },
        user: { organizationId: 'org-1' },
      };
      await controller.list(req as never, { json: vi.fn() } as never, vi.fn());
      expect(useCases.findItems).toHaveBeenCalledWith('org-1', undefined, 2, 25);
    }
  });
});
