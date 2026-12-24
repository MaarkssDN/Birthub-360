import { describe, expect, it, vi } from 'vitest';
import { createVoiceCommandHandlers } from '../voice-command.routes.js';

function mockRes() {
  const res: any = { statusCode: 0, body: undefined };
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((body: unknown) => {
    res.body = body;
    return res;
  });
  return res;
}

describe('voice-command routes — ator só da sessão', () => {
  it('passa req.user como sessão e ignora tenancy do corpo', async () => {
    const adapter: any = {
      handleTranscript: vi.fn().mockResolvedValue({ status: 'executed' }),
      handleConfirmationDecision: vi.fn(),
    };
    const { handleCommand } = createVoiceCommandHandlers(adapter);
    const user = { id: 'u1', organizationId: 'org-sessao', role: 'SDR' };
    const res = mockRes();
    await handleCommand(
      {
        body: {
          transcript: 'criar lead chamado Ana',
          organizationId: 'org-invasora',
          commandId: 'c1',
        },
        user,
      } as any,
      res,
    );
    expect(adapter.handleTranscript).toHaveBeenCalledWith({
      stt: 'criar lead chamado Ana',
      session: user,
      commandId: 'c1',
    });
    expect(res.statusCode).toBe(200);
  });

  it('transcrição longa demais retorna 400 sem tocar o adapter', async () => {
    const adapter: any = { handleTranscript: vi.fn(), handleConfirmationDecision: vi.fn() };
    const { handleCommand } = createVoiceCommandHandlers(adapter);
    const res = mockRes();
    await handleCommand({ body: { transcript: 'a'.repeat(2001) }, user: {} } as any, res);
    expect(res.statusCode).toBe(400);
    expect(adapter.handleTranscript).not.toHaveBeenCalled();
  });

  it('confirmação inválida retorna 400 sem tocar o adapter', async () => {
    const adapter: any = { handleTranscript: vi.fn(), handleConfirmationDecision: vi.fn() };
    const { handleConfirmation } = createVoiceCommandHandlers(adapter);
    const res = mockRes();
    await handleConfirmation({ body: { decision: 'talvez' }, user: {} } as any, res);
    expect(res.statusCode).toBe(400);
    expect(adapter.handleConfirmationDecision).not.toHaveBeenCalled();
  });

  it('denied vira 403 e executor_not_bound vira 501', async () => {
    const adapter: any = {
      handleTranscript: vi
        .fn()
        .mockResolvedValueOnce({ status: 'denied' })
        .mockResolvedValueOnce({ status: 'executor_not_bound' }),
      handleConfirmationDecision: vi.fn(),
    };
    const { handleCommand } = createVoiceCommandHandlers(adapter);
    const res1 = mockRes();
    await handleCommand({ body: {}, user: {} } as any, res1);
    expect(res1.statusCode).toBe(403);
    const res2 = mockRes();
    await handleCommand({ body: {}, user: {} } as any, res2);
    expect(res2.statusCode).toBe(501);
  });
});
