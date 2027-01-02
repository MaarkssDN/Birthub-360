import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api';
import { env } from '../config/env.js';
import { parseAllowedOrigins, trustedOriginFromUrl } from '../config/network.js';
import { requestContext, runPreTenantIdentity } from './async-context.js';
import { AuditService } from './audit/audit.service.js';
import { hashPasswordArgon2id, verifyPasswordHash } from './auth/password-hash.js';
import { rehashLegacyPasswordOnLogin } from './auth/rehash-on-login.js';
import { resolveSecureCookiesEnabled } from './auth/cookie-security.js';
import { createAuthMailGate } from './auth/cooldown.js';
import {
  INVALID_LOGIN_ERROR_STATUS,
  invalidLoginErrorBody,
  isAccountLocked,
  shouldCountFailedLoginAttempt,
} from './auth/login-lockout.js';
import {
  CHANGE_EMAIL_ENABLED,
  DELETE_USER_ENABLED,
  EMAIL_VERIFICATION_TOKEN_TTL_SECONDS,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  RATE_LIMIT_CREDENTIAL_MAX,
  RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS,
  RATE_LIMIT_EMAIL_MAX,
  RATE_LIMIT_EMAIL_WINDOW_SECONDS,
  RATE_LIMIT_MAX,
  RATE_LIMIT_STORAGE,
  RATE_LIMIT_WINDOW_SECONDS,
  RESET_PASSWORD_TOKEN_TTL_SECONDS,
  SESSION_EXPIRES_IN_SECONDS,
  SESSION_FRESH_AGE_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
} from './auth/auth-policy.js';
import { logAuthMailerMissing } from './auth/mailer-alert.js';
import {
  resolveSessionIdToKeep,
  sessionRevocationWhere,
} from './auth/session-revocation.js';
import { MailerNotConfiguredError, sendEmail } from './email/mailer.js';
import { logger } from './logger.js';
import { prisma } from './prisma.js';

const _ACCESS_DENIED_MESSAGE = 'E-mail inválido.';

// FIX-AUTH-10-20261216 (Nera 96): cooldown por fluxo+e-mail nos e-mails de auth
// (verificação/reset) — anti email-bombing além do rate limit por IP.
const authMailGate = createAuthMailGate(60_000);

// Bloqueio de conta por tentativas de login malsucedidas — complementa o rate limit por IP
// (AUTH_RATE_LIMIT_MAX/15min, src/bootstrap/rateLimiters.ts) com um limite por CONTA: um
// atacante distribuído por vários IPs contra a MESMA conta (credential stuffing/força bruta
// direcionada) não é contido só pelo limite de IP, que trata cada IP como independente. Mesma
// janela de 15 minutos do rate limit de IP, por consistência — não é um SLA formal.
const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
// FIX-AUTH-12-20261217 (Nera 96): conta bloqueada responde igual a credencial inválida
// (401 INVALID_EMAIL_OR_PASSWORD, ver src/lib/auth/login-lockout.ts) — mensagem/código
// próprios de bloqueio vazavam existência da conta (enumeração). O `after` não reconhece
// mais marca no corpo do erro: relê `lockedUntil` no banco para não recontar tentativa
// contra conta já bloqueada nem empurrar `lockedUntil`.

// Cookies `Secure`: env.SECURE_COOKIES já vem resolvido com default seguro de produção por
// src/config/env.ts (unset + NODE_ENV=production => true; SECURE_COOKIES=false explícito é
// override respeitado). BETTER_AUTH_URL https continua ligando a flag — preserva túneis/
// proxies de dev e o comportamento anterior a esta mudança. `process.env.SECURE_COOKIES`
// cobre o caminho de fallback de env.ts (parse falho em NODE_ENV=test, onde `env` é o
// process.env cru e o valor continua string).
const SECURE_COOKIES_ENABLED =
  env.SECURE_COOKIES === true ||
  process.env.SECURE_COOKIES === 'true' ||
  process.env.BETTER_AUTH_URL?.startsWith('https://') === true;

const socialProviders = {
  ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        },
      }
    : {}),
  ...(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET
    ? {
        microsoft: {
          clientId: process.env.MICROSOFT_CLIENT_ID,
          clientSecret: process.env.MICROSOFT_CLIENT_SECRET,
        },
      }
    : {}),
};

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || undefined,
  secret: process.env.BETTER_AUTH_SECRET || undefined,
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),
  // SEC-006 (Sprint 01/Onda 13): o túnel de dev (loca.lt) só é uma origem confiável fora de
  // produção — antes, ele era adicionado incondicionalmente, então essa origem específica
  // também era aceita em produção, ampliando a superfície de CSRF/origin-spoofing sem
  // necessidade (nenhum fluxo de produção depende de um túnel de desenvolvimento).
  // FIX-AUTH-16: parseAllowedOrigins valida cada origem fail-closed (sem
  // wildcard/path/query/credencial; https em produção) e falha o boot em
  // configuração inválida — ver src/config/network.ts. BETTER_AUTH_URL entra
  // só pela origem normalizada (path de prefixo descartado), com o mesmo
  // rigor de formato, sem ecoar o valor bruto em erro.
  trustedOrigins: [
    ...parseAllowedOrigins(process.env.ALLOWED_ORIGINS),
    ...(process.env.BETTER_AUTH_URL ? [trustedOriginFromUrl(process.env.BETTER_AUTH_URL)] : []),
    ...(process.env.NODE_ENV === 'production' ? [] : ['https://birthhub360-dev-server.loca.lt']),
    // GitHub Codespaces expõe a porta local por uma URL https dinâmica, diferente em cada
    // Codespace (<CODESPACE_NAME>-<porta>.<domínio-de-forwarding>, ambos injetados
    // automaticamente pelo Codespaces). .env.example fixa ALLOWED_ORIGINS/BETTER_AUTH_URL em
    // localhost:PORT — sem esta entrada, o Origin real enviado pelo navegador ao abrir a URL
    // forwarded nunca bate com trustedOrigins, e o better-auth rejeita todo login/cadastro com
    // "Invalid origin" (ver node_modules/better-auth/dist/api/middlewares/origin-check.mjs).
    ...(process.env.NODE_ENV !== 'production' && process.env.CODESPACE_NAME
      ? [
          `https://${process.env.CODESPACE_NAME}-${process.env.PORT || '3005'}.${
            process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'
          }`,
        ]
      : []),
  ],
  emailAndPassword: {
    enabled: true,
    // FIX-AUTH-11-20261216 (Nera 96): política explícita, sem depender de default da lib.
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
    resetPasswordTokenExpiresIn: RESET_PASSWORD_TOKEN_TTL_SECONDS,
    password: {
      hash: hashPasswordArgon2id,
      verify: verifyPasswordHash,
    },
    // Sem isto, `isAuthorizedLoginEmail` (checagem por DOMÍNIO, não por posse da caixa postal)
    // era a ÚNICA barreira do cadastro: bastava digitar qualquer endereço
    // "algo@birthhub360.com.br"/"@birthhub360.com.br" — mesmo pertencente a outra pessoa — para ganhar
    // sessão válida na hora e, se fosse o primeiro cadastro daquela organização, virar ADMIN dela
    // (ver databaseHooks.user.create.before abaixo). Achado real do piloto de threat-modeling
    // (skill Mantis, módulo mantis-threat-model) rodado sobre este módulo. Com isto, o sign-up
    // passa a devolver `{ token: null }` (sem sessão) até o link de verificação ser confirmado —
    // ver `emailVerification` abaixo.
    //
    // `!env.ALLOW_DEV_AUTH_BYPASS` (não `true` incondicional): ALLOW_DEV_AUTH_BYPASS
    // (src/config/env.ts) já existe hoje só como trava de segurança — aborta o boot se vier
    // true com NODE_ENV=production — mas nenhum middleware de fato a lia até agora (achado real
    // rodando tests/load/k6-crm-authenticated.js contra este branch: o setup() do cenário de
    // carga faz signup real via HTTP, sem acesso a Prisma para confirmar e-mail direto no banco
    // como os testes de integração fazem, então ficaria travado em `token: null` para sempre).
    // ALLOW_DEV_AUTH_BYPASS já vem `true` em todo CI/homolog (ci.yml, playwright-ci.yml,
    // endpoint-latency-budget.yml, cd-homolog.yml) — não é uma flag nova, é a mesma que esses
    // workflows já setam há tempo antecipando exatamente este tipo de atalho de dev/CI. Nunca
    // pode ficar true em produção (trava já existente, abaixo em env.ts).
    requireEmailVerification: !env.ALLOW_DEV_AUTH_BYPASS,
    // SEC-006 (Sprint 01/Onda 13): sem isto, um reset de senha por e-mail (ex.: após a conta
    // ser comprometida, exatamente o cenário em que reset é usado) deixava sessões antigas —
    // em outros dispositivos/navegadores — válidas até expirarem naturalmente (7 dias). Um
    // atacante com uma sessão já aberta continuava com acesso mesmo depois da vítima trocar a
    // senha.
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }) => {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
      await AuditService.log({
        action: 'UPDATE',
        entity: 'User',
        entityId: user.id,
        organizationId: (user as any).organizationId ?? undefined,
        afterState: { event: 'PASSWORD_RESET_COMPLETED' },
      });
      logger.info({ userId: user.id }, 'Senha redefinida com sucesso. Bloqueios de login limpos.');
    },
    // Sem isto, POST /api/auth/request-password-reset responde "Reset password isn't enabled"
    // (ver node_modules/better-auth/dist/api/routes/password.mjs) — o endpoint só existe de
    // verdade quando um envio de e-mail é fornecido.
    sendResetPassword: async ({ user, url }) => {
      if (!authMailGate('password-reset', user.email)) return;
      try {
        await sendEmail({
          to: user.email,
          subject: 'Redefinição de senha — Birth Hub 360',
          text: [
            `Olá${user.name ? `, ${user.name}` : ''},`,
            '',
            'Recebemos uma solicitação para redefinir a senha da sua conta no Birth Hub 360.',
            '',
            `Clique no link abaixo para escolher uma nova senha (válido por 1 hora):`,
            url,
            '',
            'Se você não solicitou essa alteração, ignore este e-mail — sua senha atual continua válida.',
          ].join('\n'),
        });
      } catch (error: any) {
        if (error instanceof MailerNotConfiguredError) {
          // DEM-20261211-012 (c): em produção vira `error` (alerta), não mais `warn` silencioso.
          logAuthMailerMissing(
            process.env.NODE_ENV,
            logger,
            { userId: user.id, flow: 'password-reset' },
            'Reset de senha solicitado, mas SMTP não está configurado. Resposta neutra preservada contra enumeração.',
          );
          await AuditService.log({
            action: 'UPDATE',
            entity: 'User',
            entityId: user.id,
            organizationId: (user as any).organizationId ?? undefined,
            afterState: { event: 'PASSWORD_RESET_REQUESTED_MAILER_NOT_CONFIGURED' },
          });
          return;
        }
        logger.error(
          { userId: user.id, reason: 'RESET_EMAIL_FAILED' },
          'Falha ao enviar e-mail de redefinição de senha.',
        );
        throw new APIError('INTERNAL_SERVER_ERROR', {
          message: 'Falha ao enviar e-mail de redefinição.',
        });
      }
    },
  },
  emailVerification: {
    // FIX-AUTH-15-20261217 (Nera 96): validade do link explícita (1 hora, o
    // default vigente da lib — ver auth-policy.ts), sem depender de default.
    expiresIn: EMAIL_VERIFICATION_TOKEN_TTL_SECONDS,
    // Reenvia automaticamente ao tentar logar sem ter verificado ainda — evita que a pessoa
    // fique travada só porque perdeu/apagou o primeiro e-mail (sign-in.mjs do better-auth já
    // bloqueia a sessão com EMAIL_NOT_VERIFIED nesse caso; isto só cobre o reenvio).
    sendOnSignIn: true,
    // Sem isto, clicar no link de verificação confirmava o e-mail mas não abria sessão — a
    // pessoa precisaria digitar a senha de novo por nenhum motivo real.
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      if (!authMailGate('verification', user.email)) return;
      try {
        await sendEmail({
          to: user.email,
          subject: 'Confirme seu e-mail — Birth Hub 360',
          text: [
            `Olá${user.name ? `, ${user.name}` : ''},`,
            '',
            'Recebemos um cadastro no Birth Hub 360 com este e-mail.',
            '',
            `Clique no link abaixo para confirmar que este e-mail é seu e ativar a conta:`,
            url,
            '',
            'Se você não fez esse cadastro, ignore este e-mail — nenhuma conta será ativada.',
          ].join('\n'),
        });
      } catch (error: any) {
        // Diferente de sendResetPassword (abaixo): a conta JÁ foi criada em banco neste ponto do
        // fluxo de sign-up (ver sign-up.mjs do better-auth), então relançar aqui faria o cliente
        // ver "cadastro falhou" para uma conta que na verdade existe (só não verificada) — a
        // pessoa ficaria sem saber que já tem conta pendente. Loga e segue: o botão "reenviar
        // e-mail de verificação" (POST /api/auth/send-verification-email) continua disponível
        // depois, e `sendOnSignIn` acima tenta de novo na primeira tentativa de login.
        if (error instanceof MailerNotConfiguredError) {
          logAuthMailerMissing(
            process.env.NODE_ENV,
            logger,
            { userId: user.id, flow: 'email-verification' },
            'Verificação de e-mail solicitada, mas SMTP não está configurado.',
          );
          return;
        }
        logger.error(
          { userId: user.id, reason: 'VERIFICATION_EMAIL_FAILED' },
          'Falha ao enviar e-mail de verificação de cadastro.',
        );
      }
    },
  },
  socialProviders,
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ['google', 'microsoft'],
      allowDifferentEmails: false,
    },
  },
  plugins: [],
  hooks: {
    // Roda ANTES do better-auth verificar a senha — barra a tentativa (e evita o custo de
    // hashing) sem sequer chamar `password.verify` quando a conta já está bloqueada.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-in/email') return;
      const email = typeof ctx.body?.email === 'string' ? ctx.body.email.toLowerCase() : null;
      if (!email) return;

      // Pré-tenant: FORCE RLS em User exige bypass escopado (mesmo padrão do
      // change-password abaixo). Erro de infra vira resposta genérica documentada
      // (fail-closed, anti-enumeração) — nunca 500 vazio (ST101).
      let user: { lockedUntil: Date | null } | null;
      try {
        user = await runPreTenantIdentity(() =>
          prisma.user.findUnique({
            where: { email },
            select: { lockedUntil: true },
          }),
        );
      } catch (error) {
        logger.warn({ err: error }, 'sign-in: leitura de lockout indisponível');
        await hashPasswordArgon2id('login-lockout-dummy');
        throw new APIError(INVALID_LOGIN_ERROR_STATUS, invalidLoginErrorBody());
      }
      if (isAccountLocked(user?.lockedUntil)) {
        // Custo de hashing dummy, como o better-auth faz para conta inexistente:
        // sem isso a resposta de conta bloqueada seria mensuravelmente mais rápida
        // que a de senha errada/inexistente (oráculo de tempo de enumeração).
        await hashPasswordArgon2id('login-lockout-dummy');
        throw new APIError(INVALID_LOGIN_ERROR_STATUS, invalidLoginErrorBody());
      }
    }),
    // Roda DEPOIS do resultado (sucesso ou falha) já estar decidido — incrementa/zera o
    // contador. `ctx.context.returned` é a instância de APIError quando a tentativa falhou
    // (senha errada, usuário inexistente), ou a sessão/usuário criados quando teve sucesso —
    // mesmo mecanismo que `getEndpointResponse` do próprio better-auth usa internamente.
    after: createAuthMiddleware(async (ctx) => {
      // DEM-20261211-005: troca de senha bem-sucedida libera a flag mustChangePassword (único
      // caminho que a limpa — o campo é input:false). Roda com bypassRls escopado só nesta
      // atualização de auth (FORCE RLS em User) quando !isAPIError(ctx.context.returned).
      if (ctx.path === '/change-password') {
        const userId = ctx.context.session?.user?.id ?? ctx.context.newSession?.user?.id;
        if (userId && !isAPIError(ctx.context.returned)) {
          // C27 (Nera 96): revogar as outras sessões é imposto pelo servidor,
          // não pelo flag `revokeOtherSessions` do cliente — quem chamava a
          // API direto sem o flag trocava a senha (inclusive a temporária da
          // troca obrigatória) e deixava sessões anteriores vivas por até
          // 7 dias. Poupa só a sessão da troca (ou a nova emitida pela lib);
          // sem sessão identificável, revoga todas (fail-closed, novo login).
          // Revogação antes de limpar a flag: se ela falhar, a flag segue
          // ativa e o usuário continua no gate, podendo repetir a troca.
          const keepSessionId = resolveSessionIdToKeep(
            ctx.context.session,
            ctx.context.newSession,
          );
          await runPreTenantIdentity(async () => {
            await prisma.session.deleteMany({
              where: sessionRevocationWhere(userId, keepSessionId),
            });
            await prisma.user.update({
              where: { id: userId },
              data: { mustChangePassword: false },
            });
          });
        }
        return;
      }
      if (ctx.path !== '/sign-in/email') return;
      const email = typeof ctx.body?.email === 'string' ? ctx.body.email.toLowerCase() : null;
      if (!email) return;

      const returned = ctx.context.returned;
      const failed = isAPIError(returned);

      // Resultado já decidido: erro de infra aqui não pode virar 500 (ST101).
      // Bypass escopado pré-tenant como no before; falha só registra e retorna.
      let user: { id: string; failedLoginAttempts: number; lockedUntil: Date | null } | null;
      try {
        user = await runPreTenantIdentity(() =>
          prisma.user.findUnique({
            where: { email },
            select: { id: true, failedLoginAttempts: true, lockedUntil: true },
          }),
        );
      } catch (error) {
        logger.warn({ err: error }, 'sign-in: leitura pós-tentativa indisponível');
        return;
      }
      // Não revela se o e-mail existe (mesma resposta genérica de "Invalid email or
      // password" do better-auth já cobre isso) — sem usuário, não há o que atualizar.
      if (!user) return;

      // Tentativa contra conta já bloqueada (barrada no `before`): não reconta nem
      // empurra `lockedUntil`. A decisão relê o estado no banco, sem depender de
      // código/mensagem expostos ao cliente (FIX-AUTH-12).
      if (failed && !shouldCountFailedLoginAttempt({ failed, lockedUntil: user.lockedUntil })) {
        return;
      }

      // ST101 (Schemathesis #1330): updates do contador sob bypass pré-tenant
      // escopado, como as leituras; erro de infra só registra, nunca vira 500.
      try {
        if (failed) {
          const attempts = user.failedLoginAttempts + 1;
          const shouldLock = attempts >= MAX_FAILED_LOGIN_ATTEMPTS;
          await runPreTenantIdentity(() =>
            prisma.user.update({
              where: { id: user.id },
              data: {
                failedLoginAttempts: attempts,
                ...(shouldLock ? { lockedUntil: new Date(Date.now() + LOCKOUT_DURATION_MS) } : {}),
              },
            }),
          );
        } else if (user.failedLoginAttempts > 0) {
          await runPreTenantIdentity(() =>
            prisma.user.update({
              where: { id: user.id },
              data: { failedLoginAttempts: 0, lockedUntil: null },
            }),
          );
        }
      } catch (error) {
        logger.warn({ err: error }, 'sign-in: atualização do contador de lockout indisponível');
        return;
      }

      // DEM-20261211-012 (a): login bem-sucedido com hash scrypt legado migra para Argon2id.
      // Nunca lança (ver src/lib/auth/rehash-on-login.ts) — o login já foi aceito.
      if (!failed) {
        const outcome = await rehashLegacyPasswordOnLogin(
          { userId: user.id, password: ctx.body?.password },
          {
            findCredentialAccount: (userId) =>
              prisma.account.findFirst({
                where: { userId, providerId: 'credential' },
                select: { id: true, password: true },
              }),
            replacePasswordHash: async ({ accountId, expectedHash, newHash }) =>
              (
                await prisma.account.updateMany({
                  where: { id: accountId, password: expectedHash },
                  data: { password: newHash },
                })
              ).count,
            onError: (error) =>
              logger.warn(
                {
                  userId: user.id,
                  reason: 'PASSWORD_REHASH_FAILED',
                  // Só o nome: a mensagem de erro do Prisma pode ecoar os argumentos (hash).
                  errorName: error instanceof Error ? error.name : typeof error,
                },
                'Falha ao migrar hash de senha legado para Argon2id; login mantido.',
              ),
          },
        );
        if (outcome === 'rehashed') {
          logger.info({ userId: user.id }, 'Hash de senha legado (scrypt) migrado para Argon2id.');
        }
      }
    }),
  },
  // Hardening explícito em vez de depender apenas dos defaults da biblioteca
  // (que variam de comportamento conforme NODE_ENV — ver ADR sobre bypass de dev).
  // FIX-AUTH-15-20261217 (Nera 96): valores na política (auth-policy.ts),
  // incluindo freshAge, que antes era default da lib (24h). Teto absoluto de
  // sessão segue decisão Marcelo/produto.
  session: {
    expiresIn: SESSION_EXPIRES_IN_SECONDS,
    updateAge: SESSION_UPDATE_AGE_SECONDS,
    freshAge: SESSION_FRESH_AGE_SECONDS,
  },
  // FIX-AUTH-14-20261217 (Nera 96): rate limit da lib explícito, com os
  // valores que já vigoravam via default do better-auth 1.7.14 (enabled só
  // em produção, 100/10s por IP+caminho, storage em memória do processo,
  // regras especiais 3/10s credencial e 3/60s e-mail — ver auth-policy.ts).
  // Camada de rajada complementar: o teto sustentado por IP é o authLimiter
  // express (AUTH_RATE_LIMIT_MAX/15min, Redis quando disponível) e o teto
  // por conta é o lockout acima. customRules repetem as regras especiais
  // internas da lib para elas não mudarem numa troca de versão sem revisão;
  // '/sign-in/**' etc. replicam o startsWith interno (wildcard conferido na
  // lib instalada).
  rateLimit: {
    enabled: process.env.NODE_ENV === 'production',
    window: RATE_LIMIT_WINDOW_SECONDS,
    max: RATE_LIMIT_MAX,
    storage: RATE_LIMIT_STORAGE,
    customRules: {
      '/sign-in/**': {
        window: RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS,
        max: RATE_LIMIT_CREDENTIAL_MAX,
      },
      '/sign-up/**': {
        window: RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS,
        max: RATE_LIMIT_CREDENTIAL_MAX,
      },
      '/change-password': {
        window: RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS,
        max: RATE_LIMIT_CREDENTIAL_MAX,
      },
      '/change-email': {
        window: RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS,
        max: RATE_LIMIT_CREDENTIAL_MAX,
      },
      '/request-password-reset': {
        window: RATE_LIMIT_EMAIL_WINDOW_SECONDS,
        max: RATE_LIMIT_EMAIL_MAX,
      },
      '/send-verification-email': {
        window: RATE_LIMIT_EMAIL_WINDOW_SECONDS,
        max: RATE_LIMIT_EMAIL_MAX,
      },
      '/forget-password/**': {
        window: RATE_LIMIT_EMAIL_WINDOW_SECONDS,
        max: RATE_LIMIT_EMAIL_MAX,
      },
    },
  },
  advanced: {
    // POS3-96 (Onda 4): Secure é OBRIGATÓRIO em produção — ver src/lib/auth/cookie-security.ts.
    // Antes era fail-open: produção sem SECURE_COOKIES/BETTER_AUTH_URL-https emitia cookie de
    // sessão sem Secure e sem prefixo __Secure-.
    useSecureCookies: resolveSecureCookiesEnabled(),
    // POS3-96 (Onda 4): quando TRUST_PROXY=true (mesma flag que liga `app.set('trust proxy', 1)`
    // e a normalização de x-forwarded-for em src/bootstrap/security.ts), o Better Auth passa a
    // honrar x-forwarded-host/x-forwarded-proto para inferir a baseURL por request — correto
    // atrás de proxy reverso que termina TLS (nginx/ALB), onde o socket interno é http://.
    // Sem a flag, comportamento inalterado (não confia em headers forjáveis pelo cliente).
    trustedProxyHeaders: env.TRUST_PROXY,
    crossSubDomainCookies: {
      enabled: Boolean(process.env.COOKIE_DOMAIN),
      domain: process.env.COOKIE_DOMAIN,
    },
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: 'lax',
      secure: resolveSecureCookiesEnabled(),
    },
  },
  user: {
    // FIX-AUTH-11-20261216 (Nera 96): sem fluxo no produto, superfícies fechadas.
    changeEmail: { enabled: CHANGE_EMAIL_ENABLED },
    deleteUser: { enabled: DELETE_USER_ENABLED },
    additionalFields: {
      // input: false — sem isso, qualquer usuário autenticado podia chamar
      // authClient.updateUser({ role: 'ADMIN' }) e se auto-promover (o hook
      // databaseHooks.user.update.before só valida o e-mail, nunca o role).
      // Mudança de role passa a exigir uma ação administrativa fora do self-service
      // do usuário (hoje, direto no banco; ver POST /api/auth-extra/change-password
      // para o único outro campo administrado por fora do fluxo normal).
      role: {
        type: 'string',
        defaultValue: 'VISUALIZADOR',
        input: false,
      },
      organizationId: {
        type: 'string',
        required: false,
        input: false,
      },
      // DEM-20261211-005: input:false — o usuário NÃO limpa a própria flag via updateUser (antes,
      // era input:true e bastava um curl para pular a troca obrigatória). Só é zerada pelo hook
      // `after` de /change-password acima, depois de a senha realmente mudar.
      mustChangePassword: {
        type: 'boolean',
        defaultValue: false,
        input: false,
      },
      lockedUntil: {
        type: 'date',
        required: false,
        input: false,
      },
      failedLoginAttempts: {
        type: 'number',
        defaultValue: 0,
        input: false,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          // Temporariamente desabilitado para permitir cadastro administrativo
          // if (!isAuthorizedLoginEmail(user.email)) {
          //   throw new APIError('FORBIDDEN', {
          //     message: ACCESS_DENIED_MESSAGE,
          //   });
          // }

          // Create an organization if one isn't provided (during registration / Google OAuth)
          if (!user.organizationId) {
            // Nome da organização não carrega mais marca nenhuma — desde que o cadastro deixou
            // de ser restrito a e-mails @birthhub360.com.br/@birthhub360.com.br (ver access-policy.ts),
            // rotular toda organização nova como "... Birth Hub 360 Operações" ficaria simplesmente
            // errado para qualquer outra empresa que se cadastre.
            // O middleware de /api/auth (server.ts) já roda toda esta rota sob
            // bypass pré-tenant (runPreTenantIdentity) — sem tenant conhecido ainda,
            // o INSERT nesta Organization (e, logo em seguida, o de User) só passa pela
            // policy de RLS via esse bypass ou via app.current_tenant_id = id/organizationId.
            // Geramos o id aqui, antes do insert, e usamos ele mesmo como tenantId do
            // contexto (a organização "é dona de si mesma" nesse instante) — igual ao
            // padrão já usado em tests/helpers/integration-setup.ts pro seed de teste.
            // enterWith (em vez de run) de propósito: precisa continuar valendo depois que
            // este hook retornar, quando o adapter do better-auth insere a linha de `user`
            // com esse organizationId na sequência, dentro da mesma cadeia assíncrona.
            // IMPORTANTE: preserva o bypassRls do contexto atual — enterWith SUBSTITUI a
            // store inteira, então um `enterWith({ tenantId: orgId })` sem isso derrubava
            // silenciosamente o bypassRls:true do middleware pelo resto da requisição,
            // quebrando operações posteriores do better-auth nessa mesma cadeia assíncrona
            // que dependem dele (ex.: gravação em "verification", cuja policy de RLS só
            // libera INSERT com app.bypass_rls='on' — não tem o escape `WITH CHECK (true)`
            // que "session"/"account" têm).
            const orgId = randomUUID();
            const bypassRls = requestContext.getStore()?.bypassRls;
            requestContext.enterWith({ tenantId: orgId, bypassRls });
            const org = await prisma.organization.create({
              data: { id: orgId, name: `${user.name || 'Novo Usuário'} - Operações` },
            });

            // Inicializa módulos da organização no onboarding pendente (/setup)
            await prisma.setting.create({
              data: {
                organizationId: org.id,
                userId: null,
                key: 'organization.modules',
                value: {
                  enabledModules: ['hub'],
                  onboardingCompletedAt: null,
                  updatedByUserId: null,
                },
              },
            });

            // Quem cria uma organização NOVA vira ADMIN dela — sem isso, `role` cai no
            // default do schema (VISUALIZADOR, somente-leitura, ver additionalFields
            // abaixo) e essa pessoa fica travada para sempre: é a ÚNICA usuária da
            // organização, então não existe nenhum ADMIN capaz de promovê-la depois via
            // `team.routes.ts` (rota já corrigida para exigir `requireRole(['ADMIN'])`
            // em toda escrita — ver auditoria de autorização da Onda 1). Um convite para
            // uma organização JÁ existente (branch abaixo, `user.organizationId` já
            // presente) continua caindo no default/no papel que o convite atribuir —
            // isso aqui só cobre quem está fundando a organização agora.
            return {
              data: {
                ...user,
                organizationId: org.id,
                role: 'ADMIN', // Fundador de org sempre é ADMIN
              },
            };
          }
          return { data: user };
        },
      },
      update: {
        before: async (user) => {
          // Temporariamente desabilitado para permitir cadastro administrativo
          // if (user.email && !isAuthorizedLoginEmail(user.email)) {
          //   throw new APIError('FORBIDDEN', {
          //     message: ACCESS_DENIED_MESSAGE,
          //   });
          // }

          return { data: user };
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { email: true, lockedUntil: true },
          });

          if (isAccountLocked(user?.lockedUntil)) {
            // Mesmo corpo genérico do login por e-mail (FIX-AUTH-12): sessão não
            // nasce para conta bloqueada, sem revelar o bloqueio a quem chama.
            throw new APIError(INVALID_LOGIN_ERROR_STATUS, invalidLoginErrorBody());
          }

          // Temporariamente desabilitado para permitir cadastro administrativo
          // Se o usuário já existe e o email não é autorizado, bloqueia.
          // Se o usuário não existe no DB ainda (pode estar na transação de signup), permite.
          // if (user && !isAuthorizedLoginEmail(user.email)) {
          //   throw new APIError('FORBIDDEN', {
          //     message: ACCESS_DENIED_MESSAGE,
          //   });
          // }

          // No session-count limit is applied: the authorized account may
          // remain signed in on multiple browsers/devices simultaneously.
          return { data: session };
        },
      },
    },
  },
});
