import { describe, expect, it, vi } from 'vitest';

const auditLog = vi.fn(async () => undefined);
vi.mock('../../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: auditLog },
}));
vi.mock('../../../../lib/storage/index.js', () => ({ getUploadUrl: vi.fn() }));
vi.mock('../../jobs/transcribeConversation.worker.js', () => ({
  enqueueTranscribeConversationJob: vi.fn(),
}));

const { CopilotoIaController } = await import('../CopilotoIaController.js');

describe('CopilotoIaController.recordConsent — actorId', () => {
  it('ignora actorId do corpo e registra o usuário autenticado no consentimento e na auditoria', async () => {
    const recordConsent = vi.fn(async () => ({ id: 'consent-1' }));
    const controller = new CopilotoIaController({ recordConsent } as never, {} as never);
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const req = {
      user: { organizationId: 'org-1', id: 'user-autenticado' },
      body: {
        granted: true,
        method: 'VERBAL',
        textVersion: 'v1',
        actorId: 'outro-usuario',
      },
      params: { id: 'conv-1' },
      ip: '127.0.0.1',
    };

    await controller.recordConsent(req as never, res as never, vi.fn());

    expect(recordConsent).toHaveBeenCalledWith(
      'org-1',
      'conv-1',
      expect.objectContaining({ actorId: 'user-autenticado' }),
    );
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'user-autenticado', tenantId: 'org-1' }),
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });
});
