Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 13 Nilo — gate RLS valida conteúdo das policies + prova no banco migrado (DEM-20261211-014) — PR #773 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/13-rls-ci-proof → main
Hash/Commit Auditado: 752ceb7e28ead8bb86b556e223aeea85c49d0af8 (1 commit; merge-base 583171166; 4 arquivos, +308/−0). Head lido pela API no início e no fim da auditoria: o mesmo. A `main` atual é 7f34e45d4 (o PR ainda não tem o merge do #746).
Parecer: REPROVADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `scripts/security/check-rls-coverage.ts` — 125fe0686ac44220
- `scripts/security/rls-policy-analysis.ts` (novo) — a4d92bc7f8061308
- `tests/integration/rls-ci-catalog-proof.test.ts` (novo) — 8a74dccb125efbc0
- `tests/unit/security/rls-policy-analysis.test.ts` (novo) — aed7f536684c326e

## Verificações de Gate
- [x] Escopo: só o gate estático de RLS, o módulo de análise e dois testes; nenhum workflow, schema ou migration tocado.
- [x] Mérito do gate estático: `analyzeRlsState` reproduz em ordem ENABLE/DISABLE/FORCE/NO FORCE, CREATE/DROP POLICY e RENAME e `tenantTableViolations` passa a exigir FORCE vigente e a rejeitar `USING (true)`/`WITH CHECK (true)` em tabela com `organizationId`/`tenantId`. Só endurece: nenhuma regra antiga foi afrouxada.
- [ ] **CI: o teste de integração novo falha no próprio SHA (O-1).**
- [ ] **A prova no banco é vazia por construção quando o schema não casa (O-2).**

## Evidências reproduzidas (auditor, worktree em detached HEAD no SHA)
- `vitest.unit.config.ts tests/unit/security/rls-policy-analysis.test.ts`: 12/12 passam (inclui o caso que varre as migrations reais do repositório).
- `npx tsx scripts/security/check-rls-coverage.ts`: "OK — 139 tabelas tenant-bearing com RLS + policy verificadas (4 allowlist)".
- `npm run format:check` (biome em `src`, 2746 arquivos): sem erro. `biome format` direto nos arquivos de `scripts/` pede reformatação (O-4); `format:check` não cobre `scripts/`.
- `tsc`: não rodei; o passo "Run Type Check" do `application gate` deste SHA passou.
- **NÃO EXECUTADO por mim:** `tests/integration/rls-ci-catalog-proof.test.ts` (sem Postgres). O resultado abaixo é do CI.

## CI do SHA (check-runs `filter=latest`)
- **`Central Birth Hub 360 / application gate`: failure** — passo 26 "Run Integration Tests": `tests/integration/rls-ci-catalog-proof.test.ts > toda tabela com organizationId/tenantId tem RLS habilitada E forçada` → `AssertionError: expected 0 to be greater than 100` (linha 46). 1 falha, 857 passam. É o arquivo que este PR cria.
- **`SonarQube`: failure** — mesmo teste, mesma asserção (o job roda a integração com cobertura).
- `build`: failure só por consolidar o `application gate`.
- O passo "Golden Dataset live regression gate" mostra Groq HTTP 429 (cota externa), mas terminou como sucesso; não é a causa.
- Verdes: Trivy (3), CodeQL (3), Semgrep, secret scan, dependency review (2), `validate-agent-rules`, "RLS — cobertura de Row Level Security", SBOM, Visual Regression Gate.

## Achados e Pendências
### OBRIGATÓRIO
- **O-1** O teste "toda tabela com organizationId/tenantId tem RLS habilitada E forçada" encontra **0 tabelas** no Postgres do CI, embora o primeiro teste do mesmo arquivo (papel sem superuser/BYPASSRLS) passe — a conexão funciona; o filtro é que não casa. A query filtra por `n.nspname = current_schema()`. A causa exata não é verificável sem o banco; a hipótese mais provável é `current_schema()` não ser `public` na sessão do `pg` cru (o `?schema=public` da `DATABASE_URL` é parâmetro do Prisma e o `pg` o ignora; se existir um schema com o nome do papel, `"$user"` vem antes de `public` no `search_path`). Corrigir o filtro (ex.: schema explícito vindo da URL, ou `to_regclass`/`pg_tables` no schema das migrations) e provar verde no CI antes de novo parecer.
- **O-2** O terceiro teste ("nenhuma policy … USING/WITH CHECK (true)") usa o mesmo `p.schemaname = current_schema()` e **passa hoje porque não olha tabela nenhuma** — é uma prova vazia, e o primeiro teste não a protege. Dar a ele a mesma guarda de cardinalidade (ex.: contar as policies examinadas e exigir > 0) para que um filtro errado volte a falhar em vez de ficar verde.

### OPCIONAL
- **O-3** `isTrue` só reconhece o literal `true`; expressões equivalentes (`1=1`, `… OR true`) passam. Registrar a limitação no cabeçalho de `rls-policy-analysis.ts` ou ampliar o detector.
- **O-4** `scripts/security/rls-policy-analysis.ts` e `check-rls-coverage.ts` não estão no formato do biome (fora do alcance de `format:check`). Os dois erros de lint de `check-rls-coverage.ts` (linhas 49 e 85) já existiam na `main`; não são deste PR.
- **O-5** O PR #780 é empilhado sobre esta branch (base `agente/13-rls-ci-proof`); qualquer correção aqui muda também a base daquele.

## Decisão
**REPROVADO** (commit 752ceb7e28ead8bb86b556e223aeea85c49d0af8): o endurecimento do gate estático está correto e testado, mas o teste de integração criado pelo PR falha no CI (0 tabelas encontradas) e o teste de policies `(true)` só passa por examinar zero linhas (O-1, O-2). Corrigir e pedir reauditoria no novo SHA.

- Não atesta testes de integração por execução própria (sem Postgres; uso o log do CI). Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
