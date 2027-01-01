// FIX-AUTH-30 (Nera 96): unitário da rota POST /api/auth-extra/welcome-email.
// As rotas de sessões já tinham unitário (FIX-AUTH-23); esta não. É disparada
// pelo próprio usuário após a troca de senha e o risco dela é virar vetor de
// email-bombing/spam: destinatário tem de ser sempre o e-mail da sessão (nunca
// o corpo da requisição), no máximo 1 envio por usuário a cada 24h por
// processo (cooldown em memória) e falha de SMTP nunca bloqueia o acesso
// (best-effort: responde sucesso do mesmo jeito).
// Limites: autenticação/tenant reais (authenticateToken + requireTenant) são
// do mount em src/bootstrap/routes.ts e ficam fora daqui — o middleware abaixo
// só injeta o usuário autenticado. Mailer mockado: sem SMTP real. O cooldown é
// singleton de módulo, então cada caso usa um usuário distinto.
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendEmail, MailerNotConfiguredError } = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { session: { findMany: vi.fn(), deleteMany: vi.fn() } },
}));
vi.mock('../../../../src/lib/auth.js', () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock('../../../../src/lib/email/mailer.js', () => ({
  MailerNotConfiguredError,
  sendEmail,
}));

import { authExtraRoutes } from '../../../../src/features/auth/routes/auth-extra.routes.js';

let seq = 0;
function nextUser() {
  seq += 1;
  return { id: `welcome-user-${seq}`, email: `welcome-${seq}@empresa.com.br` };
}

function buildApp(user: { id: string; email: string }) {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user: typeof user }).user = user;
    next();
  });
  app.use('/api/auth-extra', authExtraRoutes);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({ success: false, error: err.message });
  });
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  sendEmail.mockResolvedValue(undefined);
});

describe('auth-extra — POST /welcome-email', () => {
  it('envia só para o e-mail da sessão, ignorando destinatário do corpo', async () => {
    const user = nextUser();
    const res = await request(buildApp(user))
      .post('/api/auth-extra/welcome-email')
      .send({ to: 'vitima@externo.com', email: 'vitima@externo.com' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const arg = sendEmail.mock.calls[0][0] as { to: string; subject: string; text: string };
    expect(arg.to).toBe(user.email);
    expect(arg.subject).toContain('Bem-vindo(a) ao');
    expect(arg.text).toContain('Se você não reconhece esta conta');
  });

  it('segunda chamada do mesmo usuário cai no cooldown de 24h sem reenviar', async () => {
    const user = nextUser();
    const app = buildApp(user);

    const first = await request(app).post('/api/auth-extra/welcome-email').send({});
    const second = await request(app).post('/api/auth-extra/welcome-email').send({});

    expect(first.body).toEqual({ success: true });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ success: true, skipped: 'cooldown' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('cooldown é por usuário: outro usuário envia normalmente', async () => {
    const a = nextUser();
    const b = nextUser();

    await request(buildApp(a)).post('/api/auth-extra/welcome-email').send({});
    const resB = await request(buildApp(b)).post('/api/auth-extra/welcome-email').send({});

    expect(resB.body).toEqual({ success: true });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect((sendEmail.mock.calls[1][0] as { to: string }).to).toBe(b.email);
  });

  it('SMTP não configurado não bloqueia: responde sucesso sem vazar o erro', async () => {
    sendEmail.mockRejectedValueOnce(new MailerNotConfiguredError('SMTP_HOST ausente'));
    const res = await request(buildApp(nextUser()))
      .post('/api/auth-extra/welcome-email')
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(JSON.stringify(res.body)).not.toContain('SMTP');
  });

  it('falha genérica do provedor também é best-effort: sucesso, sem eco interno', async () => {
    sendEmail.mockRejectedValueOnce(new Error('connect ECONNREFUSED smtp.interno:587'));
    const res = await request(buildApp(nextUser()))
      .post('/api/auth-extra/welcome-email')
      .send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
  });
});
