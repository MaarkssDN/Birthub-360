import { logger } from '../logger.js';

/**
 * Resolve se os cookies de sessão do Better Auth devem carregar o atributo `Secure`
 * (e o prefixo `__Secure-` que o better-auth deriva de `useSecureCookies`).
 *
 * Fail-closed em produção (handoff 96→00 da Onda 3,
 * `.agents/handoffs/onda-3/96-para-00-cookie-secure-producao.md`): secure por
 * default — antes, o flag dependia de SECURE_COOKIES=true OU BETTER_AUTH_URL
 * https, e a validação de produção em env.ts só barra localhost/127.0.0.1, não
 * exige https. Um deploy de produção com BETTER_AUTH_URL=http://dominio-publico
 * passava no boot e emitia cookies de sessão SEM `Secure`. Em produção a única
 * forma de desligar é SECURE_COOKIES=false EXPLÍCITO — por isso lê-se
 * process.env cru aqui, não env.SECURE_COOKIES: o schema Zod colapsa "ausente" e
 * "false" no mesmo booleano (ver src/config/env.ts). Nesse caso logamos warning
 * porque sessões passam a viajar sem a proteção de canal cifrado.
 *
 * Fora de produção mantém a heurística anterior (SECURE_COOKIES=true ou
 * BETTER_AUTH_URL https) para não quebrar dev local em http://localhost;
 * SECURE_COOKIES=true continua forçando Secure em qualquer ambiente (ex.:
 * túnel https de dev tipo loca.lt).
 */
export function resolveSecureCookies(): boolean {
  if (process.env.SECURE_COOKIES === 'true') return true;
  if (process.env.NODE_ENV === 'production') {
    const secure = process.env.SECURE_COOKIES !== 'false';
    if (!secure) {
      logger.warn(
        'SECURE_COOKIES=false em produção: cookies de sessão serão emitidos SEM o atributo Secure. Use apenas em deploy interno http-only.',
      );
    }
    return secure;
  }
  return Boolean(process.env.BETTER_AUTH_URL?.startsWith('https://'));
}
