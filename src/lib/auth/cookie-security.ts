/**
 * POS3-96-SESSIONS-COOKIES (Onda 4, Agente 96 — Nera): decisão única do atributo `Secure`
 * dos cookies de sessão do Better Auth.
 *
 * Antes desta extração, `src/lib/auth.ts` calculava a mesma condição duas vezes
 * (`advanced.useSecureCookies` e `advanced.defaultCookieAttributes.secure`) a partir de
 * `SECURE_COOKIES === 'true' || BETTER_AUTH_URL?.startsWith('https://')` — fail-OPEN: em
 * produção sem essas duas variáveis, o cookie de sessão saía sem `Secure` e sem o prefixo
 * `__Secure-` (ver handoff onda-3 `96-para-00-cookie-secure-producao.md`).
 *
 * Regra agora (fail-closed):
 *  - `NODE_ENV=production` → `Secure` OBRIGATÓRIO, não configurável para baixo. Uma sessão
 *    transmitida sem `Secure` pode ser lida por qualquer hop HTTP no caminho; se o deploy
 *    for realmente servido em HTTP puro, o correto é terminar TLS na borda (o browser sempre
 *    vê HTTPS) — não emitir cookie de sessão em claro.
 *  - Fora de produção → `Secure` quando `SECURE_COOKIES=true` ou `BETTER_AUTH_URL` é https
 *    (dev local em HTTP continua funcionando).
 */
export function resolveSecureCookiesEnabled(
  source: { NODE_ENV?: string; SECURE_COOKIES?: string; BETTER_AUTH_URL?: string } = process.env,
): boolean {
  // FIX-AUTH-65: caixa/espaços não podem desligar o Secure. Valor de ambiente
  // copiado de painel/.env ("Production", " TRUE ", " HTTPS://...") é a mesma
  // intenção declarada — scheme de URL é case-insensitive por RFC — mas a
  // comparação exata tratava produção como dev e https como http, emitindo
  // cookie de sessão sem Secure justamente onde ele foi pedido. Normalizar
  // só para LIGAR: "false"/http continuam desligados fora de produção.
  // FIX-AUTH-77: fonte/campo malformados (config parcial/desserializada:
  // null, número, boolean, objeto) lançavam TypeError no boot. Sem provar
  // que é dev, fail-closed: Secure ligado. Ausente (undefined) e string
  // seguem exatamente como antes.
  if (!source || typeof source !== 'object') return true;
  const fields = [source.NODE_ENV, source.SECURE_COOKIES, source.BETTER_AUTH_URL];
  if (fields.some((value) => value !== undefined && typeof value !== 'string')) return true;
  const normalize = (value: string | undefined): string => value?.trim().toLowerCase() ?? '';
  if (normalize(source.NODE_ENV) === 'production') return true;
  return (
    normalize(source.SECURE_COOKIES) === 'true' ||
    normalize(source.BETTER_AUTH_URL).startsWith('https://')
  );
}
