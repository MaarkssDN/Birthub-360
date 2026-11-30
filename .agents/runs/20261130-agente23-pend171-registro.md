# RUN — AGENTE 23 (PINA) · PEND-171 residual: registro do worker `bitrixDriftScan`

- Data: 2026-11-30
- Missão: B360-AGENTE23-PEND171-REGISTRO-20261130 (lock `.agents/MISSAO_ATIVA-AGENTE-23-20261130-PEND171-REGISTRO.md`)
- Branch: `handoff/59-drift-monitor-bitrix-v2`
- Worktree: `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2` (HEAD pré-trabalho `054003993ac1d48df4046dbda82d4acece213b80` — verificado, `git status` limpo)
- Commit criado: **`41a945df80dfa82c4bf93350674992baacd5711a`** — `feat(bitrix): registrar worker bitrixDriftScan no bootstrap (PEND-171)`

## Arquivos alterados (commit `41a945df80`)

1. `src/bootstrap/workers.ts` (+10 linhas):
   - Import de `createBitrixDriftScanWorker`/`scheduleBitrixDriftScanJob` de `../features/integrations/bitrix/jobs/bitrixDriftScan.worker.js`, posicionado em ordem alfabética antes de `bitrixExtractionPurge.worker.js` (ordem desejada pelo `biome check` organizeImports).
   - Campo `bitrixDriftScanWorker: CloseableWorker` em `EmbeddedWorkersHandle` — o shutdown (`src/bootstrap/shutdown.ts`) deriva a lista de workers do handle, então o `.close()` no encerramento é automático.
   - Criação `bitrixDriftScanWorker: embeddedWorkersEnabled ? createBitrixDriftScanWorker() : null` no handle (mesmo guard dos demais).
   - `scheduleBitrixDriftScanJob().catch(...)` dentro do bloco `if (embeddedWorkersEnabled)`, replicando o padrão `scheduleBitrixExtractionPurgeJob` (o schedule já retorna cedo se `!connection`, e o guard externo cobre Redis offline).
2. `.agents/MISSAO_ATIVA-AGENTE-23-20261130-PEND171-REGISTRO.md` (lock da missão, commitado junto).

## Evidências de verificação

- `npx tsc --noEmit`: **1 erro, PRÉ-EXISTENTE** — `src/features/cadence/infra/PrismaCalendarSchedulerPort.ts(75,9)` TS2322 (`googleEventId: string | null` vs `string`). Arquivo intocado por esta missão; já documentado como pré-existente pelos commits anteriores da branch (`941f98a09c`, `054003993a`). Nenhum erro em `workers.ts` ou nos arquivos do drift scan.
- `npx biome format src/bootstrap/workers.ts`: limpo ("No fixes applied").
- `npx biome lint src/bootstrap/workers.ts`: limpo.
- `npx biome check src/bootstrap/workers.ts`: reporta `assist/source/organizeImports` — **violação PRÉ-EXISTENTE** do arquivo inteiro (imports já estavam fora de ordem em HEAD; o diff do biome reordena dezenas de imports não relacionados). O projeto gateia por `biome lint` + `biome format` (scripts `lint`/`format:check`), ambos verdes. A posição do novo import segue a ordem que o organizeImports desejaria.
- `npx vitest run -c vitest.unit.config.ts tests/unit/bootstrap/workers.test.ts`: **2/2 verde** (ruído `NOAUTH HELLO` no stderr vem de módulos ioredis reais não mockados — pré-existente).
- `npx vitest run -c vitest.unit.config.ts tests/unit/architecture/worker-registry-parity.test.ts`: **3/4 verde** — o caso "importado em src/bootstrap/workers.ts (modo embutido)" agora PASSA (era o gap desta missão).

## Pendências / handoffs

1. **`worker.ts` (processo dedicado — PRODUÇÃO) ainda NÃO registra `createBitrixDriftScanWorker`.** O teste de paridade falha exatamente nesse entrypoint:
   > `1 worker(s) com fábrica createXWorker não estão importados em worker.ts: - createBitrixDriftScanWorker (src/features/integrations/bitrix/jobs/bitrixDriftScan.worker.ts)`
   
   Consequência: em produção (`npm run build:worker` → `dist/worker.cjs`, `start:worker`), o worker de drift **não será criado nem o cron de 6h agendado** — `src/bootstrap/workers.ts` só roda no modo embutido (`ENABLE_EMBEDDED_WORKERS=true`), que é bloqueado em produção por `src/lib/queue/redis.ts`. Ou seja, **o objetivo final do PEND-171 (scan executar em produção) ainda NÃO está completo** — falta o registro espelhado em `worker.ts` (import + `const bitrixDriftScanWorker = createBitrixDriftScanWorker()` + entrada em `workers[]` + `await scheduleBitrixDriftScanJob()` no callback de schedules, replicando `bitrixExtractionPurge`).
   
   **Não executei essa edição porque a missão proibia explicitamente tocar em qualquer arquivo além de `src/bootstrap/workers.ts`** (e `.agents/`). Recomendo missão de follow-up de ~5 linhas em `worker.ts` — o diff exato está descrito acima; o owner do entrypoint deve confirmar (possivelmente o mesmo Agente 23, dado que workers BullMQ são seu domínio).
2. Erro tsc pré-existente em `PrismaCalendarSchedulerPort.ts` — fora do escopo, já conhecido.
3. `biome check` (organizeImports) do arquivo permanece não-conforme por dívida pré-existente — se o gate de CI rodar `biome check` (e não só `lint`+`format`), será preciso uma missão de organização de imports de `workers.ts`.

## Conformidade

- Sem push/merge/deploy/force-push/reset/clean/prune/gc. Sem toque no checkout principal. Sem `git add -A` (add por lista explícita). Nenhum lock/worktree de outro agente removido.
