# RELATÓRIO CONSOLIDADO — ONDA-023-P2 · Cobertura / Stryker

- **Sessão e Onda:** ONDA-023-P2 (executor devin-desktop-p2, Devin Desktop subagente) | **Data:** 2026-11-30
- **Branch/Worktree/SHA:** `onda-023/p2-cobertura` @ `D:\Github-Birthub-360-worktrees\onda-023-p2\wt-cobertura` (path real: `D:\Github\Birthub-360-worktrees\onda-023-p2\wt-cobertura`)
- **SHA base → final:** `f835ad6108` → **`9d35263967`** (1 commit novo desta sessão; sem push/merge)
- **Manifesto:** `git show --stat 9d35263967` — 2 arquivos, +39/−2 (somente testes)

## 1. Matriz Tarefa / PEND / Owner

| Item | Escopo | Owner | Estado anterior → posterior |
|---|---|---|---|
| PEND-173 (apiKey.routes 0%, role-supervisor/workspace 0%, 3 mutantes dealClosure) | Cobertura real | 03-Nina | PENDENTE_DE_EXECUCAO → **CONCLUÍDO** (evidência §3; pendente só parecer do Agente 09) |
| PEND-174 (specs órfãs dailyPlanComplete/nextBestAction, 12 FAIL) | Higiene de specs | **ONDA-027** (não esta onda) | PENDENTE_DE_AUDITORIA → **BLOQUEADO (dependência ONDA-027)** — reproduzido com evidência nova §5 |
| Relatório "+70 testes" vs SHA atual | Confronto | — | **EM EXECUÇÃO PARCIAL → verificado**: specs commitadas em f835ad6108 agora executadas; 1 spec estava VERMELHA (nunca rodada) — corrigida |
| Piloto Stryker 49,67% vs SHA atual | Mutation testing | 03-Nina | piloto T06 → **re-verificado em sandbox isolado**: dealClosure 70.77%→**90.77%** |
| voiceCommandUnits.test.ts (T03, 17 its) | Spec órfã voice | voz/ONDA-035 lineage | **BLOQUEADO** — módulos-alvo inexistentes neste SHA (§5) |

## 2. Estado do worktree (incidente resolvido)

O worktree chegou **corrompida**: `git worktree list` mostrava `locked initializing` — o `worktree add` abortou (~00:15, mesmo minuto do `index.lock` stale e dos installs npm interrompidos no checkout principal/agente-102 — janela da instabilidade de D:). Apenas `.agents/` + 7 specs estavam materializados.

**Reparo (sem force, sem tocar outras worktrees):** remoção do `index.lock` stale (0 bytes, sem git.exe ativo — verificado), `git restore --staged --worktree --source=HEAD` nos 8 paths anômalos, `git restore --worktree --source=HEAD -- .` (~9.800 arquivos). Resultado: worktree limpa e idêntica a f835ad6108 antes de qualquer escrita. Os 7 specs pré-existentes em disco eram byte-idênticos ao HEAD (só CRLF).

**Ambiente de teste:** `npm ci` completo na worktree (2.305 pacotes, ~9min, prisma generate ok). Junction para node_modules de `birthub-agente-102` foi testada e **revertida** (removida antes do npm ci) — aquele node_modules também está corrompido (`@asamuzakjp/css-color/node_modules/lru-cache` ausente → vitest MODULE_NOT_FOUND). Checkout principal idem (vitest sem package.json). **Recomendação ao Agente 00:** reinstalar node_modules do checkout principal e de agente-102; remover `.git/packed-refs.lock` e `.git/AUTO_MERGE.lock` stale (22:29 de 29/11, sem processo git — provável causa raiz da falha do worktree add; não apaguei por ser .git compartilhado).

## 3. Cobertura medida (evidência: `.agents/runs/20261130-onda-023-p2-coverage-scoped.json`)

Comando: `vitest run -c vitest.unit.config.ts --coverage --coverage.include=<módulos> <7 specs da leva>` → **103 testes, 100% verdes** (após correção §4).

| Módulo | T07 (25/11, antes P2) | Agora (f835ad6108+fix) |
|---|---|---|
| api-keys (stmts/branch) | service 96.6%/100%, middleware 100%, **routes 0%** | **98.79% / 100%** — routes **0%→100%** |
| job-roles config | policies ~68% | **94.11% / 85.71% branch** — supervisor-profiles 0%→88.9%, workspace-definitions 0%→83.3% |
| capabilityAuthorization.service | 87%/82% | 87.01%/82.14% (mantido) |
| jobRole.service | 0% scoped | 0% scoped — coberto por `tests/integration/job-roles.test.ts` (DB) |
| inbox router (omnichannel) | 100% | 100% |
| dealClosure.ts | — | 95.23% stmts / 94.44% branch |

Sanidade ampliada `tests/unit/features/{job-roles,notifications,api-keys}`: **13 arquivos / 117 testes verdes**.

## 4. Correções reais aplicadas (commit 9d35263967)

1. **`tests/unit/features/api-keys/apiKey.routes.test.ts`** — o spec commitado em f835ad6108 **nunca havia sido executado** e falhava (2/17): `res.body` é JSON serializado (`createdAt` → string ISO) e a fixture comparava objeto `Date`. Corrigida a expectativa para o contrato HTTP real (`toISOString()`) — não é enfraquecimento de asserção. 17/17 verdes.
2. **`src/features/cadence/__tests__/dealClosure.test.ts`** — +6 casos fail-closed (`triggeredBy`/`evidenceRef` = `''`, `'   '`, tab, `undefined` via cast): motivados por mutantes Stryker reais sobreviventes, não por inflação — cada caso prova rejeição (`untrusted-trigger`/`missing-evidence`). 29/29 verdes.

## 5. Specs órfãs — registro objetivo

- **`voiceCommandUnits.test.ts`** (entregável T03, 17 its, untracked no checkout principal): **BLOQUEADO**. Importa `intent.parser`, `permission.guard`, `confirmation.manager` — inexistentes em f835ad6108 e no HEAD da main (4a0c45071a). O pipeline B-07 vive em commits **não mergeados** (`965fc4bf53`, `8b7a9ab1d3`, branch `fix/pend140-onda013-voice-optout-ai`). Sem os módulos, o spec não pode rodar nesta linha; recuperação exige merge/rebase da lineage de voz ou reescrita do spec — decisão do Agente 00/dono de voz. Idem `voiceCommandContract.test.ts` e `commands/__tests__/*` (untracked, mesmo alvo ausente).
- **PEND-174** (`dailyPlanComplete.test.ts` 7 FAIL, `nextBestAction.unit.test.ts` 5 FAIL): **reproduzido nesta worktree** — 12 FAIL / 3 pass, idêntico ao inventário. Cópias temporárias removidas após o teste (não commitadas — dono ONDA-027). Causa aparente: drift spec↔service — `dailyPlan.service` agora injeta `organizationId` no `where` do update e o spec espera shape antigo; erros lançados não expõem `statusCode` esperado. Bloqueio: reconciliar com PEND-140 e dono do módulo (ONDA-027/021).

## 6. Mutation testing (Stryker) — ambiente isolado

Sandbox `.pilot-stryker-p2/` **dentro da worktree** (package.json/lock próprios, vitest 2.1.9 + @stryker-mutator 8.x — mesmo recorte do piloto T06; node_modules removido após os runs, configs+reports preservados, mutation.json copiado para `.agents/runs/`). Escopo reduzido documentado: **somente `src/shared/domain/dealClosure.ts`** (65 mutantes) — o módulo cujos achados o P2 se propôs a matar. apiKey.service ficou fora do recorte (seus sobreviventes T06 eram parseScopes/timing e o NoCoverage era artefato do sandbox sem DB).

| Run | Score | Killed | Survived | NoCov | Timeout |
|---|---|---|---|---|---|
| Piloto T06 (25/11, suite 19 its) | 70.77% total / 71.88% covered | 46 | 18 | 1 | 0 |
| Re-verificação P2 (23 its, commit f835ad6108) | 76.92% | 50 | 14 | 1 | 0 |
| **Final P2 (29 its, commit 9d35263967)** | **90.77%** | **59** | **6** | **0** | **0** |

- Âncora `^` e `.trim()` de `triggeredBy`: **mortos** (confirmado).
- Sobreviventes finais (6): todos em `FORBIDDEN_TYPE_MARKERS` — **mutantes equivalentes**: esvaziar o Set ou trocar marcadores por `""` não altera comportamento observável, pois `VALID_TYPES` (whitelist fechada de 3) já rejeita esses tipos com a mesma `rejectedReason`. Documentado, não "resolvido" com teste artificial (seria impossível matar sem mudar produção — fora de escopo e desnecessário).
- Tempo: ~25–36s por run; CPU/mem não instrumentado (declarado, como no piloto).
- **Nenhum gate global criado; Stryker não instalado no checkout principal nem na raiz da worktree; package.json raiz intacto.**

## 7. Comandos e evidências

- `npm ci` (worktree) — 2305 pkgs OK
- `vitest run -c vitest.unit.config.ts <7 specs>` → 103/103 verdes (após fix)
- `vitest run ... --coverage --coverage.include=...` → `coverage/unit/` + cópia `.agents/runs/20261130-onda-023-p2-coverage-scoped.json`
- `vitest run tests/unit/features/{job-roles,notifications,api-keys}` → 117/117 verdes
- `vitest run` (PEND-174 specs órfãs, cópia temporária) → 12 FAIL / 3 pass
- `npx stryker run` em `.pilot-stryker-p2/` → `reports/mutation/mutation.json` + `.agents/runs/20261130-onda-023-p2-mutation-dealclosure.json`
- Checkpoints: `.agents/runs/20261130-onda-023-p2-{1,2}.md`

## 8. Falhas não resolvidas / dependências

1. `tests/integration/api-keys-tenant-isolation.test.ts` (T04, 6 casos) — **não executada**: sem Postgres/Docker nesta máquina. Spec escrita e commitada; execução pendente de CI/infra (mesmo bloqueio de toda a onda original).
2. PEND-174 → ONDA-027 (12 FAIL reproduzidos; specs untracked no checkout principal).
3. voiceCommandUnits/Contract → lineage de voz não mergeada (commits 965fc4bf53/8b7a9ab1d3 em `fix/pend140-onda013-voice-optout-ai`).
4. `jobRole.service.ts` 0% em cobertura unitária scoped — requer DB; coberto por integração.
5. `tsc --noEmit` repo não reexecutado (pesado; erro pré-existente conhecido em `enrichment.service.ts` de outra frente — fora do escopo).

## 9. Parecer independente

**Pendente** — requer sessão separada do Agente 09 sobre o SHA final `9d35263967`. Esta sessão é EXECUÇÃO; não emitiu autoparecer.

## 10. Riscos / bloqueadores / próximos passos

- **Risco infra (alto para o programa):** installs npm abortados deixaram node_modules corrompidos no checkout principal e em `birthub-agente-102`; locks stale em `.git` explicam a falha do worktree add. Agente 00 deve saneá-los antes da próxima onda — outras worktrees P2 (020/021/022/029/031/037) provavelmente estão no mesmo estado "locked initializing".
- **Recomendação:** PEND-173 pode ser marcada como evidenciada para fechamento após parecer 09; PEND-174 permanece com ONDA-027; specs de voz órfãs devem ser reconciliadas quando a lineage B-07 for mergeada ou explicitamente descartadas.
- Stryker: evidência sustenta a recomendação T06 (uso pontual em módulos determinísticos) — dealClosure agora é exemplo de módulo maduro (90.77%, sobreviventes equivalentes documentados).

**Veredito da onda (execução): CONCLUÍDO com dependências registradas** — PEND-173 evidenciado; PEND-174 bloqueado por ownership ONDA-027; mutation testing re-executado com melhoria real e honesta.
