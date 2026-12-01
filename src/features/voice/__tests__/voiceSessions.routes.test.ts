import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { addVoiceSessionClientMock, publishVoiceSessionInterventionMock, auditLogMock } = vi.hoisted(
  () => ({
    addVoiceSessionClientMock: vi.fn((_req, res) => {
      res.status(200).end();
    }),
    publishVoiceSessionInterventionMock: vi.fn(),
    auditLogMock: vi.fn().mockResolvedValue(undefined),
  }),
);

vi.mock('../../notifications/sse.service.js', () => ({
  sseService: {
    addVoiceSessionClient: addVoiceSessionClientMock,
    publishVoiceSessionIntervention: publishVoiceSessionInterventionMock,
  },
}));

vi.mock('../../../lib/audit/audit.service.js', () => ({
  AuditService: {
    log: auditLogMock,
  },
}));

import voiceSessionsRouter from '../voiceSessions.routes.js';

function createApp(user: {
  id: string;
  email: string;
  role: string;
  organizationId: string;
  permissions?: string[];
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = user;
    next();
  });
  app.use('/api/voice/sessions', voiceSessionsRouter);
  return app;
}

describe('voiceSessions.routes (ADR-011 SSE + REST)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /:id/telemetry registra cliente SSE com organizationId e sessionId', async () => {
    const app = createApp({
      id: 'u1',
      email: 'sup@org.com',
      role: 'GESTOR',
      organizationId: 'org-1',
    });

    const res = await request(app).get('/api/voice/sessions/sess-99/telemetry');
    expect(res.status).toBe(200);
    expect(addVoiceSessionClientMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      'org-1',
      'sess-99',
    );
  });

  it('POST /:id/intervene retorna 403 para usuário sem permissão supervision:intervene', async () => {
    const app = createApp({
      id: 'u2',
      email: 'sdr@org.com',
      role: 'SDR',
      organizationId: 'org-1',
      permissions: [],
    });

    const res = await request(app).post('/api/voice/sessions/sess-99/intervene');
    expect(res.status).toBe(403);
    expect(auditLogMock).not.toHaveBeenCalled();
    expect(publishVoiceSessionInterventionMock).not.toHaveBeenCalled();
  });

  it('POST /:id/intervene audita e publica evento SSE quando usuário tem papel GESTOR/ADMIN', async () => {
    const app = createApp({
      id: 'u1',
      email: 'sup@org.com',
      role: 'GESTOR',
      organizationId: 'org-1',
    });

    const res = await request(app).post('/api/voice/sessions/sess-99/intervene');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(auditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: 'VoiceSession',
        entityId: 'sess-99',
        organizationId: 'org-1',
        userId: 'u1',
      }),
    );
    expect(publishVoiceSessionInterventionMock).toHaveBeenCalledWith(
      'org-1',
      'sess-99',
      expect.objectContaining({
        sessionId: 'sess-99',
        by: 'sup@org.com',
        userId: 'u1',
      }),
    );
  });

  it('POST /:id/intervene permite usuário com permissão explícita supervision:intervene', async () => {
    const app = createApp({
      id: 'u3',
      email: 'qa@org.com',
      role: 'VISUALIZADOR',
      organizationId: 'org-1',
      permissions: ['supervision:intervene'],
    });

    const res = await request(app).post('/api/voice/sessions/sess-77/intervene');
    expect(res.status).toBe(200);
    expect(publishVoiceSessionInterventionMock).toHaveBeenCalledTimes(1);
  });
});
