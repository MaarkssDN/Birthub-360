# HANDOFF — NP-O02-S05 · FeatureFlag P2021 (smoke :3024)

**De:** executor funcional NP-O02-S05 (Devin subagent; ID real de agente da matriz 100/131 NÃO atribuído pelo Agente 00 neste despacho — registrado como pendência de reconciliação)
**Para:** Agente 00 (coordenação) · Agente 94 Tess (Git/CI) · Agente 09 Silas (auditoria independente)
**Missão:** B360-MISSAO-NEXUS-PRIME-001 · Onda NP-O02 (P0/P1)
**Status:** resolvido-com-evidência (aguardando revisão independente)
**Prioridade:** P0 (constava da lista P0 iniciais: "FeatureFlag P2021")
**Data:** 2026-12-04

---

## 1. Identificação e baseline

| Item | Valor |
|---|---|
| Worktree | `C:\Users\Marcelo\birthub-wt\devin-featureflag-p2021` |
| Branch | `devin/20261204-featureflag-p2021` |
| HEAD | `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (= base informada, verificado via `git rev-parse HEAD`) |
| Base | `origin/main` @ `1aaebb82bc` |
| Worktree status inicial | limpa (`git status --short` = 0 linhas) |
| Lock `MISSAO_ATIVA-DEVIN-20261204-IMPLEMENTACAO-P0P1.md` | **NÃO encontrado nesta worktree** (`find .agents -iname "*MISSAO_ATIVA*"` vazio) — registrado como NÃO VERIFICADO; missão autoriza escopo não destrutivo em isolamento |
| Referências `FINAL_RELEASE_GATE.md` / `ONDA-033-T03` sobre P2021 | NÃO localizadas nesta worktree (o `FINAL_RELEASE_GATE.md` local não menciona P2021/FeatureFlag; possivelmente versão mais recente no checkout principal ou em docs fora do repo — não inspecionado por proibição de tocar `D:\Github\Birthub-360`) |

## 2. Gate e autorizações

- Gate vigente: NO-GO global; pacote de missão **não** é autorização para implementar fases futuras.
- Executado somente escopo não destrutivo: leitura, auditoria, diff de migrations em banco descartável local, testes unitários com mock, edição cirúrgica de 3 arquivos de código/teste, criação de 1 banco scratch `shadowdb_s05` (dropado ao final).
- **NÃO executado:** commit/push/merge/stash/reset/clean; `npm install`; migrations em banco real/produção; alteração de waivers; qualquer operação Git (diff entregue para Tess).
- DB usado: Docker local `birthhub_postgres` (dev compartilhado, somente LEITURA via psql + `prospectordb_test` para `migrate diff` read-only + shadow DB descartável criado e removido por mim).

## 3. Preflight — achados de ambiente

1. `git rev-parse HEAD` = `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` ✅ (confere com a base).
2. `node_modules` ausente → symlink criado. **IMPORTANTE:** o alvo prescrito `D:\Github\Birthub-360\node_modules` está **INCOMPLETO/QUEBRADO** (sem `package.json` nas pastas de pacotes, sem `.bin/` — ex.: `vitest/`, `typescript/`, `@prisma/client/` contêm apenas `dist`/`node_modules` parciais). Reapontado o symlink para `C:\Users\Marcelo\birthub-wt\consol-prep\node_modules` — instalação completa (288 binários em `.bin`), mesmo padrão já usado pelas worktrees `devin-sanitizer-pii` e `devin-voz-b07`, cujo `package-lock.json` tem **md5 idêntico** ao desta branch (`8ec9277b29ed623d98f581b1db7c0fbe`). Prisma CLI 7.10.0, vitest 4.1.12, tsc e biome funcionais. **Recomendação ao 00/Tess:** o `node_modules` de `D:\Github\Birthub-360` precisa de reinstalação (`npm ci`) — fora do meu escopo e proibido para mim.
3. Docker local ativo: `birthhub_postgres` (5434→5432), redis, minio, litellm, meilisearch, ollama — todos healthy.
4. DB local `prospectordb`: migration `20260815030000_feature_flags_and_bug_reports` **aplicada**; tabelas `"FeatureFlag"`, `"OrganizationFeatureFlag"`, `"BugReport"` existem; `FeatureFlag` contém **12 linhas** = tamanho de `FEATURE_FLAG_REGISTRY`. DB `prospectordb_test` idem, zero migrations falhas.

## 4. Auditoria — schema vs migrations (causa raiz)

**Conclusão: NÃO há drift entre `schema.prisma` e `prisma/migrations/` nesta base.**

- `prisma/schema.prisma:3378-3404` — models `FeatureFlag` (id, key @unique, description, enabled, createdAt, updatedAt) e `OrganizationFeatureFlag` (organizationId, featureFlagId, enabled, updatedByUserId?, updatedAt).
- `prisma/migrations/20260815030000_feature_flags_and_bug_reports/migration.sql` — cria as 3 tabelas com **exatamente** as mesmas colunas/tipos/constraints/índices, mais RLS (`app_context_policy` em `FeatureFlag` com bypass `app.bypass_rls`; `tenant_isolation_policy` em `OrganizationFeatureFlag`/`BugReport`).
- Migrations posteriores que tocam o domínio: `20260825120000_scope_rls_bypass_to_bootstrap_allowlist` (recria policy de `OrganizationFeatureFlag` sem cláusula de bypass — compatível: override sempre tem tenant) e `20260908020000_multi_cargo_agent_governance_foundation` (somente comentário citando `FeatureFlag` como catálogo global; a policy `app_context_policy` da `FeatureFlag` permanece com bypass, necessário ao `syncRegistry` de boot — ver `src/lib/prisma-interceptors.ts:38-47,127-143`).
- **Prova objetiva de ausência de drift:** `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script --exit-code` → saída `-- This is an empty migration.` (exit 0). Shadow DB `shadowdb_s05` criado no docker local, usado e **dropado**.
- `git log`: migration e módulo `src/features/feature-flags/` introduzidos no PR #127 (`97e48e97b7`), já presente na base.

**Causa raiz do P2021:** o erro "The table `public.FeatureFlag` does not exist" só ocorre quando o **banco alvo** (ex.: ambiente do smoke :3024) não teve `prisma migrate deploy` executado até `20260815030000` — i.e., **drift de AMBIENTE, não de repositório**. Não é defeito de schema/migration a corrigir com nova migration (seria redundante e violaria P2).

**Superfícies de código que tocam `FeatureFlag` (mapeadas):**
1. Boot: `src/bootstrap/appServices.ts` → `FeatureFlagsUseCases.syncRegistry()` (upsert idempotente do `FEATURE_FLAG_REGISTRY`, 12 flags) — já envolto em `.catch` que loga e segue (servidor não cai).
2. API: `GET/PUT/DELETE /api/feature-flags` (`src/features/feature-flags/routes/featureFlags.routes.ts`, controller → use cases → `PrismaFeatureFlagRepository`). Único consumidor de `isEnabled` é o próprio módulo + testes — nenhum caller de produção fora dele no backend.
3. Frontend: `src/hooks/useFeatureFlags.ts` → `GET /api/feature-flags`; já tolera falha (`catch → flags ?? []`, `useFeatureFlag` com fallback). Flags "V2" (`src/config/feature-flags.ts` `DESIGN_V2_FLAGS`) são **localStorage/frontend-only** — não tocam banco; descartado como origem de P2021.
4. `src/lib/prisma-interceptors.ts` — `FeatureFlag` em `BYPASS_RLS_ALLOWED_MODELS` (justificado: catálogo global sem organizationId, sync no boot sem tenant).

**Gaps encontrados no código (o que justificou a correção):**
- `isEnabled()` propagava qualquer erro do repositório — um P2021 (ou queda de banco) viraria exceção no caller em vez de resolver `false`. O contrato documentado do módulo é fail-closed ("um flag que não existe nunca deve liberar comportamento"); erro de leitura deve seguir a mesma regra. **Corrigido.**
- O catch de boot logava mensagem genérica; P2021 (migration pendente) ficava indistinguível de falha transitória — ruim para diagnóstico do smoke :3024. **Corrigido com log dedicado.**
- `listResolvedForOrganization`/`setOverride`/`clearOverride` **mantidos propagando erro** de propósito: devolver catálogo default em falha de banco seria fail-OPEN (revelaria flags que admin desligou); 500 honesto é o comportamento correto — documentado como decisão, não alterado.

## 5. Alterações realizadas (NÃO commitadas — diff para Tess)

| Arquivo | Mudança |
|---|---|
| `src/features/feature-flags/application/FeatureFlagsUseCases.ts` | `isEnabled()`: try/catch no `findByKeyWithOrganizationOverride`; em erro loga `warn` (`[FeatureFlags] Falha ao ler flag; resolvendo fail-closed`) e retorna `false`. Demais métodos intactos. |
| `src/bootstrap/appServices.ts` | catch do `syncRegistry()`: se `err.code === 'P2021'`, loga erro dedicado "FeatureFlag table ausente no banco (P2021): migration pendente — rode `prisma migrate deploy`"; demais erros mantêm log original. |
| `tests/unit/features/feature-flags/application/FeatureFlagsUseCases.test.ts` | +3 testes: (a) `isEnabled` → `false` com erro `{code:'P2021'}`; (b) `isEnabled` → `false` com erro genérico de infra; (c) `syncRegistry` **propaga** P2021 (documenta contrato: fail-safe é do caller). |

**Nenhuma migration criada** — não há divergência schema↔migrations a sanear (prova: diff vazio). Nenhum arquivo de `prisma/` tocado (propriedade do Agente 11/12 — nada a solicitar).

Diff resumido: `3 files changed, 83 insertions(+), 8 deletions(-)` (`git diff --stat`).

## 6. Testes e evidências

| Verificação | Comando | Resultado |
|---|---|---|
| Unit feature-flags (baseline antes da mudança) | `node_modules/.bin/vitest run -c vitest.unit.config.ts tests/unit/features/feature-flags` | 12/12 PASS (exit 0) |
| Unit feature-flags (após mudança) | idem | **15/15 PASS** (exit 0), incl. 3 novos cenários P2021/erro genérico/contrato syncRegistry |
| Typecheck | `node_modules/.bin/tsc --noEmit --pretty false` | exit 0, sem saída (repo inteiro) |
| Lint (arquivos tocados) | `node_modules/.bin/biome lint <3 arquivos>` | 0 erros; apenas warning de schema-version do biome.json (preexistente, não relacionado) |
| Drift migrations↔schema | `prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script --exit-code` | `-- This is an empty migration.` exit 0 — **sem drift** |
| DB real local | `psql` read-only em `prospectordb`/`prospectordb_test` | tabelas presentes, 12 flags, 0 migrations falhas |
| Smoke :3024 ponta-a-ponta | — | **NÃO EXECUTADO** — exigiria subir `server.ts` com env completo; não há `.env` na worktree e o escopo pedia reprodução em DB isolado. Mitigação: o caminho de falha P2021 foi reproduzido em nível de unidade (mock) e o comportamento de boot foi verificado por leitura. Recomendo ao slot NP-O04-S03 (Smoke :3024) reexecutar com `DATABASE_URL` apontando para banco sem a migration para observar o novo log dedicado. |
| Integração `tests/integration/rbac-e2e-feature-flags.test.ts` | — | NÃO EXECUTADO (exigiria `pretest:integration`/migrate deploy em `prospectordb_test` — mutação de DB fora do estritamente necessário; DB local já migrado, mas gate da missão restringe). Registrar como limitação. |

## 7. Riscos, limitações e decisões

- **Risco residual:** ambientes cujo DB nunca recebeu `20260815030000` continuarão com `GET /api/feature-flags` → 500 e flags efetivamente desligadas (fail-closed). Correção definitiva é operacional: `prisma migrate deploy` no alvo — **ação do dono do ambiente/deploy (Tess/infra), não de código**. O novo log de boot torna isso diagnosticável.
- **Decisão consciente:** `isEnabled` agora engole TODO erro de infra como `false`+warn (não só P2021) — escolha fail-closed deliberada e consistente com o comentário do método; se o 00 preferir propagar erros não-P2021, o catch pode ser restrito por `code` — sinalizado para revisão.
- **Limitação:** não foi possível auditar `FINAL_RELEASE_GATE.md`/`ONDA-033-T03` no checkout principal (proibido tocar `D:\Github\Birthub-360`); a versão local desses docs não contém a referência a P2021.
- **Lock de missão não encontrado** na worktree — se o Agente 00 exigir lock formal, este handoff fica condicionado a ele.
- Symlink `node_modules` → `consol-prep` é infraestrutura local não commitada (aparece como `?? node_modules` untracked; mesmo padrão das demais worktrees devin-*).

## 8. Rollback

`git diff` das 3 alterações pode ser revertido com `git checkout -- <arquivos>` (sem commit realizado por mim). Nenhum estado externo criado exceto o shadow DB (já dropado) e o symlink local.

## 9. Commits propostos (para Tess — NÃO executados)

1. `fix(feature-flags): fail-closed em erro de leitura e log dedicado P2021 no boot` — arquivos: `src/features/feature-flags/application/FeatureFlagsUseCases.ts`, `src/bootstrap/appServices.ts`, `tests/unit/features/feature-flags/application/FeatureFlagsUseCases.test.ts`.
2. (Opcional, separado) handoff/docs se o 00 quiser versionar `.agents/handoffs/...`.

## 10. Destinação

- Diff permanece **não commitado** na worktree `devin-featureflag-p2021` (branch `devin/20261204-featureflag-p2021`).
- Próximo passo: Silas audita → 00 decide consolidação → Tess commita se aprovado → NP-O04-S03 revalida smoke :3024 (esperado: log P2021 dedicado se DB desatualizado; `isEnabled` fail-closed; `/api/feature-flags` 500 honesto apenas em DB sem migration).

## 11. Veredito técnico (não é aprovação)

Escopo executado conforme missão. Causa raiz identificada com evidência objetiva (diff vazio + DB local íntegro): **P2021 = ambiente sem migration aplicada, não drift de repo**. Correção de código cirúrgica, fail-closed, testada (15/15 unit, tsc limpo). Pendente: auditoria independente (Silas), decisão de commit (Tess/00) e revalidação do smoke real (S03 NP-O04).
