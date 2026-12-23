/**
 * FIX-AUTH-25-20261218 (Nera 96) — fiação de `auth.options` em
 * `src/lib/auth.ts`. Os valores puros de `auth-policy.ts`, os cookies e os
 * hooks já tinham teste; faltava provar que a configuração entregue ao
 * Better Auth realmente consome esses valores e mantém fechadas as
 * superfícies administradas (campos `input: false`, account linking só
 * mesmo e-mail, provedor social só com ID+SECRET, origens confiáveis).
 *
 * Limite declarado: isto NÃO é Better Auth real — sem HTTP, sem banco e
 * sem pipeline de middleware. Só a configuração montada no import é
 * exercitada, com Prisma/auditoria/mailer mockados e ambiente controlado
 * por caso (import dinâmico após `vi.resetModules()`).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../prisma.js', () => ({ prisma: {} }));
vi.mock('../../audit/audit.service.js', () => ({
  AuditService: { log: vi.fn() },
}));
vi.mock('../../email/mailer.js', () => {
  class MailerNotConfiguredError extends Error {}
  return { MailerNotConfiguredError, sendEmail: vi.fn() };
});
vi.mock('../../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const ENV_KEYS = [
  'NODE_ENV',
  'ALLOW_DEV_AUTH_BYPASS',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'MICROSOFT_CLIENT_ID',
  'MICROSOFT_CLIENT_SECRET',
  'ALLOWED_ORIGINS',
  'BETTER_AUTH_URL',
  'CODESPACE_NAME',
  'PORT',
  'GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN',
] as const;

type EnvPatch = Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>;

async function loadAuthOptions(patch: EnvPatch = {}): Promise<any> {
  const saved: EnvPatch = {};
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  try {
    process.env.NODE_ENV = 'test';
    for (const key of ENV_KEYS) {
      if (key === 'NODE_ENV') continue;
      const value = patch[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.resetModules();
    const { auth } = await import('../../auth.js');
    return auth.options as any;
  } finally {
    for (const key of ENV_KEYS) {
      const value = saved[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.resetModules();
  }
}

describe('auth.options — e-mail/senha e verificação', () => {
  it('sem bypass de dev: verificação obrigatória e política de senha/reset fiada', async () => {
    const options = await loadAuthOptions({ ALLOW_DEV_AUTH_BYPASS: 'false' });

    expect(options.emailAndPassword.enabled).toBe(true);
    expect(options.emailAndPassword.requireEmailVerification).toBe(true);
    expect(options.emailAndPassword.minPasswordLength).toBe(8);
    expect(options.emailAndPassword.maxPasswordLength).toBe(128);
    expect(options.emailAndPassword.resetPasswordTokenExpiresIn).toBe(3600);
    expect(options.emailAndPassword.revokeSessionsOnPasswordReset).toBe(true);
    expect(typeof options.emailAndPassword.password.hash).toBe('function');
    expect(typeof options.emailAndPassword.password.verify).toBe('function');
    expect(options.emailVerification.expiresIn).toBe(3600);
    expect(options.emailVerification.sendOnSignIn).toBe(true);
    expect(options.emailVerification.autoSignInAfterVerification).toBe(true);
  });

  it('com ALLOW_DEV_AUTH_BYPASS=true (só fora de produção): verificação desligada', async () => {
    const options = await loadAuthOptions({ ALLOW_DEV_AUTH_BYPASS: 'true' });

    expect(options.emailAndPassword.requireEmailVerification).toBe(false);
  });
});

describe('auth.options — sessão e rate limit da lib', () => {
  it('sessão 7d/24h/24h e regras de rajada fiadas; rate limit desligado fora de produção', async () => {
    const options = await loadAuthOptions();

    expect(options.session).toEqual({
      expiresIn: 604800,
      updateAge: 86400,
      freshAge: 86400,
    });
    expect(options.rateLimit.enabled).toBe(false);
    expect(options.rateLimit.window).toBe(10);
    expect(options.rateLimit.max).toBe(100);
    expect(options.rateLimit.storage).toBe('memory');
    expect(options.rateLimit.customRules).toEqual({
      '/sign-in/**': { window: 10, max: 3 },
      '/sign-up/**': { window: 10, max: 3 },
      '/change-password': { window: 10, max: 3 },
      '/change-email': { window: 10, max: 3 },
      '/request-password-reset': { window: 60, max: 3 },
      '/send-verification-email': { window: 60, max: 3 },
      '/forget-password/**': { window: 60, max: 3 },
    });
  });
});

describe('auth.options — superfícies do usuário e campos administrados', () => {
  it('troca de e-mail/exclusão desligadas e campos administrados sem input do usuário', async () => {
    const options = await loadAuthOptions();
    const fields = options.user.additionalFields;

    expect(options.user.changeEmail.enabled).toBe(false);
    expect(options.user.deleteUser.enabled).toBe(false);
    // Sem input:false, updateUser({ role: 'ADMIN' }) seria auto-promoção.
    expect(fields.role).toEqual({ type: 'string', defaultValue: 'VISUALIZADOR', input: false });
    expect(fields.organizationId).toEqual({ type: 'string', required: false, input: false });
    expect(fields.lockedUntil).toEqual({ type: 'date', required: false, input: false });
    expect(fields.failedLoginAttempts).toEqual({ type: 'number', defaultValue: 0, input: false });
    // Reconciliado com dh02 (DEM-20261211-005): mustChangePassword também tem input:false.
    expect(fields.mustChangePassword).toEqual({
      type: 'boolean',
      defaultValue: false,
      input: false,
    });
    // Resíduo declarado no README: mustChangePassword segue auto-limpável
    // nesta pilha (correção em pilha separada) — aqui só o default é fixado.
    expect(fields.mustChangePassword).toEqual({ type: 'boolean', defaultValue: false });
  });

  it('account linking só Google/Microsoft com o mesmo e-mail e nenhum plugin (sem MFA)', async () => {
    const options = await loadAuthOptions();

    expect(options.account.accountLinking).toEqual({
      enabled: true,
      trustedProviders: ['google', 'microsoft'],
      allowDifferentEmails: false,
    });
    expect(options.plugins).toEqual([]);
  });
});

describe('auth.options — provedores sociais', () => {
  it('par incompleto (só ID ou só SECRET) não habilita provedor nenhum', async () => {
    const options = await loadAuthOptions({
      GOOGLE_CLIENT_ID: 'google-id-dummy',
      MICROSOFT_CLIENT_SECRET: 'microsoft-secret-dummy',
    });

    expect(options.socialProviders).toEqual({});
  });

  it('par completo ID+SECRET habilita Google e Microsoft', async () => {
    const options = await loadAuthOptions({
      GOOGLE_CLIENT_ID: 'google-id-dummy',
      GOOGLE_CLIENT_SECRET: 'google-secret-dummy',
      MICROSOFT_CLIENT_ID: 'microsoft-id-dummy',
      MICROSOFT_CLIENT_SECRET: 'microsoft-secret-dummy',
    });

    expect(Object.keys(options.socialProviders).sort()).toEqual(['google', 'microsoft']);
    expect(options.socialProviders.google.clientId).toBe('google-id-dummy');
    expect(options.socialProviders.microsoft.clientId).toBe('microsoft-id-dummy');
  });
});

describe('auth.options — origens confiáveis', () => {
  it('ALLOWED_ORIGINS + origem normalizada do BETTER_AUTH_URL + túnel só fora de produção', async () => {
    const options = await loadAuthOptions({
      ALLOWED_ORIGINS: 'https://app.example.com',
      BETTER_AUTH_URL: 'https://auth.example.com/api/auth',
      CODESPACE_NAME: 'dummy-space',
      PORT: '3005',
      GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: 'app.github.dev',
    });

    expect(options.trustedOrigins).toEqual([
      'https://app.example.com',
      'https://auth.example.com',
      'https://birthhub360-dev-server.loca.lt',
      'https://dummy-space-3005.app.github.dev',
    ]);
  });
});
