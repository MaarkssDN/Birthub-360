Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 96 Nera — rehash Argon2id no login, alerta de SMTP e núcleo da rotação do token de operador (DEM-20261211-012) — PR #784 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/96-auth-hardening → main
Hash/Commit Auditado: 67391d54ab361a5dae9bba7a46c18f0f1599585d (1 commit; merge-base 00d0a6cf8; 17 arquivos, +690/−20). Head lido pela API no início e no fim da auditoria: o mesmo (último commit às 23:35 UTC de 11/12). A `main` atual é 7f34e45d4.
Parecer: APROVADO (com ressalva de CI: o único passo vermelho é "Verify AI" por cota externa do Groq)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/lib/auth/rehash-on-login.ts` (novo) — 9bc147523b3f132a
- `src/lib/auth/mailer-alert.ts` (novo) — 6cbfff5f9d8672b9
- `src/lib/auth/operator-token-rotation.ts` (novo) — ead574b7ccf95237
- `src/lib/auth.ts` — d67c5fec2cf69690
- `src/bootstrap/auth.ts` — 9b9a3c85fbb608d2
- `src/features/team/services/team.service.ts` — 91009ac95f845daf
- `src/lib/auth/__tests__/rehash-on-login.unit.test.ts` — babde60097e5a792
- `src/lib/auth/__tests__/mailer-alert.unit.test.ts` — 2617468d409e0575
- `src/lib/auth/__tests__/operator-token-rotation.unit.test.ts` — fe118bb22127e605
- `tests/unit/features/team/team.service.test.ts` — 5ab2b56a5a8bbca3
- `tests/integration/password-rehash-on-login.test.ts` (novo) — cbbb9135760cb5f1
- `scripts/seed-team.ts` — 75b9128c6890252e
- `scripts/reset-passwords.core.ts` — 8feec5dcba923e36
- `scripts/emergency-reset-all-passwords.ts` — ffecdecc660c51e1
- `scripts/create-user-marcelin.ts` — 6c2a21c77116ba9c
- `scripts/create-user-marcelin-all-roles.ts` — 85aef0a4e3f81b67
- `.agents/handoffs/96-para-22-98-20-90-operator-token-rotacao-smtp-readiness.md` (novo) — 747b66182559c24d

## Verificações de Gate
- [x] Escopo: três itens da DEM-012. O item (b) entra só como núcleo puro e testado, sem ligação no middleware, no env ou no `/metrics` (arquivos de outros donos, via handoff): **não muda comportamento em runtime**.
- [x] (a) Rehash: roda no hook `after` de `/sign-in/email` só quando `!isAPIError(ctx.context.returned)`. Conferi em `better-auth@1.7.14` (`dist/api/dispatch.mjs`): os hooks `after` só rodam quando o endpoint retornou normalmente ou lançou `APIError`; senha errada é `APIError`, e qualquer outro erro pula os hooks. Logo, `!failed` só acontece depois de a senha ser validada pela biblioteca. A troca é compare-and-swap (`updateMany` com o hash antigo no `where`), não toca hash já Argon2id, nunca lança e o log de falha traz só o nome do erro (nem senha nem hash).
- [x] (a) Novos hashes: `team.service` (criação e reset de membro) e 5 scripts passam a gerar Argon2id via `hashPasswordArgon2id`, a mesma função que `auth.ts` já usa em `emailAndPassword.password.hash`; `verifyPasswordHash` continua aceitando o formato legado, então contas antigas seguem entrando.
- [x] (c) SMTP: produção sem `SMTP_HOST` gera `error` no boot com `AUTH_MAILER_NOT_CONFIGURED` e `alert: true`, sem derrubar o boot; pedidos de reset/verificação sem mailer viram `error` em produção. A resposta neutra contra enumeração foi mantida. O log nunca traz valor de configuração SMTP.
- [x] (b) Token: `matchOperatorToken` é fail-closed sem token atual, compara os dois slots sempre com `timingSafeEqual` e o log de uso só registra slot, rota e IP, nunca o token.
- [x] Testes: `vitest.unit.config.ts src/lib/auth tests/unit/features/team` — 80 passam. Integração nova (`password-rehash-on-login`, 2 casos, incl. "senha errada não migra o hash legado"): verde no CI.
- [x] Conflitos: `git merge-tree` deste SHA com o #778 (41293b83) e com o #777 já aplicado sobre a `main` não acusa conflito.

## CI do SHA (check-runs `filter=latest`)
- `Central Birth Hub 360 / application gate`: failure **só no passo 28 "Verify AI"**: `Groq: HTTP 429 … tokens per day` (cota externa). No mesmo job passaram lint, format, type check, arquitetura (incl. `verify:ownership`), RLS, **unit (1135 arquivos, 9825 testes)**, **integração (124 arquivos)**, build, smoke e E2E. As 2 falhas locais de `apiDocs.unit.test.ts` citadas pelo autor não aparecem no CI.
- `build`: failure só por consolidar o `application gate`.
- Demais checks (SonarQube, Schemathesis, Trivy, CodeQL, Semgrep, secret scan, dependency review, SBOM, Visual Regression, bundle budget, governança): verdes.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1 (defesa em profundidade)** O rehash grava a senha enviada no corpo confiando só na classificação `!isAPIError(returned)`, que depende do funcionamento interno do Better Auth. Hoje está correto (conferido acima), mas uma atualização da biblioteca pode mudar isso sem aviso. Antes do `updateMany`, chamar `verifyPasswordHash(password, account.password)` custa um scrypt a mais só no primeiro login de cada conta legada e elimina a dependência. Recomendo fortemente; não reprovo porque o comportamento atual está provado por teste de integração.
- **O-2** O item (b) só vale depois do handoff 96→22/98/20/90; até lá a rotação continua derrubando clientes na troca. Rastrear o handoff.
- **O-3** O primeiro login de cada conta legada ganha o custo de um Argon2id (o autor registrou o risco).

### DECISÃO HUMANA
- **D-1** O corpo do PR afirma autorização do Marcelo para a DEM-012 dada no chat do 96 ("Autorizado", 11/12). NÃO VERIFICÁVEL por mim (fora do repositório).

## Decisão
**APROVADO** (commit 67391d54ab361a5dae9bba7a46c18f0f1599585d): o rehash é seguro na versão atual do Better Auth e tem prova em Postgres real, novos hashes passam a ser Argon2id, o alerta de SMTP não vaza configuração nem quebra a resposta neutra, e o núcleo da rotação está correto e ainda desligado. O único vermelho do gate é a cota diária do Groq no "Verify AI".

- Ressalva: o gate está formalmente vermelho (Groq 429). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
