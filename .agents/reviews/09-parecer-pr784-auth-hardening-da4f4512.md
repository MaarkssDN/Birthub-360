Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 96 Nera — rehash Argon2id no login, alerta de SMTP e núcleo da rotação do token de operador (DEM-20261211-012) — PR #784 (draft) — **merge da main (#759, #785, #776, #777) com conflito resolvido + cherry-pick do commit de enums do dono do repo**
Runtime do Avaliado: não informado
Onda/Branch: agente/96-auth-hardening → main
Hash/Commit Auditado: da4f451283e1bb5cd9bc8793192edc7d2212b80b. Head lido em `refs/pull/784/head` no início e na API do PR no fim (19:31 UTC): o mesmo.
Parecer anterior: `.agents/reviews/09-parecer-pr784-auth-hardening-00513770.md` (APROVADO no SHA 00513770)
Parecer: APROVADO (herdado + dois commits novos conferidos; condições abaixo)

## O que foi verificado
- [x] Commits novos desde 00513770: só dois, em primeiro pai. `d5c23d69` (merge; pais `005137708` = SHA aprovado e `08502bfb4` = `main` atual) e `da4f4512` (pai único `d5c23d69`).
- [x] **Resolução do conflito (d5c23d69).** `git show --remerge-diff d5c23d69` mostra um único conflito, em `scripts/emergency-reset-all-passwords.ts`, só nas linhas de import: lado do PR `hashPasswordArgon2id` de `../src/lib/auth/password-hash.js`, lado da `main` `assertProductionGuard` de `./lib/prodGuard.js`. A resolução manteve os dois imports (linhas 3–4) e nada mais foi editado à mão.
  - Resultado: `scripts/emergency-reset-all-passwords.ts:16` chama `assertProductionGuard('emergency-reset-all-passwords')` no início de `main()`, e `:53` faz o hash com `hashPasswordArgon2id(emergencyPassword)`. O import antigo `hashPassword` de `better-auth/crypto` saiu, como no PR.
  - Nada se perdeu da `main`: `git diff 08502bfb d5c23d69` só lista os 17 arquivos do PR. Nos dois scripts em comum, a diferença para a `main` é só a troca de `hashPassword` (scrypt) por `hashPasswordArgon2id`. A guarda de produção da `main` continua lá.
  - Nada se perdeu do PR: `git diff 00513770 d5c23d69` só traz o que a `main` mudou (18 arquivos). Dos arquivos do PR, só `emergency-reset-all-passwords.ts` e `scripts/seed-team.ts` aparecem, e em cada um só entram o import e a chamada de `assertProductionGuard`. `seed-team.ts` fez merge automático e tem a guarda em `:37` e o Argon2id em `:49`.
  - Nenhum outro arquivo do PR (`src/lib/auth*`, `src/bootstrap/auth.ts`, `team.service.ts`, testes) mudou na `main` entre e87fff13 e 08502bfb.
- [x] **Cherry-pick (da4f4512).** Só toca `docs/openapi.yaml` (+2/−2). O patch-id `48ad76caf7eb` é o mesmo do `fd545ea1` aprovado no #787 (e no #774, #775 e #789). O diff é idêntico byte a byte ao do commit de origem (mesmo sha1 do diff). O blob resultante `b65f432dc` é o mesmo auditado em #787 fd545ea1 e #774 a7587465. O YAML carrega sem erro.
- [x] Leitura do diff inteiro contra o merge-base `08502bfb`: 18 arquivos, ou seja os 17 já auditados mais `docs/openapi.yaml`.

## Checagens rodadas (worktree próprio no SHA auditado)
- `npx tsc --noEmit`: exit 2, com 12 erros, todos fora do PR. São `src/components/ui/DataTable.tsx` (7) e `src/features/contacts/components/ContactList.tsx` (5), causados por `@tanstack/react-table` faltando no `node_modules` local. A dependência está no `package.json` (linha 149) desde 8da07d73e, e o `node_modules` local está desatualizado. Nenhum erro em arquivo do PR. Isso é do ambiente, não do PR.
- `npx biome format` nos 14 `.ts` do diff: sem alteração. `npx biome lint`: 0 erros e 2 avisos já existentes antes, em arquivos que este merge não tocou: `noUnusedImports` em `scripts/create-user-marcelin-all-roles.ts:5` e `noUnusedVariables` em `src/lib/auth.ts:41`.
- `npx vitest run -c vitest.unit.config.ts` em `src/lib/auth` (os três testes unit do PR incluídos), `tests/unit/features/team/team.service.test.ts` e `tests/unit/scripts/prodGuard.test.ts` (o teste da guarda que veio da `main`): 9 arquivos, 70 testes passaram.
- Integração/e2e (`tests/integration/password-rehash-on-login.test.ts`) não rodados localmente porque não há Postgres. Ficam para o CI.

## CI do SHA (check-runs `filter=latest`, lido às 19:31 UTC de 12/12)
- Verdes: RLS, Trivy gate de PR, Trivy, Semgrep SAST, CodeQL JS/TS, Dependency Review, SBOM e Frontend bundle budget.
- Rodando: Schemathesis e k6. Na fila: dependency review, secret scan e trivy scan da Central, CodeQL python, SonarQube, validate-agent-rules e Detectar escopo visual.
- O `Central Birth Hub 360 / application gate` ainda não apareceu na lista. Não esperei (~60 min).
- Referência: em 00513770 o application gate terminou verde. O Schemathesis falhou lá, com muitas falhas ST201/ST202/ST103 espalhadas em endpoints fora do PR, mais o ST108 de `/intelligence/pending*` que este cherry-pick fecha.

## Achados e Pendências
Nenhum achado novo. Valem os OPCIONAIS e as DECISÕES HUMANAS dos pareceres 67391d54 e 00513770, além do D-1 do #794 que vem junto com o enum.
- Observação, fora do escopo do PR e sem bloquear: `seed_users.ts` e `recreate-account.ts`, na raiz, ainda fazem hash com `hashPassword` scrypt de `better-auth/crypto`. O PR não os toca, nem antes nem agora. Os hashes que geram continuam válidos, porque o login faz rehash para Argon2id. Pode virar item de follow-up.

## Decisão
**APROVADO** (commit da4f451283e1bb5cd9bc8793192edc7d2212b80b). O conflito foi resolvido sem perda de nenhum dos lados: o script de reset de emergência agora tem a guarda de produção e o hash Argon2id juntos. O cherry-pick é exatamente o commit de enums já aprovado em fd545ea1. Condições:
- Herdadas: O-1 (recomendado fortemente): chamar `verifyPasswordHash` antes do `updateMany` do rehash. O-2 (handoff 96→22/98/20/90 da rotação) e O-3 seguem abertos. D-1: a autorização do Marcelo para a DEM-012 citada no PR continua NÃO VERIFICÁVEL por mim. D-1 do #794: os cinco tipos em maiúsculas de OPS/SDR continuam fora do enum (é decisão de contrato de API, não regressão).
- **Nova:** o `Central Birth Hub 360 / application gate` deste SHA tem de terminar verde. O Schemathesis deste SHA não pode ter ST108 em `/intelligence/pending*`. Se o "Verify AI" ou qualquer outro passo do gate falhar, este parecer não vale até nova auditoria.
- Qualquer alteração depois deste SHA invalida a aprovação. Este parecer não autoriza merge, que exige ordem expressa do Marcelo.
