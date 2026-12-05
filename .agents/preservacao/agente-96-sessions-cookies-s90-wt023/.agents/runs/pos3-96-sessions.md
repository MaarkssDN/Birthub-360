# Relatório — POS3-96-SESSIONS-COOKIES (Agente 96 — Nera)

**Data:** 2026-11-25 · **Branch:** `agente/96-sessions-cookies-s90` · **Worktree:** `squads/squad-90/wt-96-sessions` · **Base:** `1e1ecb76b`
**Escopo:** investigação + correção de falhas comprovadas em sessões/cookies dentro do ownership (`src/lib/auth/**`, `src/lib/auth.ts`, `src/lib/auth-client.ts`, `src/bootstrap/auth.ts`, `src/features/auth/**`).

---

## 1. Inventário de sessões e cookies

### Sessões de autenticação (produção real)
- **Better Auth** (`src/lib/auth.ts`) é o único emissor de sessão real. Sessões persistidas na tabela `Session` do Prisma (`prisma/schema.prisma:1713`, `@@map("session")`), com `token @unique`, `expiresAt`, `ipAddress`, `userAgent`. Tabelas irmãs: `Account` (1729), `Verification` (1749).
- Handler montado em `src/bootstrap/auth.ts` (`mountAuthHandler`, `/api/auth` via `toNodeHandler`), sob `requestContext.run({ bypassRls: true })` — necessário porque Session/User têm FORCE RLS e o tenant ainda não é conhecido no login.
- `authenticateToken` (`src/shared/middlewares/authenticateToken.ts:32`) resolve a sessão via `auth.api.getSession` com o mesmo bypass; nega com 401 sem sessão, 403 para conta bloqueada (`lockedUntil`), e-mail não autorizado ou ausência de `organizationId`. Role vem do banco (`input: false` em `additionalFields`), fallback fail-closed `UNVERIFIED_ROLE`.
- Config de sessão (`src/lib/auth.ts:290-293`): `expiresIn` 7 dias, `updateAge` 24h (renovação deslizante).

### SessionService in-memory (`src/lib/auth/session.service.ts`)
- Implementa RTR de refresh token + fingerprint de cliente (B-03), **inteiramente em memória** (`Map` por processo). O próprio cabeçalho do arquivo (linhas 9-13) documenta que **não está conectado a nenhuma rota de produção** — o login real é o Better Auth.
- **Prova de ausência de consumidores** (grep `session.service|SessionService|sessionService` em todo o repo, excluindo `node_modules`): os únicos imports de `src/lib/auth/session.service.ts` são os dois arquivos de teste:
  - `src/lib/auth/__tests__/session.service.unit.test.ts`
  - `tests/unit/lib/auth/sessionService.test.ts`
- Os demais matches (`roleplay-session.service`, `roleplaySession.service`, `voice-hub/services/sessionService.ts`) são domínios não relacionados (sessões de roleplay/chamadas, não sessões de auth). O `sessionService` do voice-hub opera sobre `sessionRepository` (sessões de atendimento), não sobre tokens de autenticação.
- **Conclusão:** SessionService está morto em produção. Não foi removido (regra da missão: evidência + proposta, não deleção unilateral) — ver handoff `96-para-00-sessionservice-morto-proposta.md`.

### Cookies emitidos
- Único emissor de cookie de sessão: Better Auth (`/api/auth/*` → `Set-Cookie`). Atributos configurados em `src/lib/auth.ts` (`advanced`):
  - `httpOnly: true` — correto, sempre.
  - `sameSite: 'lax'` — correto para auth baseada em cookie com callbacks OAuth top-level.
  - `secure`: **era condicional** — ver correção abaixo.
  - `Path`: default do better-auth (`/`).
  - `Max-Age`/`Expires`: derivados de `session.expiresIn` (7d).
- `crossSubDomainCookies` ativado só quando `COOKIE_DOMAIN` está definido — controlado pelo operador.
- Cookies legados `access_token`/`refresh_token`/`logged_in`: nenhum emissor atual encontrado em `src/`; `src/lib/voice-hub/controllers/auth.controller.ts` (`logoutHandler`) apenas os limpa por precaução no logout.
- Fora do ownership mas verificado: `src/lib/voice-hub/lib/cookies.ts` já usa `secure: NODE_ENV === 'production'` (correto); `src/features/prospecting/outbound/server/auth.ts` tem cookie HMAC próprio com tratamento de `Secure` documentado.

## 2. Correção aplicada — cookie `Secure` fail-closed em produção

**Falha comprovada (handoff Onda 3 `96-para-00-cookie-secure-producao.md`):** `useSecureCookies`/`defaultCookieAttributes.secure` dependiam de `SECURE_COOKIES === 'true' || BETTER_AUTH_URL.startsWith('https://')`. A validação de produção em `src/config/env.ts:408-454` barra `localhost`/`127.0.0.1` mas **não exige https** — `BETTER_AUTH_URL=http://app.birthhub360.com.br` passava no boot e emitia cookies de sessão sem `Secure`.

**Correção (dentro do ownership — `src/lib/auth.ts` agora é do 96 pela MATRIZ rev. 2026-11-24):**
- Novo módulo `src/lib/auth/secureCookies.ts` exportando `resolveSecureCookies()`:
  - `SECURE_COOKIES === 'true'` → `true` em qualquer ambiente (túnel https de dev).
  - `NODE_ENV === 'production'` → `true` por default; `false` somente com `SECURE_COOKIES=false` **explícito** (lê `process.env` cru porque o schema Zod colapsa "ausente"/"false" no mesmo booleano). Nesse caso loga `logger.warn`.
  - Demais ambientes → heurística anterior (`BETTER_AUTH_URL` https).
- `src/lib/auth.ts`: `useSecureCookies` e `defaultCookieAttributes.secure` passam a usar `resolveSecureCookies()` (mesma função → flags nunca divergem).

**Efeito:** produção não consegue mais subir emitindo cookie de sessão sem `Secure` por esquecimento de configuração. Nenhum atributo foi enfraquecido; `httpOnly`/`sameSite` intactos.

## 3. Proxy reverso

- `src/bootstrap/security.ts:76-109` (bootstrap, fora do ownership de escrita, já correto): `app.set('trust proxy', 1)` sob `TRUST_PROXY=true`, e middleware que normaliza `X-Forwarded-For` para o primeiro IP (convenção RFC 7239) porque o better-auth resolve IP por conta própria (`getIp` do `@better-auth/core`). Deploys documentados (`docs/deploy/AWS_HTTPS_SETUP.md`) usam `TRUST_PROXY=true` + `BETTER_AUTH_URL=https://...`.
- `useSecureCookies` é configuração estática (não depende de `X-Forwarded-Proto` por request): atrás de proxy com TLS terminado na borda e `BETTER_AUTH_URL` https, os cookies já saem `Secure` — comportamento correto. Com a correção, mesmo sem `BETTER_AUTH_URL` https o cookie sai `Secure` em produção.
- **Limitação:** `node_modules` do worktree é junction para `/c/Github/Birthub-360/node_modules`, que está **oco** (pacotes sem conteúdo — ex.: `better-auth/package.json` tem 0 bytes, sem `dist/`; sem `.bin/`). Não foi possível inspecionar o código do better-auth nem rodar `tsc`/`vitest`. Ver handoff de ambiente.

## 4. Encerramento de sessão — verificado, sem falha comprovada

- **Logout:** `authClient.signOut()` (`src/contexts/AuthContext.tsx:120`, `src/features/voice-hub/components/Sidebar.tsx:499`) e `auth.api.signOut` (`src/lib/voice-hub/controllers/auth.controller.ts:43`) — o better-auth remove a linha `Session` e expira o cookie. Logout é best-effort no voice-hub (nunca bloqueia resposta).
- **Revogação de outras sessões:** `DELETE /api/auth-extra/sessions/:id` e `POST /api/auth-extra/sessions/revoke-others` (`src/features/auth/routes/auth-extra.routes.ts:107-143`) — deleteMany com `userId` do token (sem IDOR), sessão atual protegida (400 orientando sign-out), respostas não expõem token.
- **Reset de senha:** `revokeSessionsOnPasswordReset: true` (`auth.ts:110`) + `onPasswordReset` zera `failedLoginAttempts`/`lockedUntil` e audita.
- **Troca de senha pelo usuário:** `ChangePasswordGate.tsx` chama `changePassword` com `revokeOtherSessions: true` (SEC-006).
- **Expiração:** `expiresIn` 7d + `updateAge` 24h; sessões expiradas falham em `getSession`. `Session.expiresAt` filtrado em `/sessions` (`expiresAt > now`).

## 5. Testes

- **Criado:** `src/lib/auth/__tests__/secureCookies.unit.test.ts` — 7 casos (positivo/negativo): prod fail-closed, opt-out explícito, SECURE_COOKIES=true forçando, dev https/http, dev com override.
- **Existentes (inalterados):** `src/lib/auth/__tests__/session.service.unit.test.ts`, `tests/unit/lib/auth/sessionService.test.ts`, `src/lib/auth/__tests__/authorization.unit.test.ts`, `src/lib/auth/__tests__/password-hash.unit.test.ts`.
- **NÃO EXECUTADOS — limitação de ambiente comprovada:** `node_modules` é symlink para `D:\Github\Birthub-360\node_modules`, que contém apenas esqueletos de diretórios (sem `package.json`/`dist` reais, sem `.bin/`). `npx vitest` baixa vitest do cache e falha (`ERR_MODULE_NOT_FOUND: vite`); `tsc`/`eslint` indisponíveis. `biome lint` (binário `@biomejs/cli-win32-x64/biome.exe`, único pacote com executável real) passou **limpo** nos 3 arquivos alterados/criados — parse e lint OK. Postgres :5434/Redis :6379 não foram tentados (irrelevantes para testes unitários destes arquivos). **Os testes de `secureCookies` e a suíte de auth devem ser rodados pelo gate de integração quando o node_modules for reinstalado.**

## 6. Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `src/lib/auth/secureCookies.ts` | **novo** — `resolveSecureCookies()` fail-closed em produção |
| `src/lib/auth.ts` | `useSecureCookies`/`defaultCookieAttributes.secure` usam `resolveSecureCookies()`; import adicionado |
| `src/lib/auth/__tests__/secureCookies.unit.test.ts` | **novo** — 7 testes unitários da flag Secure |

Nada removido. `SessionService` mantido (código morto comprovado, remoção proposta via handoff).

## 7. Handoffs emitidos

- `.agents/handoffs/onda-4/96-para-00-sessionservice-morto-proposta.md` — evidência + proposta sobre o SessionService morto.
- `.agents/handoffs/onda-4/96-para-98-env-better-auth-url-https.md` — defesa em profundidade opcional em `env.ts` (dono 98).
- `.agents/handoffs/onda-4/96-para-00-node-modules-junction-quebrado.md` — ambiente sem dependências instaladas; gates não puderam rodar.
