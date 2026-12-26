/**
 * Regressão do fuzz Schemathesis (PR #567, ST101): recurso inexistente / entrada inválida lançados
 * como `Error` genérico viravam 500 no errorHandler. Aqui cada causa raiz é exercitada por um
 * app Express real (express.json + sanitizeRequest + errorHandler), com prisma mockado.
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { AppError, errorHandler } from '@/shared/middlewares/errorHandler';
import { sanitizeRequest } from '@/shared/middlewares/sanitizeRequest';

vi.mock('@/lib/prisma', () => {
  const model = () => ({
    findFirst: vi.fn().mockResolvedValue(null),
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    delete: vi.fn(),
  });
  return {
    prisma: {
      company: model(),
      contact: model(),
      lead: model(),
      activity: model(),
      attachment: model(),
      note: model(),
      objectionMatrixItem: model(),
      qualificationMatrixItem: model(),
    },
    runInTransaction: vi.fn(),
  };
});

import { PrismaActivityRepository } from '@/features/activities/infra/PrismaActivityRepository';
import { ActivityUseCases } from '@/features/activities/application/ActivityUseCases';
import { PrismaAttachmentRepository } from '@/features/attachments/infra/PrismaAttachmentRepository';
import { PrismaCompanyRepository } from '@/features/companies/infra/PrismaCompanyRepository';
import { PrismaContactRepository } from '@/features/contacts/infra/PrismaContactRepository';
import { PrismaNoteRepository } from '@/features/notes/infra/PrismaNoteRepository';
import { PrismaObjectionMatrixRepository } from '@/features/playbook/objection-matrix/infra/PrismaObjectionMatrixRepository';
import { PrismaQualificationMatrixRepository } from '@/features/playbook/qualification-matrix/infra/PrismaQualificationMatrixRepository';

const ORG = 'org-1';

/** Monta um app que executa `fn` no handler e delega o erro ao errorHandler real. */
function appFor(fn: (req: Request) => Promise<unknown>) {
  const app = express();
  app.use(express.json());
  app.use(sanitizeRequest);
  app.all('/x', async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await fn(req) });
    } catch (err) {
      next(err);
    }
  });
  app.use(errorHandler);
  return app;
}

const notFoundCases: Array<[string, () => Promise<unknown>, string]> = [
  ['company.update', () => new PrismaCompanyRepository().update(ORG, 'x', {}), 'Company not found'],
  ['company.delete', () => new PrismaCompanyRepository().delete(ORG, 'x'), 'Company not found'],
  ['contact.update', () => new PrismaContactRepository().update(ORG, 'x', {}), 'Contact not found'],
  ['contact.delete', () => new PrismaContactRepository().delete(ORG, 'x'), 'Contact not found'],
  ['activity.delete', () => new PrismaActivityRepository().delete(ORG, 'x'), 'Activity not found'],
  [
    'attachment.delete',
    () => new PrismaAttachmentRepository().delete(ORG, 'x'),
    'Attachment not found',
  ],
  [
    'attachment.findByEntity(lead)',
    () => new PrismaAttachmentRepository().findByEntity(ORG, 'lead', 'x'),
    'lead not found',
  ],
  ['note.delete', () => new PrismaNoteRepository().delete(ORG, 'x'), 'Note not found'],
  [
    'note.findByEntity(lead)',
    () => new PrismaNoteRepository().findByEntity(ORG, 'lead', 'x'),
    'lead not found',
  ],
  [
    'objection.delete',
    () => new PrismaObjectionMatrixRepository().delete(ORG, 'x'),
    'Objeção não encontrada',
  ],
  [
    'qualification.delete',
    () => new PrismaQualificationMatrixRepository().delete(ORG, 'x'),
    'Item de qualificação não encontrado',
  ],
];

describe('recurso inexistente → 404 (não 500)', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(notFoundCases)('%s responde 404 NOT_FOUND', async (_name, run, message) => {
    const res = await request(appFor(run)).get('/x');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND', error: message });
    expect(res.body.retryable).toBe(false);
  });

  it('caminho feliz: recurso existente do tenant continua 200', async () => {
    vi.mocked(prisma.company.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
    vi.mocked(prisma.company.delete).mockResolvedValueOnce({ id: 'c1' } as never);
    const res = await request(appFor(() => new PrismaCompanyRepository().delete(ORG, 'c1'))).get(
      '/x',
    );
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: 'c1' });
  });

  it('tenancy: a consulta é sempre filtrada por organizationId', async () => {
    await request(appFor(() => new PrismaContactRepository().delete(ORG, 'x'))).get('/x');
    expect(prisma.contact.findFirst).toHaveBeenCalledWith({
      where: { id: 'x', organizationId: ORG },
    });
  });

  it('erro inesperado (não AppError) continua 500 — não é mascarado', async () => {
    const res = await request(
      appFor(async () => {
        throw new Error('falha real de infraestrutura');
      }),
    ).get('/x');
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('INTERNAL_ERROR');
  });
});

describe('intervalo de datas inválido → 400 (não 500)', () => {
  const useCases = new ActivityUseCases({} as never);

  it('data inicial >= final', async () => {
    const res = await request(
      appFor(() => useCases.findActivitiesRange(ORG, '2026-12-10', '2026-12-01')),
    ).get('/x');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('A data inicial deve ser anterior à final.');
  });

  it('data não parseável', async () => {
    const res = await request(appFor(() => useCases.findActivitiesRange(ORG, 'abc', 'def'))).get(
      '/x',
    );
    expect(res.status).toBe(400);
  });

  it('intervalo válido segue para o repositório', async () => {
    const repo = { findRange: vi.fn().mockResolvedValue([]) };
    const res = await request(
      appFor(() =>
        new ActivityUseCases(repo as never).findActivitiesRange(ORG, '2026-12-01', '2026-12-10'),
      ),
    ).get('/x');
    expect(res.status).toBe(200);
    expect(repo.findRange).toHaveBeenCalledTimes(1);
  });
});

describe('corpo ausente (Express 5: req.body undefined) → 400 de validação, não TypeError 500', () => {
  const handler = async (req: Request) => {
    const { title } = req.body as { title?: string };
    if (!title) throw new AppError('title é obrigatório.', 400);
    return { title };
  };

  it('POST sem corpo e sem Content-Type', async () => {
    const res = await request(appFor(handler)).post('/x');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('title é obrigatório.');
  });

  it('POST com Content-Type não-JSON', async () => {
    const res = await request(appFor(handler)).post('/x').type('text/plain').send('oi');
    expect(res.status).toBe(400);
  });

  it('POST com corpo válido segue normalmente', async () => {
    const res = await request(appFor(handler)).post('/x').send({ title: 'ok' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ title: 'ok' });
  });
});
