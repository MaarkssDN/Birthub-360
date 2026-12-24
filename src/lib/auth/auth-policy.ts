/**
 * FIX-AUTH-11-20261216 (Nera 96) — política de autenticação explícita.
 *
 * Estes valores viviam só nos defaults da biblioteca (Better Auth), que podem
 * mudar entre versões sem revisão nossa: tamanho de senha, validade do token
 * de reset (o e-mail promete "válido por 1 hora") e superfícies self-service
 * sem fluxo no produto (troca de e-mail e exclusão de conta pelo próprio
 * usuário — nenhum dos dois é usado pelo front; exclusão/anonimização passa
 * pela gestão de equipe/LGPD). Declarar aqui e consumir em src/lib/auth.ts
 * torna qualquer mudança uma decisão revisável.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const RESET_PASSWORD_TOKEN_TTL_SECONDS = 60 * 60; // 1 hora, como promete o e-mail
export const CHANGE_EMAIL_ENABLED = false;
export const DELETE_USER_ENABLED = false;

/**
 * FIX-AUTH-14-20261217 (Nera 96) — rate limit do Better Auth explícito.
 *
 * Sem declaração, valiam os defaults da lib (conferidos no better-auth
 * 1.7.14 instalado, dist/context/create-context.mjs e
 * dist/api/rate-limiter/index.mjs): enabled só em produção
 * (NODE_ENV === 'production'), janela base de 10s com teto de 100 por
 * IP+caminho, storage em memória do processo (sem secondaryStorage
 * configurado) e regras especiais internas — 3/10s em
 * /sign-in*, /sign-up*, /change-password e /change-email; 3/60s em
 * /request-password-reset, /send-verification-email e /forget-password*.
 * Os valores abaixo são exatamente esses defaults, declarados para uma
 * troca de versão da lib não mudar a proteção sem revisão.
 *
 * Relação entre as camadas (nenhuma substitui a outra):
 * - authLimiter express (src/bootstrap/rateLimiters.ts): camada primária
 *   por IP em /api/auth, AUTH_RATE_LIMIT_MAX (default 20) por 15min, só
 *   POST, store Redis quando disponível — é o teto sustentado.
 * - rate limit do Better Auth (aqui): rajada curta por IP+caminho dentro
 *   do handler de auth; em memória, ou seja, por processo — com várias
 *   réplicas o teto efetivo multiplica, por isso ele complementa e não
 *   substitui o authLimiter.
 * - lockout por conta (src/lib/auth.ts): 5 falhas/15min por conta,
 *   cobre credential stuffing distribuído por vários IPs.
 * Login legítimo não é afetado além do que já era: os tetos são os que
 * já vigoravam em produção via default.
 */
export const RATE_LIMIT_WINDOW_SECONDS = 10;
export const RATE_LIMIT_MAX = 100;
export const RATE_LIMIT_STORAGE = 'memory' as const;
/** Rajada de credencial: sign-in/sign-up/troca de senha e de e-mail. */
export const RATE_LIMIT_CREDENTIAL_WINDOW_SECONDS = 10;
export const RATE_LIMIT_CREDENTIAL_MAX = 3;
/** Rajada de e-mail: reset de senha e reenvio de verificação. */
export const RATE_LIMIT_EMAIL_WINDOW_SECONDS = 60;
export const RATE_LIMIT_EMAIL_MAX = 3;

/**
 * FIX-AUTH-15-20261217 (Nera 96) — sessão e verificação de e-mail explícitas.
 *
 * expiresIn/updateAge viviam hardcoded em src/lib/auth.ts, fora desta
 * política; a validade do link de verificação e o freshAge da sessão eram
 * defaults da lib. Defaults conferidos no better-auth 1.7.14 instalado:
 * - sessionConfig (dist/context/create-context.mjs:147-149):
 *   updateAge 86400, expiresIn 604800, freshAge 86400 — expiresIn e
 *   updateAge já eram declarados com esses mesmos valores (7 dias/24h);
 *   freshAge não era declarado, então valia 86400 (24h): operações
 *   sensíveis da lib (ex.: update-user sem senha, dist/api/routes/
 *   update-user.mjs:325-328) exigem sessão criada há menos de 24h.
 *   Declarar 86400 é neutro — a checagem só é pulada com freshAge 0.
 * - token de verificação (dist/api/routes/email-verification.mjs:14):
 *   createEmailVerificationToken com expiresIn default 3600 (1 hora);
 *   todos os chamadores passam options.emailVerification?.expiresIn,
 *   que não declarávamos — o link valia 1 hora por default da lib.
 * Os valores abaixo são exatamente os vigentes, sem mudar comportamento.
 * Teto absoluto de sessão (a renovação a cada updateAge pode estender a
 * sessão indefinidamente) e MFA seguem decisão Marcelo/produto, fora
 * desta política até lá.
 */
export const SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7; // 7 dias
export const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24; // renova a cada 24h de uso
export const SESSION_FRESH_AGE_SECONDS = 60 * 60 * 24; // sessão "fresca" por 24h
export const EMAIL_VERIFICATION_TOKEN_TTL_SECONDS = 60 * 60; // 1 hora
