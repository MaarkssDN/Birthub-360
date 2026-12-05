# RELATÓRIO — ONDA-021 · TRANSPLANTE + COMMIT do entregável P2

- Agente / Onda / Branch: 50 — Atlas (executor) · ONDA-021-P2 transplante · `onda-021/p2-integracoes-transplante`
- Runtime executor: Claude Code (Desktop), sessão filha do Agente 00 · Regime EXECUÇÃO
- Data: 2026-11-30, 16:01–16:30 -03:00
- Lock: `.agents/MISSAO_ATIVA-ONDA-021-TRANSPLANTE.md` → ENCERRADA
- Checkpoint: `.agents/runs/20261130-onda-021-transplante-1.md`
- Método: `.agents/handoffs/00-para-executor-021-transplantacao.md` + RUNBOOK-AMBIENTE-WINDOWS-WORKTREES §4

## Resultado

| Item | Valor |
|---|---|
| **SHA novo** | `145f97c4573f2373d96f616f8e8e6972fa2eb818` |
| Base | `ecacbde607223f1515f7c5fc61343617b40e3b92` |
| Worktree | `D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes-v2` |
| Diff | 17 arquivos, 223 inserções, 49 deleções |
| `npx tsc --noEmit` | exit 0 |
| vitest (vitest.unit.config.ts, 22 arquivos) | **22/22 arquivos, 237/237 testes** (113,9 s), exit 0 |
| `npx biome check` (17 arquivos) | exit 0, "Checked 7 files, No fixes applied" (a config do biome ignora os 10 testes) |
| Worktree frágil | intacta: HEAD `ecacbde607`, 12.832 `D` + 12.826 `??` antes e depois |

Nenhum push, merge, deploy, reset, clean, stash, prune ou gc. Nenhum lock do git removido.

## Suposições

- O entregável é o conjunto de arquivos cujo conteúdo difere de `ecacbde607` ignorando CR no fim de linha.
  Diferenças só de CRLF/LF vêm do checkout Windows (`core.autocrlf=true`) e não fazem parte da correção.
- As 6 ausências reais na working tree frágil (`.vscode/extensions.json`, `.vscode/settings.json`,
  `assets/.aistudio/.gitignore`, `public/design-lab/identidade-v2/_baseline-v2.0/v2.0-entregue.tar.gz`,
  `scripts/test-swarm.ts`, `skills-lock.json`) não foram reivindicadas pelo relatório 021, então não foram transplantadas como deleção.

## Plano executado (etapa → critério → resultado)

1. Lock próprio → arquivo criado com EM_EXECUCAO → OK (16:01).
2. Locks do git → `packed-refs.lock`/`AUTO_MERGE.lock`/`index.lock`/`HEAD.lock` ausentes → OK. Pré-existentes
   e fora do health gate: `.git/gk/applied.lock` (27/11), `.git/gk/config.lock` (27/11, GitKraken),
   `.git/objects/maintenance.lock` (25/11, 0 bytes). Não reapareceram; não foram tocados. **Para o 00/humano avaliar.**
3. Extração somente leitura do entregável → bate com a lista do handoff → **17/17, sem divergência** (detalhe abaixo).
4. Manifesto SHA-256 na origem → 17 hashes → OK.
5. `git worktree add ... -b onda-021/p2-integracoes-transplante ecacbde607` → worktree normal → OK.
6. `npm ci --ignore-scripts` (exit 0, 0 TAR_ENTRY_ERROR) + `npx prisma generate` (client gerado) → OK.
7. Health gate `worktree-health.sh <v2> ecacbde607` → **APROVADO** (12 PASS).
8. `cp -p` dos 17 caminhos → `sha256sum -c` → **17/17 OK**; `git status` mostra exatamente 17 ` M`.
9. `git add -- <caminho>` um a um → 17 staged, 0 sobras → diff 223+/49− = soma do diff medido na origem (sem churn de EOL).
10. tsc + vitest → verdes (tabela acima).
11. Commit na branch nomeada → `145f97c457`; `git status` limpo depois.

## Extração do entregável (por que o `git status` sozinho não servia)

A worktree frágil tem o índice vazio: `git status --porcelain --untracked-files=all` = 12.832 `D ` + 12.826 `??`
(toda a árvore aparece como untracked). Comandos, todos de leitura:

- `git ls-tree -r HEAD` × `git hash-object --stdin-paths` dos 12.826 untracked → 116 MOD, 3 NEW, 9 MISSING.
  Os 3 NEW e 3 dos MISSING são `public/tools/social-selling/*.html` (aspas no porcelain; blobs idênticos a HEAD, conferido).
- Para cada MOD: `git show HEAD:<p>` × arquivo com `git diff --no-index --ignore-cr-at-eol --numstat`
  → 99 só EOL; **17 com mudança real**.

## Manifesto SHA-256 (origem = cópia, bytes da working tree, CRLF)

```
d592ee013967a47f6e600d1b1820d92f936a0b61091c5feb6a6fcade834e20d7  src/bootstrap/workers.ts
fda8c92f07b2b23c69deb43afa15927f216ce15fa6bdde847c2253e57bdcf1e5  src/features/ai-voice/server/autonomousSdr.service.ts
5ab4cccb04e96e4fab71a8acb5b0e3e645b3b566b464ba3a7411f381d02c000f  src/features/integrations/bitrix/hubTasks.routes.ts
c75c0b3a8c4ac3aa50da4a3e690bb4a8f7f131c4264956ca684d34a80779da62  src/features/integrations/bitrix/service/hubTasks.service.ts
da5da84814a247e3194b05b3dde3d29274e0f06dedc033c7d479f4954a8a378e  src/features/prospecting/services/enrichment.service.ts
510a6147b0b4285e4c4803278457544149ab1c3b493b80d76ebe5efe68ad892b  src/lib/integrations/erp/cnpj.service.ts
35cabd13ef481dcf90a315201e9847f8d67d0e8c4ae88c6fef349e2353840adb  src/shared/contracts/autonomousSdr.contract.ts
8ed71734c59a8ab32a35b30d476d484d094e114a7fac34a177287744cbc8afd0  tests/integration/onda-03/onda03EndToEndFlow.integration.test.ts
90fa7dca704f72fd130396f7a24509630e0b576d5d187b09a915881a30f55389  tests/unit/ai-voice/autonomousSdr.service.test.ts
375e2b02f789012b5b3aeb0d234f7ed22e5b3b97ca30cd8c584e6a66b94c385b  tests/unit/architecture/worker-registry-parity.test.ts
37eeefb5bd503bb9a9741b2c775e2fdf605bc5c38dd1d60ff9c38189607d2a04  tests/unit/features/prospecting/services/enrichment.service.test.ts
5850d689d289d8973ad4f0e35bd3a9c4ebbcb61832c06051318fe6fae45a72df  tests/unit/features/prospecting/services/prospecting.service.dedupe.test.ts
d8524c1a0b5440062d07c82f03f3166eb67ba9e24c7fe57fb758396485aecf4d  tests/unit/features/prospecting/services/prospecting.service.query-planning.test.ts
c42df19ad36730e5278e769b428a889f8dc461dc6db199ef34f1bfd140638eca  tests/unit/features/prospecting/services/prospecting.service.searchExecution.test.ts
dc98bbccf5d8c0e9c892eba4d235608f11cf6e5e199729d81bdf6fa0b2517d71  tests/unit/voice-reconciliation/reconciliacao-forense-12.test.ts
c11416d279da0cddb573c1496903923149fbdd9f7a963c5b4143e7eb5bd6224b  worker-extracoes.ts
8336f95ae6494768977627f08221bee2a1db721e8e01c91537e6c51fdf7e54da  worker.ts
```

O blob commitado é LF (normalização `core.autocrlf=true` no `git add`); por isso o hash do blob difere do SHA-256 acima,
mas o conteúdo ignorando EOL é o mesmo (diff staged 223+/49− = diff medido na origem).

## Os 22 arquivos de teste executados

O relatório 021 não lista os caminhos; foram reconstruídos pelos nomes e contagens dele, e o total bateu (237):
bitrix.webhook, bitrix.webhook.e2e, bitrixWebhook.queue, outboundSync, extraction, extractionSpool (`src/features/integrations/bitrix/**/__tests__`);
cnpjDiscovery; enrichment.service (`src/.../__tests__` e `tests/unit/...`); cnpj.util; prospecting.service.{dedupe,query-planning,searchExecution};
autonomousSdr.service; reconciliacao-forense-12; worker-registry-parity; bitrixEventMeshBridge; PrismaCalendarSchedulerPort;
erp/cnpj.service; hubTasks.service; ExternalCrmProviders; onda03Contracts.

Comando: `npx vitest run --config vitest.unit.config.ts <22 arquivos>` → `Test Files 22 passed (22) · Tests 237 passed (237)`.

## Não executado

- `tests/integration/onda-03/onda03EndToEndFlow.integration.test.ts` (alterado e commitado): suíte de integração, fora dos 22
  de referência; exige ambiente de integração (banco). NÃO EXECUTADO, como no relatório 021.
- `npm run lint` completo e gates de integração (`test:architecture`, `test:integration`, `test:e2e`, `build`): fora do escopo
  da transplantação; NÃO EXECUTADOS.

## Problemas fora do escopo / riscos

- Locks antigos `.git/gk/*.lock` e `.git/objects/maintenance.lock` (ver etapa 2).
- `worker.ts`, `worker-extracoes.ts`, `src/bootstrap/workers.ts` são entrypoints compartilhados com o 23 (Pina): ondas que
  registrem workers devem rebasar sobre `145f97c457`.
- A worktree frágil `wt-integracoes` e a branch `onda-021/p2-integracoes` continuam existindo; a remoção delas é decisão
  do 00/humano depois do parecer do 09.
- Pendências herdadas da 021 (replay de fila, inventário Redis, contagem de CNPJs, `fallback-event-%`) continuam fora.

## Handoffs abertos

Nenhum novo. A auditoria do 09 sobre o SHA `145f97c457` já está prevista no handoff de origem.

## Aprendizado reutilizável

Em worktree index-only o `git status` lista a árvore inteira como `??`. Para isolar o entregável: comparar
`git hash-object --stdin-paths` com `git ls-tree -r HEAD` e, nos divergentes, `git diff --no-index --ignore-cr-at-eol`
contra `git show HEAD:<p>`. Isso separa mudança real de ruído de CRLF sem tocar no índice.
