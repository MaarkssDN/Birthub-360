import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ContextualCopilotRequestError } from '../../../../shared/contracts/contextualCopilot.contract.js';
import { CopilotoIaController } from '../CopilotoIaController.js';

vi.mock('../../../../lib/audit/audit.service.js', () => ({ AuditService: { log: vi.fn() } }));
vi.mock('../../../../lib/storage/index.js', () => ({ getUploadUrl: vi.fn() }));
vi.mock('../../jobs/transcribeConversation.worker.js', () => ({
  enqueueTranscribeConversationJob: vi.fn(),
}));

function fakeExchange(body: unknown) {
  const req = {
    body,
    user: { id: 'user-sintetico', organizationId: 'org-sessao', role: 'SDR', email: 's@teste' },
  } as unknown as Request;
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis() } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next };
}

describe('CopilotoIaController.askContextualAssistant (Luca 74)', () => {
  it('passa sessão autenticada e corpo cru para a porta, sem inventar tenant/papel', async () => {
    const ask = vi.fn(async () => ({ answer: 'ok' }));
    const controller = new CopilotoIaController({} as never, {} as never, { ask } as never);
    const body = { message: 'Resumo do pipeline', context: { surface: 'pipeline' } };
    const { req, res, next } = fakeExchange(body);

    await controller.askContextualAssistant(req, res, next);

    expect(ask).toHaveBeenCalledWith(
      { userId: 'user-sintetico', organizationId: 'org-sessao', role: 'SDR' },
      body,
    );
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { answer: 'ok' } });
    expect(next).not.toHaveBeenCalled();
  });

  it('mapeia erro de validação da porta para AppError com o mesmo status', async () => {
    const ask = vi.fn(async () => {
      throw new ContextualCopilotRequestError('campo privilegiado', 400);
    });
    const controller = new CopilotoIaController({} as never, {} as never, { ask } as never);
    const { req, res, next } = fakeExchange({ message: 'oi', organizationId: 'outra' });

    await controller.askContextualAssistant(req, res, next);

    expect(res.json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect((next as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      message: 'campo privilegiado',
      statusCode: 400,
    });
  });

  it('sem porta configurada responde erro explícito, nunca sucesso falso', async () => {
    const controller = new CopilotoIaController({} as never, {} as never);
    const { req, res, next } = fakeExchange({ message: 'oi' });

    await controller.askContextualAssistant(req, res, next);

    expect(res.json).not.toHaveBeenCalled();
    expect((next as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({ statusCode: 503 });
  });
});
