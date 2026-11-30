# RUN — AGENTE 23 (PINA) · PEND-171 residual: registro do worker `bitrixDriftScan`

- Data: 2026-11-30
- Missão: B360-AGENTE23-PEND171-REGISTRO-20261130 (lock `.agents/MISSAO_ATIVA-AGENTE-23-20261130-PEND171-REGISTRO.md`)
- Branch: `handoff/59-drift-monitor-bitrix-v2`
- Worktree: `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2` (HEAD pré-trabalho `054003993ac1d48df4046dbda82d4acece213b80` — verificado, `git status` limpo)
- Commit criado: **`41a945df80dfa82c4bf93350674992baacd5711a`** — `feat(bitrix): registrar worker bitrixDriftScan no bootstrap (PEND-171)`
- **Follow-up (mesma missão, escopo ampliado autorizado pelo orquestrador):** commit **`dc2fc24b2fc705f403984851a50c42efcd53571f`** — `feat(bitrix): registrar bitrixDriftScan no worker.ts de producao (PEND-171)` — registra o worker no entrypoint dedicado `worker.ts`, fechando a pendência §1 abaixo e o gate de paridade.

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

## Follow-up — registro em `worker.ts` (commit `dc2fc24b2f`, 2026-11-30)

O orquestrador autorizou a edição de `worker.ts` (raiz do repo — entrypoint do processo dedicado, o que roda em produção). Alterações, replicando `bitrixExtractionPurge`:

- Import de `createBitrixDriftScanWorker`/`scheduleBitrixDriftScanJob` (após o import de `bitrixExtractionPurge.worker.js`).
- `const bitrixDriftScanWorker = createBitrixDriftScanWorker();` em `start()`.
- `{ name: 'bitrix-drift-scan', worker: bitrixDriftScanWorker }` em `workers[]` (o `startWorkerServer` fecha todos no shutdown).
- `await scheduleBitrixDriftScanJob();` no callback de schedules (após `scheduleBitrixExtractionPurgeJob()`).

Evidências do follow-up:

- `npx vitest run -c vitest.unit.config.ts tests/unit/architecture/worker-registry-parity.test.ts tests/unit/bootstrap/workers.test.ts`: **6/6 verde — parity 4/4** (incluindo o caso `worker.ts (processo dedicado)`) e workers.test 2/2.
- `npx tsc --noEmit`: apenas o mesmo erro pré-existente de `PrismaCalendarSchedulerPort.ts` (inalterado).
- `npx biome format worker.ts` / `biome lint worker.ts`: o Biome **ignora `worker.ts`** ("paths were provided but ignored") — o arquivo está fora do escopo do Biome do projeto (`lint`/`format` só cobrem `src`); a edição segue o estilo do arquivo (mesmo padrão dos imports vizinhos).
- Diff do commit `dc2fc24b2f`: somente `worker.ts` (+8/−1) e o lock.

## Pendências / handoffs

1. ~~`worker.ts` não registra `createBitrixDriftScanWorker`~~ — **RESOLVIDO no commit `dc2fc24b2f`** (ver seção follow-up acima). O scan de drift agora está registrado nos DOIS entrypoints e executará em produção (worker dedicado) e no modo embutido. PEND-171 residual concluído.
2. Erro tsc pré-existente em `PrismaCalendarSchedulerPort.ts` — fora do escopo, já conhecido.
3. `biome check` (organizeImports) de `src/bootstrap/workers.ts` permanece não-conforme por dívida pré-existente — se o gate de CI rodar `biome check` (e não só `lint`+`format`), será preciso uma missão de organização de imports de `workers.ts`.

## Conformidade

- Sem push/merge/deploy/force-push/reset/clean/prune/gc. Sem toque no checkout principal. Sem `git add -A` (add por lista explícita). Nenhum lock/worktree de outro agente removido.
