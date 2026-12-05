# POS3-04-ENV-IT — Testes de integração das transições de estágio + ambiente isolado PG/Redis

**Agente:** 04 — Téo (Testes de Integração e Contratos, Squad 00)
**Branch:** `agente/04-env-isolado-s00` (worktree `wt-04-env`, base `1e1ecb76b`)
**Data:** 2026-11-26
**Status:** ⚠️ **BLOQUEADO-POR-AMBIENTE** — testes escritos e prontos; Postgres/Redis efêmeros
indisponíveis nesta máquina e `node_modules` em reinstalação. Nenhum teste foi executado;
não há aprovação fingida.

## 1. O que foi entregue

### 1.1 Testes de integração novos

`tests/integration/crm360-stage-transitions.test.ts` (novo, ~420 linhas, 11 testes) — cobre o
contrato do handoff `42→04` contra **Postgres real + RLS real** (mesmo padrão de
`tests/integration/dealClosureGate.test.ts`: `requestContext`/`asOrg`/`withRlsBypass`,
organização isolada por `RUN_ID`, `PrismaCrm360Repository` + `StripeChargeAdapter` reais,
`ensureDefaultPipelines` para provisionar os funis default):

| # | Cenário | Contrato assertado |
|---|---------|--------------------|
| 1 | Lead move dentro do Funil de Leads | status/probability/pipelineStageId + `LeadStageHistory` (entrada aberta) |
| 2 | Negócio fecha em "Negócios Perdidos" e reabre em "Proposta Enviada" | `closedAt` setado ao fechar e **limpo** ao reabrir; 2 linhas de histórico, `exitedAt` coerente |
| 3 | `expectedCloseDate` válida | `expectedCloseAt` gravado + `LeadFieldChange` (`field=expectedCloseAt`, `source=crm360`) |
| 4 | Negócio + `stageId` do Funil de Leads | **AppError 400**, `funnel`/`status`/etapa inalterados (bug original: negócio sumia do forecast) |
| 5 | Lead + `stageId` do Funil de Negócios | **AppError 400**, registro continua Lead (bug original: virava negócio sem `convertLead`) |
| 6 | Etapa customizada sem `leadStatus` | **AppError 400** (status divergiria da etapa) |
| 7 | `expectedCloseDate` inválida (`new Date('lixo')`, mesmo caminho do controller) | **AppError 400** (antes `Invalid Date` → 500 no Prisma) |
| 8 | Registro soft-deleted em `updateLeadStage` | rejeita (P2025), sem mutação |
| 9 | `convertLead` feliz + em registro já Negócio (estado "sujo": fechado, etapa tardia) + soft-deleted | converte com timeline `conversion` + histórico; **409** sem reset de etapa/`closedAt`/timeline espúria; soft-deleted rejeitado |

**Dependência de merge (IMPORTANTE):** os testes assertam o comportamento corrigido pelo
Agente 42 (`agente/42-stage-transitions-s40`, commit `6069e6ae3`). Na base `1e1ecb76b` os
casos 4–9 **falham por design** — são a prova de regressão. Rodar somente após o merge do
branch do 42 na linha de integração (ou fazer rebase deste branch sobre ele).

### 1.2 Ambiente efêmero — reuso, sem duplicação de harness

Agente 02 (Bento) trabalha em paralelo em `agente/02-env-harness-s00` no harness PG/Redis —
**nada de harness novo foi criado**. O provisionamento existente já cobre o necessário:

- `scripts/test/prepare-integration-env.js` (rodado por `pretest:integration`) sobe os
  containers ausentes (`birthhub_postgres` :5434, `birthhub_redis` :6379,
  `birthhub_meilisearch` :7701-test), espera `pg_isready`, cria o banco de teste isolado e
  aplica `scripts/db/create-app-role.sql` + seed de compliance idempotente.
- `getEffectiveTestDatabaseName()` já suporta banco dedicado por worktree via
  `TEST_DATABASE_URL`/`DATABASE_URL` — atendendo ao prefixo `pos3_04_` da missão **sem
  alterar código** (ver runbook §3).
- Trava `assertTestDatabaseSafety` exige sufixo `_test` no nome do banco — usar
  `pos3_04_stage_transitions_test` (válido).

## 2. Bloqueio de ambiente — evidências

| Verificação | Resultado |
|---|---|
| `docker version` / `docker context ls` (Git Bash e PowerShell) | `docker.exe` bloqueado: *"Uma política de Controle de Aplicativo bloqueou este arquivo"* (WDAC/AppLocker) |
| Serviços Docker (`com.docker*`, `dockerd`) | nenhum serviço instalado/rodando |
| `C:\Program Files\Docker`, `%LOCALAPPDATA%\Programs\DockerDesktop` | inexistentes (Docker Desktop não está nesta máquina) |
| `DOCKER_HOST` / daemon remoto `tcp://192.168.0.116:2375` | `Test-NetConnection` → **False** (handoff `00-para-10` documenta que a exposição foi restrita/removida) |
| Portas localhost 5434 / 6379 / 5432 / 7701 | todas **fechadas** (Test-NetConnection False) |
| `node_modules` | **reinstalação em andamento** no checkout principal (junction): `vitest` sem `package.json`/bin, `typescript/lib` vazio, `biome.exe` → "Device or resource busy". `npx vitest`/`tsc`/`biome` indisponíveis |

Portanto: **não foi possível subir Postgres/Redis efêmeros nem executar nenhuma suíte** —
incluindo as 3 suítes de cadência pendentes (`cadenceRun.worker.test.ts`,
`cadence-start.routes.test.ts`, `cadence-schedule-meeting.routes.test.ts`) e as demais de
`vitest.integration`. Resultado real: **0 testes executados**.

## 3. Runbook — como rodar quando o ambiente existir

Pré-requisito: Docker funcional (Docker Desktop ou `DOCKER_HOST` alcançável) e
`node_modules` estável.

```bash
# 1) Subir stack efêmera (postgres :5434, redis :6379, meilisearch-test :7701)
#    — o pretest:integration faz isso automaticamente via prepare-integration-env.js.
#    Se preferir subir manualmente:
docker compose -f docker-compose.yml -f docker-compose.postgres-local.yml up -d postgres redis

# 2) Banco dedicado deste trabalho (prefixo pos3_04_, sufixo _test exigido pela trava):
export TEST_DATABASE_URL="postgresql://prospector_app:prospector_app_pass@localhost:5434/pos3_04_stage_transitions_test"
export DATABASE_URL="$TEST_DATABASE_URL"
export DIRECT_URL="postgresql://prospector_migrator:prospector_migrator_pass@localhost:5434/pos3_04_stage_transitions_test"

# 3) Preparar .env.test/ambiente + migrate deploy + suíte (pretest:integration roda sozinho):
npm run test:integration -- tests/integration/crm360-stage-transitions.test.ts \
  tests/integration/cadenceRun.worker.test.ts \
  tests/integration/cadence-start.routes.test.ts \
  tests/integration/cadence-schedule-meeting.routes.test.ts
```

Notas:
- `dotenv`/`dotenv-cli` **não sobrescrevem** variáveis já exportadas — os `export` acima têm
  precedência sobre `.env.test` tanto no `vitest.integration.config.ts` quanto no
  `prisma migrate deploy` do `pretest:integration`. O `.env.test` (junction, compartilhado)
  **não foi alterado**.
- Se `DOCKER_HOST` for remoto, o harness já reescreve os hosts para o host do daemon — mas só
  na criação do `.env.test`; com `.env.test` existente, ajustar as URLs manualmente (ou usar
  os exports acima já com o host correto).
- Sem Docker local nem remoto, a alternativa é o job de CI (`ci.yml` usa service containers
  pgvector/pgvector:pg17 + redis:7-alpine) — os testes novos rodam lá sem mudança.

## 4. Verificações estáticas realizadas

- Leitura integral do diff do Agente 42 (`6069e6ae3`) e do contrato resultante em
  `PrismaCrm360Repository.updateLeadStage`/`convertLead` — os asserts batem com as mensagens/
  status (`AppError` 400 cross-funnel, 400 `leadStatus` nulo, 400 data inválida, 409
  convertLead, `deletedAt: null` nos três pontos).
- Padrão de fixture copiado de `tests/integration/dealClosureGate.test.ts` (mesmo org isolada
  por RUN_ID, mesma ordem de cleanup; `TimelineEvent.lead` é `onDelete: Restrict`, então
  `timelineEvent` é deletado antes de `lead` no `afterEach`).
- `vitest`/`tsc`/`biome` **não executáveis** (node_modules em reinstalação + sem Docker) —
  limitação registrada, sem falso verde. Revisão foi estritamente estática.

## 5. Handoffs emitidos

- `.agents/handoffs/onda-4/04-para-00-stage-transitions-dependencia-merge-42.md` — ordem de
  merge obrigatória (testes novos só ficam verdes após `agente/42-stage-transitions-s40`).
- `.agents/handoffs/onda-4/04-para-00-ambiente-pg-redis-bloqueado-windows.md` — bloqueio de
  ambiente com evidências (App Control bloqueia docker.exe; sem daemon; portas fechadas) e o
  runbook §3 para destravar.
- Nenhuma falha de produto nova encontrada (não foi possível executar). Handoffs a 42/44/11/12
  ficam pendentes até a primeira execução real.

## 6. Arquivos

| Arquivo | Ação |
|---|---|
| `tests/integration/crm360-stage-transitions.test.ts` | **novo** |
| `.agents/runs/pos3-04-env-it.md` | **novo** (este relatório) |
| `.agents/handoffs/onda-4/04-para-00-*.md` | **novos** (2 handoffs) |
