/**
 * FIX-AUTH-24-20261218 (Nera 96) — hooks de src/lib/auth.ts exercitados via
 * `auth.options`, com Prisma/auditoria/mailer mockados. Antes, só os helpers
 * puros (login-lockout, cooldown, rehash) tinham teste; a fiação dos hooks
 * (fundador vira ADMIN, sessão não nasce p/ conta bloqueada, reset limpa
 * lockout, assimetria de erro reset × verificação) não tinha nenhum.
 *
 * Limite declarado: isto NÃO é Better Auth real — sem HTTP, sem banco, sem
 * pipeline de middleware. `hooks.before/after` (createAuthMiddleware) são
 * invocados com ctx mínimo; o que a lib faz antes/depois (origin check,
 * rate limit, verificação de senha) não é exercitado aqui.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  class MailerNotConfiguredError extends Error {}
  return {
    MailerNotConfiguredError,
    prisma: {
      user: { findUnique: vi.fn(), update: vi.fn() },
      organization: { create: vi.fn() },
      setting: { create: vi.fn() },
      account: { findFirst: vi.fn(), updateMany: vi.fn() },
    },
    auditLog: vi.fn(),
    sendEmail: vi.fn(),
  };
});

vi.mock('../../prisma.js', () => ({ prisma: mocks.prisma }));
vi.mock('../../audit/audit.service.js', () => ({
  AuditService: { log: mocks.auditLog },
}));
vi.mock('../../email/mailer.js', () => ({
  MailerNotConfiguredError: mocks.MailerNotConfiguredError,
  sendEmail: mocks.sendEmail,
}));
vi.mock('../../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { APIError } from 'better-auth/api';
import { auth } from '../../auth.js';

const options = auth.options as any;
const dbHooks = options.databaseHooks;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.organization.create.mockImplementation(async ({ data }: any) => data);
  mocks.prisma.setting.create.mockResolvedValue({});
  mocks.prisma.user.update.mockResolvedValue({});
  mocks.auditLog.mockResolvedValue(undefined);
  mocks.sendEmail.mockResolvedValue({ messageId: 'test' });
});

describe('databaseHooks.user.create.before — fundador × convidado', () => {
  it('sem organizationId: cria org + módulos e o fundador vira ADMIN dela', async () => {
    const result = await dbHooks.user.create.before({
      id: 'u1',
      email: 'fundadora@example.com',
      name: 'Fundadora',
    });

    expect(mocks.prisma.organization.create).toHaveBeenCalledTimes(1);
    const orgData = mocks.prisma.organization.create.mock.calls[0][0].data;
    expect(orgData.name).toBe('Fundadora - Operações');
    expect(mocks.prisma.setting.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: orgData.id,
        key: 'organization.modules',
        value: expect.objectContaining({ onboardingCompletedAt: null }),
      }),
    });
    expect(result.data.organizationId).toBe(orgData.id);
    expect(result.data.role).toBe('ADMIN');
  });

  it('com organizationId (convite): passa intacto, sem criar org nem promover', async () => {
    const user = { id: 'u2', email: 'convidado@example.com', organizationId: 'org-1' };
    const result = await dbHooks.user.create.before(user);

    expect(result.data).toBe(user);
    expect(mocks.prisma.organization.create).not.toHaveBeenCalled();
    expect(mocks.prisma.setting.create).not.toHaveBeenCalled();
  });
});

describe('databaseHooks.session.create.before — sessão não nasce p/ bloqueado', () => {
  it('conta bloqueada: lança o mesmo corpo genérico de credencial inválida', async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({
      email: 'bloqueado@example.com',
      lockedUntil: new Date(Date.now() + 60_000),
    });

    const error = await dbHooks.session.create
      .before({ userId: 'u3', token: 't' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(APIError);
    expect((error as any).status).toBe('UNAUTHORIZED');
    expect((error as any).body).toEqual({
      message: 'Invalid email or password',
      code: 'INVALID_EMAIL_OR_PASSWORD',
    });
    expect(JSON.stringify((error as any).body)).not.toMatch(/lock|bloque/i);
  });

  it('conta livre ou ainda inexistente (signup em curso): sessão passa intacta', async () => {
    const session = { userId: 'u4', token: 't' };
    mocks.prisma.user.findUnique.mockResolvedValue({
      email: 'livre@example.com',
      lockedUntil: null,
    });
    await expect(dbHooks.session.create.before(session)).resolves.toEqual({ data: session });

    mocks.prisma.user.findUnique.mockResolvedValue(null);
    await expect(dbHooks.session.create.before(session)).resolves.toEqual({ data: session });
  });
});

describe('onPasswordReset — limpa lockout e audita', () => {
  it('zera failedLoginAttempts/lockedUntil e registra o evento', async () => {
    await options.emailAndPassword.onPasswordReset({
      user: { id: 'u5', organizationId: 'org-1' },
    });

    expect(mocks.prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u5' },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });
    expect(mocks.auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: 'u5',
        afterState: { event: 'PASSWORD_RESET_COMPLETED' },
      }),
    );
  });
});

describe('sendResetPassword × sendVerificationEmail — assimetria de erro', () => {
  it('reset: envia o link; SMTP ausente volta neutro (anti-enumeração) e audita', async () => {
    await options.emailAndPassword.sendResetPassword({
      user: { id: 'u6', email: 'reset-ok@example.com', name: 'Ana' },
      url: 'https://example.com/reset?token=x',
    });
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'reset-ok@example.com' }),
    );

    mocks.sendEmail.mockRejectedValueOnce(new mocks.MailerNotConfiguredError());
    await expect(
      options.emailAndPassword.sendResetPassword({
        user: { id: 'u6', email: 'reset-sem-smtp@example.com', organizationId: 'org-1' },
        url: 'https://example.com/reset?token=y',
      }),
    ).resolves.toBeUndefined();
    expect(mocks.auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        afterState: { event: 'PASSWORD_RESET_REQUESTED_MAILER_NOT_CONFIGURED' },
      }),
    );
  });

  it('reset: falha genérica de envio PROPAGA como erro interno', async () => {
    mocks.sendEmail.mockRejectedValueOnce(new Error('smtp down'));
    await expect(
      options.emailAndPassword.sendResetPassword({
        user: { id: 'u7', email: 'reset-erro@example.com' },
        url: 'https://example.com/reset?token=z',
      }),
    ).rejects.toBeInstanceOf(APIError);
  });

  it('verificação: falha genérica de envio é ENGOLIDA (conta já existe)', async () => {
    mocks.sendEmail.mockRejectedValueOnce(new Error('smtp down'));
    await expect(
      options.emailVerification.sendVerificationEmail({
        user: { id: 'u8', email: 'verif-erro@example.com' },
        url: 'https://example.com/verify?token=x',
      }),
    ).resolves.toBeUndefined();
  });
});

describe('hooks.before/after — lockout no sign-in (ctx mínimo)', () => {
  const ctx = (over: Record<string, unknown> = {}) => ({
    path: '/sign-in/email',
    body: { email: 'Alvo@Example.com', password: 'x' },
    context: {},
    headers: new Headers(),
    ...over,
  });

  it('before: fora do sign-in ou sem e-mail não consulta o banco', async () => {
    await options.hooks.before(ctx({ path: '/sign-up/email' }));
    await options.hooks.before(ctx({ body: {} }));
    expect(mocks.prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('before: conta bloqueada lança genérico; livre passa (e-mail normalizado)', async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({
      lockedUntil: new Date(Date.now() + 60_000),
    });
    await expect(options.hooks.before(ctx())).rejects.toBeInstanceOf(APIError);
    expect(mocks.prisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'alvo@example.com' },
      select: { lockedUntil: true },
    });

    mocks.prisma.user.findUnique.mockResolvedValue({ lockedUntil: null });
    await expect(options.hooks.before(ctx())).resolves.toBeUndefined();
  });

  it('after: 5ª falha bloqueia por 15 min; falha durante bloqueio não reconta', async () => {
    const failed = { context: { returned: new APIError('UNAUTHORIZED', { message: 'x' }) } };
    mocks.prisma.user.findUnique.mockResolvedValue({
      id: 'u9',
      failedLoginAttempts: 4,
      lockedUntil: null,
    });
    const before = Date.now();
    await options.hooks.after(ctx(failed));
    const data = mocks.prisma.user.update.mock.calls[0][0].data;
    expect(data.failedLoginAttempts).toBe(5);
    expect(data.lockedUntil.getTime()).toBeGreaterThanOrEqual(before + 15 * 60 * 1000);
    expect(data.lockedUntil.getTime()).toBeLessThanOrEqual(Date.now() + 15 * 60 * 1000);

    vi.clearAllMocks();
    mocks.prisma.user.findUnique.mockResolvedValue({
      id: 'u9',
      failedLoginAttempts: 5,
      lockedUntil: new Date(Date.now() + 60_000),
    });
    await options.hooks.after(ctx(failed));
    expect(mocks.prisma.user.update).not.toHaveBeenCalled();
  });

  it('after: sucesso zera contador; e-mail inexistente não atualiza nada', async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({
      id: 'u10',
      failedLoginAttempts: 3,
      lockedUntil: null,
    });
    mocks.prisma.account.findFirst.mockResolvedValue(null);
    await options.hooks.after(ctx({ context: { returned: { session: {} } } }));
    expect(mocks.prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u10' },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });

    vi.clearAllMocks();
    mocks.prisma.user.findUnique.mockResolvedValue(null);
    await options.hooks.after(ctx({ context: { returned: new APIError('UNAUTHORIZED') } }));
    expect(mocks.prisma.user.update).not.toHaveBeenCalled();
  });
});
