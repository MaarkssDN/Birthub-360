/**
 * Regressões do fuzz Schemathesis (PR #567, ST101/ST204): entrada malformada vira 4xx (nunca 500)
 * e métodos não suportados viram 405 + Allow antes do gate de auth.
 */
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/audit/audit.service', () => ({ AuditService: { log: vi.fn() } }));
vi.mock('@/features/intelligence/services/IcebreakerService', () => ({
  IcebreakerService: class {},
}));
vi.mock('@/features/prospecting/services/apollo.service', () => ({
  checkApolloConnection: vi.fn(),
}));
vi.mock('@/features/prospecting/services/enrichment.service', () => ({ fetchCnpjData: vi.fn() }));
vi.mock('@/features/prospecting/services/ocr.service', () => ({
  extractTextFromImage: vi.fn().mockResolvedValue('texto'),
  structureOcrCandidate: vi.fn().mockResolvedValue({ name: 'X' }),
  OcrValidationError: class extends Error {},
}));
vi.mock('@/features/prospecting/services/prospecting.service', () => ({
  discoverCandidates: vi.fn(),
  discoverDecisionMakers: vi.fn(),
  promoteToCrm: vi.fn(),
  rejectCandidate: vi.fn(),
}));
vi.mock('@/features/prospecting/services/searchExecution.service', () => ({
  findSearchExecution: vi.fn(),
}));
vi.mock('@/features/prospecting/services/turboHealth.service', () => ({
  getTurboProviderHealth: vi.fn(),
}));
vi.mock('@/features/prospecting/services/providerRateLimit', () => ({
  checkProviderRateLimit: vi.fn(),
}));
vi.mock('@/lib/queue/whatsappCommand.queue', () => ({ enqueueWhatsAppCommand: vi.fn() }));
vi.mock('@/features/integrations/whatsapp/whatsapp.service', () => ({
  getWhatsAppStatus: vi.fn(),
}));
vi.mock('@/features/integrations/whatsapp/whatsappMessage.service', () => ({
  listConversations: vi.fn(),
}));

import { whatsappRoutes } from '@/features/integrations/whatsapp/whatsapp.routes';
import { prospectingRoutes } from '@/features/prospecting/routes/prospecting.routes';
import { socialInteractionService } from '@/features/social-selling/server/socialInteraction.service';
import { socialSellingApproachService } from '@/features/social-selling/server/socialSellingApproach.service';
import { MobileFieldMeetingService } from '@/features/mobile/server/mobileFieldMeeting.service';
import { optionalTrimmedString } from '@/shared/http/stringInput';
import { AppError, errorHandler } from '@/shared/middlewares/errorHandler';
import { unsupportedMethodGuard } from '@/shared/http/methodNotAllowed';

function appWith(mount: (app: express.Express) => void) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { id: 'u', organizationId: 'org', role: 'ADMIN' };
    next();
  });
  mount(app);
  app.use(errorHandler);
  return app;
}

describe('optionalTrimmedString', () => {
  it('caminho feliz: trim, undefined/null → undefined', () => {
    expect(optionalTrimmedString('  oi ', 'f')).toBe('oi');
    expect(optionalTrimmedString(undefined, 'f')).toBeUndefined();
    expect(optionalTrimmedString(null, 'f')).toBeUndefined();
  });
  it.each([123, {}, [], true])('falha: %j → AppError 400', (v) => {
    expect(() => optionalTrimmedString(v, 'f')).toThrow(AppError);
    try {
      optionalTrimmedString(v, 'f');
    } catch (e) {
      expect((e as AppError).statusCode).toBe(400);
    }
  });
});

describe('valor não-string vira 400, nunca TypeError/500', () => {
  it('mobile syncFieldMeeting: title/meetingNotes numéricos → 400 (antes de qualquer escrita)', async () => {
    const svc = new MobileFieldMeetingService();
    const base = {
      audioData: 'x',
      audioMimeType: 'audio/webm',
      audioSizeBytes: 1,
      consentGranted: true,
    };
    await expect(svc.syncFieldMeeting('o', { ...base, title: 123 } as any)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      svc.syncFieldMeeting('o', { ...base, title: 'ok', meetingNotes: { a: 1 } } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('social-selling /interactions: summary não-string → 400', async () => {
    await expect(
      socialInteractionService.recordInteraction('org', { leadId: 'l1', summary: 42 } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      socialInteractionService.recordInteraction('org', { leadId: 99 } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('social-selling /approach/generate: triggerEvent não-string → 400', async () => {
    await expect(
      socialSellingApproachService.generateApproach('org', 'u', { triggerEvent: { x: 1 } } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('POST /whatsapp/consent: phone numérico → 400; tipos corretos seguem a validação normal', async () => {
    const app = appWith((a) => a.use('/api/whatsapp', whatsappRoutes));
    const bad = await request(app)
      .post('/api/whatsapp/consent')
      .send({ action: 'grant', phone: 5511999998888 });
    expect(bad.status).toBe(400);
    const badSource = await request(app)
      .post('/api/whatsapp/consent')
      .send({ action: 'grant', phone: '11999998888', source: ['x'] });
    expect(badSource.status).toBe(400);
    const missing = await request(app).post('/api/whatsapp/consent').send({ action: 'grant' });
    expect(missing.status).toBe(400); // segue a validação existente (identificador ausente)
  });
});

describe('POST /prospecting/ocr — multipart inválido', () => {
  const app = () => appWith((a) => a.use('/api/prospecting', prospectingRoutes));

  it('multipart/form-data sem boundary → 400 (antes: 500 "Boundary not found")', async () => {
    const res = await request(app())
      .post('/api/prospecting/ocr')
      .set('Content-Type', 'multipart/form-data')
      .send('lixo');
    expect(res.status).toBe(400);
  });

  it('caminho feliz: imagem válida no campo "image" → 200', async () => {
    const res = await request(app())
      .post('/api/prospecting/ocr')
      .attach('image', Buffer.from('fake'), { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
  });

  it('campo inesperado → 400 (MulterError)', async () => {
    const res = await request(app())
      .post('/api/prospecting/ocr')
      .attach('outro', Buffer.from('fake'), { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
  });
});

describe('unsupportedMethodGuard — 405 antes do gate de auth', () => {
  let server: http.Server | undefined;
  afterEach(() => server?.close());

  function call(app: express.Express, method: string, path: string) {
    return new Promise<{ status: number; allow?: string }>((resolve, reject) => {
      server = app.listen(0, () => {
        const { port } = server!.address() as AddressInfo;
        const req = http.request({ port, method, path }, (res) => {
          res.resume();
          res.on('end', () =>
            resolve({ status: res.statusCode!, allow: res.headers.allow as string }),
          );
        });
        req.on('error', reject);
        req.end();
      });
    });
  }

  function buildApp() {
    const app = express();
    app.use('/api', unsupportedMethodGuard(app));
    const hook = express.Router();
    hook.post('/', (_req, res) => void res.json({ ok: true }));
    app.use('/api/integrations/stripe/webhook', hook);
    const leads = express.Router();
    leads.get('/', (_req, res) => void res.json({ ok: true }));
    leads.post('/', (_req, res) => void res.json({ ok: true }));
    leads.put('/', (_req, res) => void res.json({ ok: true }));
    app.use('/api/v1/leads', leads);
    app.use(
      '/api',
      (_req, res) => void res.status(401).json({ error: 'Autenticação necessária.' }),
    ); // gate de auth
    return app;
  }

  it('TRACE em webhook existente → 405 + Allow (não 401)', async () => {
    const r = await call(buildApp(), 'TRACE', '/api/integrations/stripe/webhook');
    expect(r.status).toBe(405);
    expect(r.allow).toBe('POST, OPTIONS');
  });

  it('TRACE em caminho inexistente segue ao gate (401) — não mascara', async () => {
    expect((await call(buildApp(), 'TRACE', '/api/nada')).status).toBe(401);
  });

  it('método padrão (POST) passa intocado pelo guard', async () => {
    expect((await call(buildApp(), 'POST', '/api/integrations/stripe/webhook')).status).toBe(200);
  });

  it('PUT padrão não declarado em webhook só-POST → 405 + Allow antes do gate (ST204)', async () => {
    const r = await call(buildApp(), 'PUT', '/api/integrations/stripe/webhook');
    expect(r.status).toBe(405);
    expect(r.allow).toBe('POST, OPTIONS');
  });

  it('PATCH padrão não declarado em /v1/leads (GET/POST/PUT) → 405 + Allow (ST204)', async () => {
    const r = await call(buildApp(), 'PATCH', '/api/v1/leads');
    expect(r.status).toBe(405);
    expect(r.allow).toBe('GET, HEAD, POST, PUT, OPTIONS');
  });

  it('método padrão declarado e HEAD acompanhando GET passam intocados', async () => {
    expect((await call(buildApp(), 'PUT', '/api/v1/leads')).status).toBe(200);
    expect((await call(buildApp(), 'HEAD', '/api/v1/leads')).status).toBe(200);
  });

  it('PUT padrão em caminho inexistente segue ao gate (401) — não mascara', async () => {
    expect((await call(buildApp(), 'PUT', '/api/nada')).status).toBe(401);
  });
});
