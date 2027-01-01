# Autenticação — mapa de políticas

FIX-AUTH-21 (Nera 96, 17/12/2026). Este README é o mapa para quem opera ou
audita a autenticação: onde cada política vive e quais valores vigoram.
**Fonte de verdade é o código** — em divergência, vale o arquivo citado.
Nenhum valor aqui é segredo; segredos vivem só no ambiente (ver
`.env.example` na raiz).

Dono da pasta: Agente 96 (Nera), com `rbac/**` reservado ao Agente 97
(Rocco) — ver `AGENTS.md` desta pasta.

## Arquitetura em uma frase

Login/sessão real é o **Better Auth** configurado em `src/lib/auth.ts`
(sessões persistidas em banco via Prisma/PostgreSQL). Os módulos desta
pasta são as políticas e decisões puras que ele consome.
`session.service.ts` (refresh token rotation in-memory) **não** está
conectado a nenhuma rota de produção — não usar como store de sessão sem
persistir e compartilhar estado entre instâncias.

## Políticas e valores vigentes

Valores declarados em `auth-policy.ts` e consumidos em `src/lib/auth.ts`,
para uma troca de versão da lib não mudar a proteção sem revisão:

| Política                                         | Valor                                                                                                                                                             | Onde                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Senha                                            | 8–128 caracteres                                                                                                                                                  | `PASSWORD_MIN/MAX_LENGTH`                                 |
| Hash de senha                                    | Argon2id (m=19456 KiB, t=2, p=1, salt 16 B, chave 32 B); scrypt legado só verifica e migra no login                                                               | `password-hash.ts`, `rehash-on-login.ts`                  |
| Token de reset de senha                          | 1 hora (como promete o e-mail)                                                                                                                                    | `RESET_PASSWORD_TOKEN_TTL_SECONDS`                        |
| Link de verificação de e-mail                    | 1 hora; reenvio ao tentar logar; auto-login após verificar                                                                                                        | `EMAIL_VERIFICATION_TOKEN_TTL_SECONDS`, `src/lib/auth.ts` |
| Verificação de e-mail                            | Obrigatória, exceto com `ALLOW_DEV_AUTH_BYPASS` (proibido em produção, aborta o boot)                                                                             | `src/lib/auth.ts`, `src/config/env.ts`                    |
| Sessão                                           | Expira em 7 dias, renova a cada 24h de uso, "fresca" por 24h para operações sensíveis                                                                             | `SESSION_*_SECONDS`                                       |
| Troca de e-mail / exclusão de conta self-service | Desligadas (sem fluxo no produto)                                                                                                                                 | `CHANGE_EMAIL_ENABLED`, `DELETE_USER_ENABLED`             |
| Reset de senha                                   | Revoga todas as sessões e limpa o lockout                                                                                                                         | `revokeSessionsOnPasswordReset`, `onPasswordReset`        |
| Troca de senha (gate temporária e Settings)      | Revoga as outras sessões                                                                                                                                          | `ChangePasswordGate.tsx`, `Settings.tsx`                  |
| Sessões ativas                                   | Usuário lista/revoga as próprias em Settings, sem token exposto                                                                                                   | `auth-extra.routes.ts`, `ActiveSessionsPanel.tsx`         |
| Account linking social                           | Só Google/Microsoft, mesmo e-mail (`allowDifferentEmails: false`); provedor só habilita com ID **e** SECRET                                                       | `src/lib/auth.ts`                                         |
| Campos administrados                             | `role`, `organizationId`, `lockedUntil`, `failedLoginAttempts`, `mustChangePassword` com `input: false` (sem auto-promoção nem auto-limpeza da troca obrigatória) | `src/lib/auth.ts`, `must-change-password.ts`              |
| Papéis                                           | Hierarquia única ADMIN 100 > GESTOR 75 > CLOSER 50 > SDR 40 > VISUALIZADOR 10; desconhecido = nível 0                                                             | `authorization.ts`                                        |

## Camadas de defesa (nenhuma substitui a outra)

1. **Origens fail-closed** — `ALLOWED_ORIGINS` alimenta `trustedOrigins`,
   CORS com credentials e `csrfGuard` pela mesma validação
   (`src/config/network.ts`): match exato scheme+host+porta, sem
   wildcard/path/query/credencial; em produção só https (mais
   `chrome-extension://<id>` exata) e entrada inválida **falha o boot**.
   `BETTER_AUTH_URL`/`PUBLIC_BASE_URL` http em produção também falham o
   boot. Sem `ALLOWED_ORIGINS` em produção, o processo encerra.
2. **Rate limit por IP (primário)** — `authLimiter` express em
   `/api/auth`, só POST: `AUTH_RATE_LIMIT_MAX` (default 20) por 15 min,
   store Redis quando disponível (`src/bootstrap/rateLimiters.ts`).
3. **Rate limit do Better Auth (rajada)** — só em produção, 100/10s por
   IP+caminho, storage **em memória do processo** (com várias réplicas o
   teto efetivo multiplica); regras especiais 3/10s em
   sign-in/sign-up/change-password/change-email e 3/60s em
   reset/verificação (`auth-policy.ts`).
4. **Lockout por conta** — 5 falhas bloqueiam por 15 min
   (`MAX_FAILED_LOGIN_ATTEMPTS`/`LOCKOUT_DURATION_MS` em
   `src/lib/auth.ts`), cobrindo credential stuffing distribuído.
   Conta bloqueada responde **igual** a credencial inválida (401
   `INVALID_EMAIL_OR_PASSWORD`, com hashing dummy anti-oráculo de tempo)
   e tentativa durante o bloqueio não reconta nem empurra o prazo
   (`login-lockout.ts`).
5. **Cooldown de e-mail de auth** — 1 envio por fluxo+e-mail a cada 60s
   (verificação/reset), anti email-bombing (`cooldown.ts`). SMTP ausente
   não vaza na resposta; em produção vira alerta (`mailer-alert.ts`).
6. **Cookies** — `httpOnly`, `sameSite=lax` e `Secure` obrigatório em produção:
   `resolveSecureCookiesEnabled()` (`cookie-security.ts`)
   retorna `true` em `NODE_ENV=production` mesmo com
   `SECURE_COOKIES=false` — o override só vale fora de produção.
   `COOKIE_DOMAIN` preenchido compartilha a sessão entre subdomínios;
   vazio = host-only.

## Variáveis de ambiente relevantes

Documentadas com as regras que quebram o boot no `.env.example` da raiz:
`ALLOWED_ORIGINS`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` (obrigatória
em produção, mínimo 32 caracteres, placeholder aborta o boot),
`PUBLIC_BASE_URL`, `COOKIE_DOMAIN`, `SECURE_COOKIES`,
`GOOGLE_CLIENT_ID/SECRET`, `MICROSOFT_CLIENT_ID/SECRET`,
`ALLOW_DEV_AUTH_BYPASS`, `AUTH_RATE_LIMIT_MAX`, `TRUST_PROXY` (atrás de
proxy que termina TLS, o Better Auth honra `x-forwarded-host/proto`).

## Resíduos e decisões pendentes (declarados, não resolvidos aqui)

- **MFA/2FA não existe** (`plugins: []` em `src/lib/auth.ts`) e a sessão
  de 7 dias **não tem teto absoluto** (a renovação pode estendê-la
  indefinidamente) — decisão Marcelo/produto. Preparação do item 11
  (19/12/2026, "preparar e testar antes de ativar") em
  `mfa-session-cap-policy.ts`: política pura atrás de flags desligadas
  (`MFA_ENABLED`/`SESSION_ABSOLUTE_CAP_ENABLED` = `false`, nenhum fluxo
  importa ainda), papéis ADMIN/GESTOR e teto proposto de 30 dias
  (proposta não ativada). Ativação exige decisão posterior + plugin
  twoFactor/enrollment/migração/UI/enforcement — nada disso executado.
- **Storage compartilhado do rate limit da lib entre réplicas** — hoje em
  memória por processo; a camada primária por IP já usa Redis.
- **`mustChangePassword` (resolvido por `dh02` / `DEM-20261211-005`)** —
  `input: false` em `src/lib/auth.ts`, limpeza server-side no hook `after` de
  `/change-password` e gate `403 PASSWORD_CHANGE_REQUIRED` via
  `must-change-password.ts` em `authenticateToken.ts`.
- **API keys sem escopo** equivalem a acesso total na main; correção
  fail-closed em pilha separada aguardando G4/NYX, e `apiKeyAuth` não
  está montado em rota de produção (inventário OP-012).
- **Rotação do token de operador** (`operator-token-rotation.ts`): regra
  pura de dois tokens aceitos (atual + anterior temporário) pronta, mas a
  ligação no middleware/env/`/metrics` é handoff de outros donos.
- **Login outbound legado** em texto claro segue com o módulo fechado;
  só reabrir migrado para o Better Auth canônico.
- Sem endpoint de transferência de ownership; `OWNER` é enum legado
  divergente do RBAC canônico — decisão Marcelo/produto.

## Testes

FIX-AUTH-22 (Nera 96, 18/12/2026). Mapa dos unitários ao lado dos
módulos em `__tests__/` — 13 arquivos, 136 casos executados, um por módulo da pasta
(mais os hooks e a fiação de opções de `src/lib/auth.ts`,
FIX-AUTH-24/25).
A contagem é do código de teste na data acima; em divergência, vale o
arquivo citado. Contratos de env/rede/origens/`.env.example` e deste
README vivem em `tests/unit/config/`. Gate local da pasta em
`AGENTS.md`: `tsc`, lint, testes do domínio e build — sem registrar
sucesso sem executar.

| Arquivo de teste                       | Casos | Cobertura                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth-hooks.unit.test.ts`              | 12    | Hooks de `src/lib/auth.ts` via `auth.options` com Prisma/auditoria/mailer mockados: fundador cria org e vira ADMIN, convidado intacto, sessão não nasce p/ conta bloqueada (corpo genérico), reset limpa lockout e audita, assimetria de erro reset (propaga) × verificação (engole), lockout before/after (5ª falha bloqueia 15 min, sem recontagem, sucesso zera); sem HTTP/banco/Better Auth real                                                                                                                                                                                                                                                                                                                                                                   |
| `auth-options.unit.test.ts`            | 8     | Fiação de `auth.options` com ambiente controlado: verificação obrigatória × bypass de dev, senha 8–128/reset 1h/revoga sessões, sessão 7d/24h/24h, rate limit e regras de rajada, troca de e-mail/exclusão desligadas, campos administrados `input: false`, account linking só mesmo e-mail, provedor social só com ID+SECRET, origens confiáveis; sem HTTP/banco/Better Auth real                                                                                                                                                                                                                                                                                                                                                                                     |
| `auth-policy.unit.test.ts`             | 8     | Valores da política: senha 8–128, reset/verificação 1h, e-mail/exclusão fechados, rate limit base 100/10s em memória, rajada de credencial 3/10s, rajada de e-mail 3/60s, sessão 7 dias/24h/24h                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `authorization.unit.test.ts`           | 18    | RBAC canônico: exatamente os cinco papéis gravados, `hasRequiredRole` igual/maior/menor/desconhecido, lista exigida vazia/só desconhecida e chaves de protótipo/caixa baixa negando até ADMIN (FIX-AUTH-52), `isKnownRole` rejeitando papéis do sistema antigo, Comercial Inteligente só ADMIN/GESTOR, Copiloto IA piso SDR e mapeamento Bitrix piso GESTOR, hierarquia e listas imutáveis em runtime (FIX-AUTH-69), papel não-string sem coerção para nível (FIX-AUTH-71), lista exigida não-array negando sem lançar nem aceitar `map` forjado (FIX-AUTH-76), fail-closed                                                                                                                                                                                            |
| `cookie-security.unit.test.ts`         | 8     | `Secure` obrigatório em produção (inclusive com URL http), desligado em dev sem flag, ligado por flag/https, caixa/espaços não desligam o Secure (FIX-AUTH-65), fonte/campo malformado liga o Secure sem lançar (FIX-AUTH-77), e a fiação real em `auth.options.advanced`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `cooldown.unit.test.ts`                | 12    | Janela do cooldown (passa/barra/passa), chaves distintas independentes, limpeza oportunista (>10 mil chaves) preservando chave vigente, relógio para trás sem liberar a chave, gate de e-mail separando fluxo, normalizando o e-mail (caixa e espaços) e com janela padrão de 60s (FIX-AUTH-53), janela inválida (0/negativa/NaN/Infinity) rejeitada na construção sem desligar o cooldown (FIX-AUTH-55), relógio inválido (NaN/±Infinity) barrado sem registrar nem envenenar a chave (FIX-AUTH-56), teto de 100 mil chaves distintas negando chave nova sem expulsar vigente, com limpeza amortizada (FIX-AUTH-67), fluxo/e-mail malformados negados sem lançar nem registrar (FIX-AUTH-74), chave em branco/não-string negada sem registrar na classe (FIX-AUTH-79) |
| `login-lockout.unit.test.ts`           | 8     | Resposta de bloqueado idêntica à de credencial inválida e sem marcador, `isAccountLocked` só com `lockedUntil` futuro, não-recontagem durante o bloqueio, relógio/data inválidos (NaN/±Infinity) não desligam o bloqueio registrado (FIX-AUTH-57), `lockedUntil` fora da forma `Date` não lança nem aceita `getTime` forjado (FIX-AUTH-73), envelope/`failed` malformados não contam nem lançam (FIX-AUTH-86)                                                                                                                                                                                                                                                                                                                                                          |
| `mfa-session-cap-policy.unit.test.ts`  | 9     | Preparação item 11 (MFA ADMIN/GESTOR + teto absoluto): flags vigentes desligadas, papéis só ADMIN/GESTOR, teto proposto 30 dias, flag desligada preserva comportamento p/ todos os papéis/idades, flag ligada (config injetada) exige MFA só ADMIN/GESTOR e expira no teto (fronteira >=), teto configurável, data futura/inválida não expira                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `mailer-alert.unit.test.ts`            | 13    | Boot sem SMTP: erro em produção com código estável, aviso fora dela, espaços contam como ausente, caixa/espaços em `NODE_ENV` não rebaixam o alerta de produção (FIX-AUTH-66), configurado não loga nem vaza o valor, `NODE_ENV` malformado ou logger que lança não derruba boot nem resposta (FIX-AUTH-75), config/payload malformados não derrubam boot nem poluem o log (FIX-AUTH-84), `isMailerConfigured` em 4 entradas (`it.each`)                                                                                                                                                                                                                                                                                                                               |
| `operator-token-rotation.unit.test.ts` | 10    | Token atual/anterior na janela, sem janela recusa o antigo, errado/vazio recusa, fail-closed sem token atual, token só de espaços inutilizável em qualquer slot sem aparar token com espaços internos (FIX-AUTH-60), log só com slot/rota/IP, conjunto malformado negando sem lançar e logger que lança sem derrubar o acesso (FIX-AUTH-78)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `password-hash.unit.test.ts`           | 8     | Roundtrip Argon2id, salt aleatório, entradas inválidas sem lançar, parâmetros fora dos limites rejeitados sem computar, codificação PHC não-canônica do mesmo verificador rejeitada (FIX-AUTH-61), scrypt legado fora da forma canônica rejeitado sem computar (FIX-AUTH-64), senha vazia não gera nem verifica credencial e dado malformado nega sem lançar (FIX-AUTH-80)                                                                                                                                                                                                                                                                                                                                                                                             |
| `rehash-on-login.unit.test.ts`         | 9     | Migração scrypt→Argon2id no login, Argon2id vigente/mais forte intacto e Argon2id fraco migrado sem rebaixar o forte (FIX-AUTH-63), só-OAuth não toca, entrada inválida não consulta o banco, corrida e falha de banco sem derrubar o login, hash novo inválido/fraco não gravado e `onError` que lança sem derrubar o login (FIX-AUTH-72), entrada/deps/conta/contagem malformados sem lançar nem gravar (FIX-AUTH-82)                                                                                                                                                                                                                                                                                                                                                |
| `session.service.unit.test.ts`         | 13    | Refresh in-memory (não conectado a rota de produção): expirado, família revogada, fingerprint divergente sem consumir, reuso revoga a família, validação de entrada e do ttl da rotação sem consumir o token (FIX-AUTH-54), ttl finito astronômico que transborda `expiresAt` rejeitado sem consumir (FIX-AUTH-58), fingerprint sem ambiguidade de separador e sem sinal vazio universal (FIX-AUTH-59), reuso após o predecessor expirar com sucessor vivo revogando a família e sweep retendo a evidência (FIX-AUTH-62), revogar família desconhecida/em branco sem registrar revogação eterna (FIX-AUTH-68), logger que lança sem impedir revogação no reuso nem derrubar a sessão (FIX-AUTH-81), sweep de expirados                                                 |

Lacunas declaradas (não cobertas por esta pasta):

- `rbac/enforcer.ts` (Agente 97) não tem teste aqui; a cobertura dele
  vive em `tests/unit/lib/auth/rbacEnforcer.test.ts` e
  `tests/unit/security/rbac-single-middleware.test.ts`. FIX-AUTH-70:
  `organizationId` só de espaços ou não-string conta como tenant
  ausente (403) no `requireRole` canônico e no `enforceRole`, sem
  aparar tenant real; caso em
  `src/shared/middlewares/__tests__/requireRole.unit.test.ts`.
  FIX-AUTH-83: lista exigida malformada no `enforceRole` nega com o
  envelope 403 sem lançar (o `join` do envelope virava 500), e
  `userRole` não-string não entra no envelope; caso em
  `tests/unit/lib/auth/rbacEnforcer.test.ts`. FIX-AUTH-85: o resíduo
  declarado da 83 — papel malformado no `requireRole` canônico (objeto
  com `toString` que lança, `['ADMIN']`) também nega com o envelope 403
  sem lançar nem coagir, e o `sendForbidden` exportado só aceita lista
  de strings no envelope; caso em
  `src/shared/middlewares/__tests__/requireRole.unit.test.ts`.
- `src/lib/auth.ts` (configuração do Better Auth) é exercitado pela
  fiação de cookies, pelos hooks e pelas opções acima, sempre com
  mocks; boot ponta
  a ponta, login real contra banco, pipeline de middleware da lib e
  fluxos OAuth não têm teste nesta pasta.
- O painel de sessões em Settings é testado fora daqui
  (`tests/unit/features/settings/ActiveSessionsPanel.test.tsx`, 8 casos,
  FIX-AUTH-19/42: lista/atual sem botão, encerrar individual, revoke-others
  com confirmação, erro de carga com retry, falha individual, lista vazia,
  cancelar confirmação sem chamar a API e falha do revoke-others mantendo
  as sessões) e as
  rotas de sessões `auth-extra` têm unitário próprio fora daqui
  (`tests/unit/features/auth/auth-extra-sessions.test.ts`, 12 casos,
  FIX-AUTH-23/47: listagem sem token, posse no filtro, 409 na sessão
  atual e sem sessão identificável, falha ao identificar a atual sem
  listar/apagar nada — fail-closed — e erro do banco sem sucesso nem
  contagem falsos); autenticação/tenant reais do mount não são
  exercitados nesse unitário. O portão `authenticateToken` tem
  unitário próprio fora daqui
  (`src/shared/middlewares/__tests__/authenticateToken.unit.test.ts`,
  15 casos: 401 sem sessão/erro sem eco interno, 403 bloqueado/e-mail
  inválido/sem organização, `req.user` e contexto bypassRls→tenant,
  fallback `UNVERIFIED`, `lockedUntil` malformado negando fail-closed
  reusando o `isAccountLocked` canônico — FIX-AUTH-87,
  `organizationId` só de espaços/não-string negando no próprio portão
  com a semântica da FIX-AUTH-70 — FIX-AUTH-88, `role` malformado
  caindo no `UNVERIFIED` em `req.user` e no contexto, sem coerção
  a jusante — FIX-AUTH-89, `id` em branco/não-string negando com o
  mesmo 401 genérico, sem propagar identidade malformada para
  `req.user`/contexto — FIX-AUTH-90, e-mail válido gravado em
  `req.user` na forma canônica normalizada — FIX-AUTH-91, logger que
  lança no catch sem impedir o 401 genérico — FIX-AUTH-92), com
  `getSession` mockado — sem Better Auth
  real nem banco/RLS. A fiação dos rate limiters de borda
  (`authLimiter` em `/api/auth`: janela/cota do ambiente, skip só de
  GET, ordem `authenticateToken` → limiter, store Redis × memória) tem
  unitário próprio fora daqui
  (`src/bootstrap/__tests__/rateLimiters.unit.test.ts`, 6 casos,
  FIX-AUTH-27), com lib/Redis/ambiente mockados — fixa a configuração
  montada, não a contagem da lib nem Redis real. O mapeamento da sessão
  para `currentUser`/permissões/gates da UI (`AuthContext`) tem
  unitário próprio fora daqui
  (`src/contexts/__tests__/AuthContext.sessionMapping.unit.test.tsx`,
  9 casos, FIX-AUTH-28: sem sessão, ADMIN/GESTOR/CLOSER/SDR/
  VISUALIZADOR fiéis, papel legado/ausente fail-closed), com
  `useSession` mockado — sem Better Auth real nem cookie/banco. O logout
  do mesmo provider (expurgo da fila offline antes do redirect com timeout
  de 3s, falha do `signOut` sem travar purge/redirect, CacheStorage apagado
  e purge de credenciais legadas best-effort) tem unitário próprio fora
  daqui (`src/contexts/__tests__/AuthContext.logoutOfflinePurge.test.tsx`,
  6 casos, EXP-03/FIX-AUTH-45), com `authClient`/fila/storage mockados —
  sem sessão real nem IndexedDB. A fiação
  do cliente de auth (`src/lib/auth-client.ts`: `VITE_API_URL` vence a
  origem da página, sem ela vale a origem, fora do navegador
  `http://localhost:3000`, plugin `inferAdditionalFields`) tem unitário
  próprio fora daqui (`src/lib/__tests__/auth-client.unit.test.ts`,
  4 casos, FIX-AUTH-29), com `createAuthClient` mockado — fixa a
  configuração montada, não o comportamento da lib nem HTTP/cookie
  reais. A rota de e-mail de boas-vindas
  (`POST /api/auth-extra/welcome-email`: destinatário sempre o e-mail da
  sessão, cooldown de 24h por usuário, falha de SMTP best-effort sem
  vazar) tem unitário próprio fora daqui
  (`tests/unit/features/auth/auth-extra-welcome-email.test.ts`, 5 casos,
  FIX-AUTH-30), com mailer mockado — sem SMTP real nem autenticação do
  mount. A guarda de concessão por módulo
  (`RequireModuleAccess`, rota top-level de Social Selling: carregando
  não renderiza, concedido renderiza, outro módulo/sem concessão/falha
  de rede bloqueiam fail-closed nomeando o módulo) tem unitário próprio
  fora daqui (`tests/unit/components/layout/RequireModuleAccess.test.tsx`,
  5 casos, FIX-AUTH-31), com `moduleAccessApi.me` mockado e hook real —
  sem backend de concessão nem HTTP real. A guarda de onboarding
  (`OnboardingGate`, envolve todo o `AppLayout`: carregando não renderiza,
  ADMIN com onboarding pendente é forçado a `/setup` sem loop já-no-setup,
  não-ADMIN e sem pendência passam) tem unitário próprio fora daqui
  (`tests/unit/components/layout/OnboardingGate.test.tsx`, 5 casos,
  FIX-AUTH-32), com `useAuth`/`useOrganizationModules` mockados — sem
  sessão real, hook de módulos nem backend. O hook de concessão
  (`useModuleAccess`/`useHasModuleAccess`: carregando/falha fail-closed,
  fallback só durante o carregamento, dedupe da requisição em voo, cache
  inclusive de concessão vazia e invalidação refletindo revogação) tem
  unitário próprio fora daqui
  (`tests/unit/hooks/useModuleAccess.test.tsx`, 6 casos, FIX-AUTH-33),
  com `moduleAccessApi.me` mockado — sem backend de concessão nem HTTP
  real. O hook de módulos da organização
  (`useOrganizationModules`: pendência só com `configured &&
  !onboardingCompleted`, org sem save com todos ativos, fail-open
  documentado em loading/erro com `error` traduzido exposto, dedupe/cache
  em memória, `reload` refletindo desativação e
  `setOrganizationModulesCache` atualizando quem está montado) tem
  unitário próprio fora daqui
  (`tests/unit/hooks/useOrganizationModules.test.tsx`, 8 casos,
  FIX-AUTH-34), com `api.get` mockado — sem backend de módulos nem HTTP
  real. A guarda de rota autenticada
  (`ProtectedRoute`, envolve as rotas protegidas do `App.tsx`: sessão
  carregando não renderiza nem redireciona, sem usuário vai ao `/login`
  guardando a rota de origem, conteúdo segurado até a checagem do
  fechamento diário e bloqueado com fechamento pendente) tem unitário
  próprio fora daqui
  (`tests/unit/components/layout/ProtectedRoute.test.tsx`, 7 casos,
  FIX-AUTH-35/38), com `useAuth`/`useDailyClosingGate` mockados — sem
  sessão real, Better Auth nem backend; o ramo de senha temporária
  (`mustChangePassword`: gate de troca bloqueia e precede o fechamento
  diário) é exercitado desde a FIX-AUTH-38. O gate de troca de senha
  temporária (`ChangePasswordGate`: validação local mínimo 8/confirmação
  sem chamar a API, erro da troca sem limpar o gate, sucesso revogando
  as outras sessões e limpando `mustChangePassword` antes do
  welcome-email best-effort) tem unitário próprio fora daqui
  (`tests/unit/features/auth/ChangePasswordGate.test.tsx`, 5 casos,
  FIX-AUTH-39), com `authClient`/`fetch` mockados — sem Better Auth
  real, cookie nem backend. O provider do fechamento diário
  (`DailyClosingProvider`, envolve todo o app autenticado e alimenta a
  `ProtectedRoute`: sem usuário não checa, uma checagem por usuário,
  fail-open documentado em falha de rede, reset no logout e
  `markResolved` sem round-trip) tem unitário próprio fora daqui
  (`src/contexts/__tests__/DailyClosingContext.unit.test.tsx`, 7 casos,
  FIX-AUTH-36), com `useAuth`/API de fechamento mockados — sem sessão
  real nem backend do fechamento. O hook vivo da rota `/login`
  (`useLanding360Auth`: validação local de e-mail/senha/cadastro,
  signin com `rememberMe`/`callbackURL` e navegação só no sucesso,
  signup/forgot com destinos exatos, SSO só após o discover aprovar e
  erro OAuth da query traduzido) tem unitário próprio fora daqui
  (`tests/unit/hooks/useLanding360Auth.test.tsx`, 14 casos,
  FIX-AUTH-37/48: inclusive cadastro/reset recusados sem `message` com
  fallback sem confirmar sucesso, exceção do signIn sem navegar nem
  travar o submitting, SSO sem domínio barrado sem discover e falha de
  rede no discover sem chamar o provedor), com `authClient`/`fetch`
  mockados — sem Better Auth
  real, cookie, backend nem provedor OAuth. O modal de login social
  (`GoogleLoginModal`: fechado não renderiza, carteira escolhida
  persistida em `selectedBrand` antes do redirect, login Google com
  `callbackURL: /app`, falha ao iniciar volta ao botão e registra o
  erro, fechar sem iniciar login) tem unitário próprio fora daqui
  (`tests/unit/features/auth/GoogleLoginModal.test.tsx`, 5 casos,
  FIX-AUTH-40), com `authClient` mockado — sem Better Auth real,
  provedor Google nem redirect. A tela de redefinição de senha
  (`ResetPasswordScreen`, rota `/reset-password` do link de e-mail:
  sem token ou com `error` mostra link inválido, senhas divergentes não
  chamam a API, sucesso navega ao login, erro da API exibido com
  fallback genérico sem mensagem, submit desabilitado em andamento e
  escala de força Fraca/Razoável/Segura/Forte) tem unitário próprio fora
  daqui (`tests/unit/features/auth/ResetPasswordScreen.test.tsx`,
  10 casos, FIX-AUTH-41), com `authClient`/tema/marca mockados — sem
  Better Auth real, e-mail nem backend. A guarda de módulo ativado da
  organização (`RequireProductModule`: carregando não renderiza, módulo
  ativo/alwaysActive renderiza, desativado bloqueia mesmo com outro ativo,
  org sem save e falha da API seguem o fail-open documentado do hook) tem
  unitário próprio fora daqui
  (`tests/unit/components/layout/RequireProductModule.test.tsx`, 6 casos,
  FIX-AUTH-43), com hook real e `api.get` mockado — sem backend de módulos
  nem HTTP real. A guarda de papel por rota
  (`RequireRole`, ex.: `/app/team` só ADMIN: hierarquia vale — ADMIN satisfaz
  exigência GESTOR, um nível abaixo bloqueia, papel desconhecido/UNVERIFIED
  bloqueia fail-closed e múltiplos papéis valem pelo menor nível nomeando
  todos na mensagem) tem unitário próprio fora daqui
  (`tests/unit/components/layout/RequireRole.test.tsx`, 7 casos,
  FIX-AUTH-44), com `useAuth` mockado e `hasRequiredRole` real — sem sessão
  real nem backend. A aba Perfil de Settings
  (troca de senha voluntária revogando as outras sessões, validação
  senha-atual/mínimo/confirmação, erro do backend e falha de comunicação
  com fallback sem mensagem preservando os campos; perfil via
  `updateUser` sem apagar avatar por acidente) tem unitário próprio fora
  daqui (`tests/unit/features/settings/Settings.profile.test.tsx`,
  13 casos, FIX-AUTH-18/46), com `authClient` mockado — sem Better Auth
  real, cookie nem backend. A trava de operador de
  plataforma (`requirePlatformOperator`, superfícies de infraestrutura
  como BullBoard/`/metrics`, separada do RBAC de tenant: sem token
  configurado nega fail-closed, query param ignorado, header errado tem
  precedência sobre cookie correto, header vazio/array cai para o cookie
  e o parse do cookie cru tolera outros cookies, parte sem `=`, valor
  com `=` e percent-encoding malformado sem lançar, headers
  ausentes/não-objeto e candidato não-string negam sem lançar, token
  configurado só de espaços é não configurado e cookie de conveniência
  que lança não bloqueia operador válido — FIX-AUTH-99) tem unitário
  próprio fora daqui
  (`tests/unit/shared/middlewares/requirePlatformOperator.test.ts`,
  19 casos, FIX-AUTH-49/99), com `env` mockado — sem HTTP real nem cookie
  de navegador. A proteção CSRF por Origin/Referer
  (`csrfGuard`, camada 1 acima: métodos seguros livres, mutação com
  cookie exige Origin/Referer da allowlist, Bearer sem cookie dispensa,
  só os caminhos exatos de webhook escapam — query/subcaminho previsto
  sim, segmento de conector ausente ou extra não —, loopback/faixas
  privadas só fora de produção e contexto malformado — headers/
  originalUrl ausentes ou fora da forma, authorization/Origin/Referer
  em array — nega 403 sem lançar nem liberar por coerção —
  FIX-AUTH-100) tem unitário próprio fora daqui
  (`tests/unit/shared/security/csrfGuard.test.ts`, 16 casos,
  FIX-AUTH-16/50/100), com `env` mockado — sem HTTP real nem navegador. A
  guarda de tenant das rotas (`requireTenant`, monta `req.db` com o
  client do tenant da sessão: sem usuário ou com `organizationId`
  ausente/vazio responde 403 sem montar db, `organizationId` só de
  espaços/não-string também responde 403 sem montar db, com a semântica
  das FIX-AUTH-70/88 — FIX-AUTH-93, falha ao montar o client
  responde 500 genérico sem vazar o erro e logger que lança não
  impede o 403 nem o 500 — FIX-AUTH-94) tem unitário próprio fora
  daqui (`src/shared/middlewares/__tests__/authorization.unit.test.ts`,
  8 casos, FIX-AUTH-51/93/94), com `getTenantPrisma`/logger mockados — sem
  Prisma/RLS reais nem HTTP. A guarda de posse de lead
  (`requireLeadOwnership`, CLOSER/SDR só edita o que capturou: sem
  usuário ou com papel não-string/em branco/`UNVERIFIED` responde 403
  sem consultar o banco, em vez de liberar como gestão ou lançar —
  FIX-AUTH-95, e `id`/`organizationId` em branco/não-string do
  CLOSER/SDR também responde 403 sem consultar o banco, sem casar
  identidade em branco com `owner`/nome legado em branco —
  FIX-AUTH-96, e só ADMIN/GESTOR exatos liberam sem restrição:
  VISUALIZADOR, papel desconhecido e variantes de caixa/espaços
  respondem 403 sem consultar o banco, em vez de passar como gestão —
  FIX-AUTH-97, e id do lead malformado responde 404 sem consultar o
  banco e falha do banco responde 500 genérico sem vazar o erro nem
  liberar a rota — FIX-AUTH-98) tem unitário próprio fora daqui
  (`src/shared/middlewares/__tests__/requireLeadOwnership.unit.test.ts`,
  5 casos), com prisma mockado — sem banco nem HTTP reais. O rate
  limiter por tenant (`tenantRateLimiter`, chave tenant/IP+rota:
  opção inválida — `windowMs` não positivo/não finito, `max` não
  inteiro positivo, `statusCode` fora de 400–599 ou `message` em
  branco/não-string — falha na construção em vez de nunca barrar, e
  mutar o objeto de opções depois não desliga a trava —
  FIX-AUTH-101, e cada opção é lida uma única vez, getter nas
  opções não troca o valor conferido pelo que desliga a trava na
  cópia — FIX-AUTH-124, e a chave do bucket é tupla JSON sem
  ambiguidade de separador: tenant/IP com `:` na chave não compartilha
  bucket com outro tenant/rota nem esgota o limite dele —
  FIX-AUTH-125, e `windowMs`/`max` fora do inteiro seguro falham na
  construção: janela fracionária sub-ms renovava o bucket a cada
  requisição e o teto nunca era atingido, valor inseguro congelava
  o bucket ou a contagem — FIX-AUTH-126, e grafias distintas do
  mesmo IP (mapeado `::ffff:` × IPv4, IPv6 maiúsculo/expandido, zone
  id) caem na forma canônica e compartilham o bucket em vez de
  multiplicar o limite — FIX-AUTH-127, inclusive IPv4 embutido no
  IPv6 fora da forma curta `::ffff:` (mapeado expandido, compatível
  e embutido genérico viram os dois grupos hex finais antes da
  expansão) — FIX-AUTH-128, e grafias da mesma rota (caixa, barra
  final, percent-encoding unreserved, que o roteamento padrão do
  Express casa no mesmo handler) caem na forma canônica e
  compartilham o bucket em vez de multiplicar o limite —
  FIX-AUTH-129, e IP com porta/colchetes de proxy que anexa a porta
  ao X-Forwarded-For (`127.0.0.1:8080`, `[::ffff:127.0.0.1]:8080`)
  descarta a porta válida antes da canonização, em vez de cada porta
  efêmera ganhar bucket próprio — FIX-AUTH-130, e chave de bucket
  acima de 512 caracteres (caminho/tenant/IP longos) é guardada como
  hash SHA-256 da tupla, para o teto de buckets também limitar os
  bytes de cada chave — FIX-AUTH-131, e IPv4 entre colchetes com
  porta (`[127.0.0.1]:8080`) também descarta a porta e canoniza,
  em vez de ganhar bucket próprio do mesmo cliente — FIX-AUTH-132,
  e formas numéricas do IPv4 (inteiro único `2130706433`, curta
  `127.1`, hex `0x7f000001`, inclusive com porta/colchetes) também
  canonizam para a forma pontilhada em vez de ganhar bucket próprio
  do mesmo cliente — FIX-AUTH-133, e parte hex pontilhada do IPv4
  (`0x7f.0.0.1`, `0x7f.1`, inclusive com porta/colchetes) também
  canoniza para a forma pontilhada — FIX-AUTH-134, e parte octal
  do IPv4 (`0177.0.0.1`, `0177.1`, inteiro único `017700000001`,
  inclusive com porta/colchetes e embutido no IPv6) também canoniza
  para a forma pontilhada, com `08`/`019` inválido em bucket próprio
  — FIX-AUTH-135, e ponto final único do IPv4 (`127.0.0.1.`,
  `127.1.`, inclusive com porta/colchetes) também canoniza para a
  forma pontilhada, com ponto duplo/inválido em bucket próprio —
  FIX-AUTH-136, e buckets
  distintos têm
  teto: chave nova no teto é
  negada sem registrar nem expulsar vigente, com limpeza amortizada
  dos expirados — FIX-AUTH-102) tem unitário próprio fora daqui
  (`tests/unit/shared/apiHardening.test.ts`, 91 casos), sem HTTP
  real. A sanitização de entrada (`sanitizeRequest`, NUL/surrogate
  solto em chave/valor de body/query/**params** responde 400 sem
  chegar ao handler/Prisma, e `originalUrl`/`url` fora de string
  também responde 400 sem lançar — FIX-AUTH-105, e o resultado da
  sanitização é conferido na requisição: query congelada/
  não-configurável, req congelado ou setter que ignora a atribuição
  não deixam chave proibida seguir com sucesso, divergência responde
  400 fail-closed — FIX-AUTH-117, e a sanitização in-place da query
  apaga e confere também chaves não-enumeráveis e Symbol, que
  sobreviviam à limpeza só de enumeráveis — FIX-AUTH-118, e o objeto
  sanitizado é reconferido antes de entrar na requisição: getter que
  devolve texto limpo na varredura e surrogate solto na sanitização
  (TOCTOU) responde 400 em body/query/params — FIX-AUTH-119, e
  segmento atrás de getter em `req` (o `req.query` getter-only do
  Express 5 devolve objeto novo a cada leitura) recebe o sanitizado
  como propriedade própria, senão o handler relia o getter com a
  chave proibida; getter não-configurável responde 400 —
  FIX-AUTH-120, e a instalabilidade de todos os segmentos é
  conferida antes de mutar qualquer um, falha de instalação em
  segmento posterior não deixa body já sanitizado, query já
  esvaziada nem o default `{}` na requisição — FIX-AUTH-123) tem
  unitário no
  mesmo arquivo, sem HTTP real. A validação de requisição
  (`validateRequest`, configuração vazia/com chave desconhecida ou
  segmento não-Zod falha na construção em vez de passar sem validar
  nada — FIX-AUTH-106, e todos os segmentos são validados antes de
  mutar a requisição, sem params/query coagidos quando um segmento
  posterior falha — FIX-AUTH-107, e configuração só com segmentos
  `undefined`, sem nenhum definido, também falha na construção —
  FIX-AUTH-108, e os segmentos conferidos são congelados na
  construção, mutar a config depois não desliga nem troca a
  validação — FIX-AUTH-109, e schema forjado com funções
  `parseAsync`/`safeParse` também falha na construção, só instância
  real de `ZodType` valida — FIX-AUTH-110, e cada segmento é lido uma
  única vez e o snapshot lido é o conferido, getter na config não
  troca o schema entre conferência e uso — FIX-AUTH-111, e o
  `parseAsync` é capturado na construção, monkey-patch
  posterior no schema não desliga a validação — FIX-AUTH-112, e o
  parser é capturado pelo getter do protótipo do Zod, ignorando
  `parseAsync` próprio na instância antes da construção, inclusive
  função permissiva chamada `_parseAsync` e bindada com o mesmo nome
  do bound legítimo — FIX-AUTH-113/114, e a identidade de
  def/shape/checks do schema é registrada na construção e conferida a
  cada requisição, trocar o grafo depois nega fail-closed em vez de
  validar com schema nunca conferido — FIX-AUTH-115, e o conjunto de
  chaves/comprimento de arrays também é conferido, acrescentar campo
  novo ao shape, chave nova ao def ou item novo a checks após a
  construção nega fail-closed em vez de deixar campo nunca conferido
  entrar no body validado — FIX-AUTH-116, e segmento atrás de
  accessor em `req` (o `req.query` getter-only do Express 5 devolve
  objeto novo a cada leitura) recebe o validado como propriedade
  própria conferida, senão o fallback in-place mutava objetos
  efêmeros e o handler relia o valor cru sem coerção nem strip;
  instalação impossível nega fail-closed — FIX-AUTH-121, e a
  instalabilidade de todos os segmentos é conferida antes de
  instalar qualquer um, falha de instalação em segmento posterior
  não deixa os anteriores coagidos na requisição — FIX-AUTH-122) tem
  unitário próprio fora daqui
  (`tests/unit/shared/middlewares/validateRequest.test.ts`, 42 casos),
  sem HTTP real. A deduplicação por `X-Idempotency-Key`
  (`idempotencyKeyMiddleware`, namespace por organização: a chave do
  store é tupla sem ambiguidade — pares org/key que concatenados
  colidiriam não compartilham registro nem replay entre tenants, e
  `organizationId` em branco/não-string não deduplica em vez de cair
  num namespace compartilhado/coagido — FIX-AUTH-103, e resposta 2xx
  via `res.send`/`res.sendStatus` (DELETE de lead/note responde 204
  `send()`) também gasta a key e faz replay com status/corpo/
  content-type, em vez de só `res.json` capturar e o retry reexecutar
  a mutação — FIX-AUTH-137, e `res.end` direto também captura, com
  chunks de `res.write` acumulados até 1 MiB para o replay não sair
  truncado; stream acima do teto não é capturado — FIX-AUTH-138, e
  headers definidos pelo handler, ex.: `Location` de um 201, são
  capturados e devolvidos no replay, exceto `set-cookie`,
  `content-length` e hop-by-hop, que nunca são replayados —
  FIX-AUTH-139, e o corpo é snapshot na captura e cópia nova a cada
  replay, para mutação posterior do objeto não alterar a resposta
  original — FIX-AUTH-140, e a primeira execução reserva a key em
  voo, concorrente com a mesma key recebe 409 em execução/conflito em
  vez de executar a mutação em paralelo antes de a resposta 2xx
  cachear — FIX-AUTH-141, e reservas em voo expiradas são varridas
  mesmo sem a mesma key voltar, com teto fail-closed do mapa em voo
  em vez de acumular keys distintas de handlers travados sem limite
  — FIX-AUTH-142, e corpo de resposta acima de 1 MiB via
  `res.json`/`res.send` não é cacheado nem gasta a key, em vez de
  encher o store de até 10.000 entradas com respostas grandes sem
  teto — FIX-AUTH-143, e orçamento agregado de 64 MiB no store
  (corpo + headers) despejando as entradas mais antigas, em vez de
  10.000 entradas de 1 MiB somarem ~10 GiB no processo —
  FIX-AUTH-144, e segunda montagem do middleware na mesma
  requisição — montado em `/api/leads` e em
  `/api/leads/:leadId/notes`, o POST de nota atravessa as duas —
  atravessa direto em vez de a reserva em voo responder 409 contra
  a própria requisição e nunca executar o handler — FIX-AUTH-145, e
  headers capturados acima de 64 KiB não são cacheados nem gastam a
  key, em vez de um header gigante entrar no store e a varredura do
  orçamento agregado despejar o cache inteiro — FIX-AUTH-146, e o
  namespace inclui o id do usuário além da organização, para outro
  usuário da mesma org com a mesma key e o mesmo payload não receber
  o replay da resposta original antes da autorização da rota —
  FIX-AUTH-147, e identidade fora da forma string não-vazia não
  deduplica em vez de cair num compartimento vazio compartilhado
  entre requisições sem id válido da mesma org — FIX-AUTH-148, e o
  hash do payload segue a semântica JSON, propriedade `undefined`
  omitida e `undefined` em array como `null`, para retry com o mesmo
  payload no fio fazer replay em vez de 409 de conflito —
  FIX-AUTH-149, e payload sem hash calculável — aninhamento acima do
  teto de profundidade, corpo circular ou com `BigInt` — não
  deduplica em vez de o hash lançar síncrono no middleware e
  derrubar a requisição sem executar a mutação — FIX-AUTH-150, e
  corpo ausente e `{}` são o mesmo payload vazio no hash, para retry
  sem content-type × `application/json` vazio fazer replay em vez de
  409 de conflito; `null` explícito segue payload distinto —
  FIX-AUTH-151, e a query entra no hash na forma canônica — pares
  decodificados ordenados pela raiz da chave, ordem da mesma raiz
  preservada porque o `qs` a distingue — para retry com a query
  reserializada (ordem dos pares, `+` × `%20`, `flag` × `flag=`)
  fazer replay em vez de 409 de conflito; o path segue cru —
  FIX-AUTH-152, e a caixa dos hexadecimais dos percent-triplets do
  path é normalizada (`%2f` × `%2F` é o mesmo parâmetro decodificado)
  para retry com o percent-encoding reserializado fazer replay em vez
  de 409 de conflito, sem decodificar caractere algum (`%2F` × `/` e
  `%31` × `1` seguem payloads distintos) — FIX-AUTH-153)
  tem unitário
  próprio fora daqui
  (`src/shared/middlewares/__tests__/idempotencyKey.unit.test.ts`,
  8 casos), com HTTP local via supertest — sem persistência real
  (store em memória por processo). O guard anti-replay de webhook
  (`webhookReplayGuard`, fingerprint da entrega + janela de timestamp:
  timestamp `NaN`/não-finito ou fora de string/number é malformado em
  vez de validar por comparação falsa, tolerância inválida não desliga
  a janela, fingerprint é tupla sem ambiguidade de separador e sem
  parte válida não vira hash constante compartilhado, e
  namespace/fingerprint inválidos não reivindicam chave ambígua no
  Redis — FIX-AUTH-104) tem unitário próprio fora daqui
  (`tests/unit/shared/security/webhookReplayGuard.test.ts`, 14 casos),
  com Redis mockado — sem Redis real. MFA/teto
  absoluto seguem sem teste porque não existem
  (decisão Marcelo/produto, ver resíduos).
