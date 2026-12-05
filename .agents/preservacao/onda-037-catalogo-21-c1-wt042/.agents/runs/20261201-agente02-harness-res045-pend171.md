# Relatório Técnico — Agente 02 (Bento · Test Harness & Ambiente de Execução)
**Missão:** `RES-045-04` (desbloqueio/diagnóstico dos testes `PEND-180`) + evidência dinâmica `PEND-171`  
**Data:** 2026-12-03 (continuação da sessão iniciada em 2026-12-01)  
**Modo de execução:** Somente leitura nas worktrees (`D:\Github\Birthub-360-worktrees\onda-045-pend180` e `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2`), execução estritamente em série (`1` arquivo por vez), sem `npm ci`, sem edição de código ou commits.

---

## 1. Resumo Executivo

1. **Causa raiz comprovada do timeout no Vitest 4.1.12 (`RES-045-04`):**
   - Em `node_modules/vitest/dist/chunks/cli-api.B0Pz1_R7.js:2861`, o timeout de boot de worker é hardcoded em `const START_TIMEOUT = 6e4;` (**60.000 ms**, não configurável via `--hookTimeout` nem `--testTimeout`) e aplicado em `PoolRunner.start()` (`linha 2973`).
   - Arquivos sem diretiva `// @vitest-environment node` herdam `environment: 'jsdom'` de `vitest.unit.config.ts:30`. Nos pools `threads` e `forks`, o worker inicializa o ambiente `jsdom` **antes** de responder `{ type: "started" }` ao processo pai.
   - Nesta estação (`22.9 GB` RAM total / `3.4 GB` livres no momento da execução, `112` diretórios em `D:\Github\Birthub-360-worktrees`, cada worktree com `node_modules` físico separado sem junction), o cold-load de `jsdom` a partir de `onda-045-pend180\node_modules` excedeu `60s`, disparando `[vitest-pool-runner]: Timeout waiting for worker to respond` tanto em `--pool=forks` quanto em `--pool=threads`.
   - Sob `--pool=vmThreads`, o worker responde `{ type: "started" }` antes de montar o contexto `jsdom` (`environment 149.62s`), contornando `START_TIMEOUT`, **porém falha** em `tests/mocks/setup.ts` → `tests/mocks/server.ts:1:1` → `node_modules/@mswjs/interceptors/src/interceptors/fetch/utils/brotli-decompress.ts:3:0` com `ReferenceError: TransformStream is not defined`, porque o contexto VM de `jsdom` no `vmThreads` não expõe `TransformStream`.
2. **Resultado `PEND-180` (`onda-045/pend180-pii-auditlog-dlq` @ `5e1c374a4e3dd3748d47197e872ccf72b1f5f071`):**
   - **2/4** arquivos rodaram **100% fiéis** ao `vitest.unit.config.ts` (ambos possuem `// @vitest-environment node`):
     - `tests/unit/lib/security/auditSanitizer.test.ts`: **PASS 6/6** (`EXIT=0`)
     - `tests/unit/lib/loggerPiiMask.test.ts`: **PASS 6/6** (`EXIT=0`)
   - **2/4** arquivos (`deadLetter.test.ts` e `audit.unit.test.ts`, ambos herdando `jsdom`) **falharam no boot de worker** sob `vitest.unit.config.ts` padrão após 3 (`forks`, `vmThreads`, `threads`) e 2 (`forks`, `threads`) estratégias distintas de pool (`AGENTS.md §10`).
   - Em **execução diagnóstica secundária** com `--environment=node` (sem alterar arquivos do repositório), **ambos passaram integralmente**:
     - `tests/unit/lib/queue/deadLetter.test.ts`: **PASS 8/8** (`4.91s`, `EXIT=0`)
     - `src/lib/audit/__tests__/audit.unit.test.ts`: **PASS 3/3** (`2.01s`, `EXIT=0`)
   - **Implicação honesta:** a lógica e os mocks dos 4 arquivos de `PEND-180` estão íntegros (**23/23 testes passando**), mas sob `environment: 'jsdom'` sem alteração de diretiva, `deadLetter.test.ts` e `audit.unit.test.ts` seguem dependentes de runner CI limpo (ou adição futura de `// @vitest-environment node` fora desta missão somente leitura).
3. **Resultado `PEND-171` (`handoff/59-drift-monitor-bitrix-v2` @ `a3c425a5a5abe1730878d314f9bc431366fd719e`):**
   - Todos os **8 arquivos** verificados passaram **100% sob `environment: 'jsdom'` padrão** de `vitest.unit.config.ts` (sem `--environment=node`), totalizando **40/40 testes PASS**, quando executados em série com `--pool=threads` (e/ou `--pool=forks` onde aplicável).
   - Achado importante de harness em `tests/unit/bootstrap/workers.test.ts`: falhou sob `--pool=forks` (`Cannot find module './tracestate-impl'` via `@opentelemetry/api` ← `prom-client`), mas **passou 2/2** sob `--pool=threads` (o pool configurado em `vitest.unit.config.ts`).

---

## 2. Diagnóstico Ambiental e Integridade das Worktrees

- **Runtime:** Node `v22.23.5`, Vitest `4.1.12` (`win32-x64`), Vite `6.4.5`, esbuild `0.25.12`.
- **Recursos observados:** `22.9 GB` RAM total, `3.4 GB` RAM física livre; drive `D:` com `251.9 GB` usados / `212.86 GB` livres; `112` diretórios em `D:\Github\Birthub-360-worktrees`.
- **Integridade das worktrees antes e depois das execuções (`git status --short` vazio em ambas):**
  - `D:\Github\Birthub-360-worktrees\onda-045-pend180`: branch `onda-045/pend180-pii-auditlog-dlq`, `HEAD = 5e1c374a4e3dd3748d47197e872ccf72b1f5f071`, `node_modules` físico próprio.
  - `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2`: branch `handoff/59-drift-monitor-bitrix-v2`, `HEAD = a3c425a5a5abe1730878d314f9bc431366fd719e`, `node_modules` físico próprio.

---

## 3. Parte 1 — `PEND-180` (`RES-045-04`) em `onda-045-pend180`

### 3.1 Tabela Consolidada

| Arquivo | Ambiente no arquivo | Comando / Estratégia | Resultado | Contagem | Duração Vitest |
|---|---|---|---|---|---|
| `tests/unit/lib/security/auditSanitizer.test.ts` | `@vitest-environment node` | `--pool=forks --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **PASS** (`EXIT=0`) | **6 passed / 0 failed** (1 file) | `85.12s` (setup `80.04s`, tests `1.12s`) |
| `tests/unit/lib/loggerPiiMask.test.ts` | `@vitest-environment node` | `--pool=forks --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **PASS** (`EXIT=0`) | **6 passed / 0 failed** (1 file) | `117.51s` (transform `90.88s`, setup `24.72s`, tests `1.35s`) |
| `tests/unit/lib/queue/deadLetter.test.ts` | Padrão (`jsdom`) | Estratégia 1: `--pool=forks --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **FAIL** (`EXIT=1`) | `no tests` (1 error) | `60.59s` (`Timeout waiting for worker to respond`) |
| `tests/unit/lib/queue/deadLetter.test.ts` | Padrão (`jsdom`) | Estratégia 2: `--pool=vmThreads --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **FAIL** (`EXIT=1`) | `no tests` (1 failed suite) | `287.66s` (`environment 149.62s`; `TransformStream is not defined` em `msw`) |
| `tests/unit/lib/queue/deadLetter.test.ts` | Padrão (`jsdom`) | Estratégia 3: `--pool=threads --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **FAIL** (`EXIT=1`) | `no tests` (1 error) | `60.08s` (`Timeout waiting for worker to respond`) |
| `tests/unit/lib/queue/deadLetter.test.ts` | Diagnóstico `--environment=node` | `--environment=node --pool=forks --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **PASS (diagnóstico)** (`EXIT=0`) | **8 passed / 0 failed** (1 file) | `4.91s` (setup `2.13s`, tests `84ms`) |
| `src/lib/audit/__tests__/audit.unit.test.ts` | Padrão (`jsdom`) | Estratégia 1: `--pool=forks --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **FAIL** (`EXIT=1`) | `no tests` (1 error) | `60.27s` (`Timeout waiting for worker to respond`) |
| `src/lib/audit/__tests__/audit.unit.test.ts` | Padrão (`jsdom`) | Estratégia 2: `--pool=threads --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **FAIL** (`EXIT=1`) | `no tests` (1 error) | `164.00s` (`Timeout waiting for worker to respond`) |
| `src/lib/audit/__tests__/audit.unit.test.ts` | Diagnóstico `--environment=node` | `--environment=node --pool=forks --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000` | **PASS (diagnóstico)** (`EXIT=0`) | **3 passed / 0 failed** (1 file) | `2.01s` (setup `1.42s`, tests `49ms`) |

### 3.2 Detalhamento Exato dos Testes que Passaram em `PEND-180`

- **`tests/unit/lib/security/auditSanitizer.test.ts` (`6/6`, config fiel):**
  - `mascara PII em strings preservando a estrutura JSON` (`1092ms`)
  - `redacta valores de chaves sensíveis em qualquer profundidade` (`3ms`)
  - `preserva tipos primitivos, arrays e Date` (`5ms`)
  - `mascara PII em campos enumeráveis de instâncias de classe (gap do parecer 09)` (`1ms`)
  - `instância de classe não serializável vira placeholder, nunca vaza` (`2ms`)
  - `corta ciclos e profundidade excessiva sem lançar` (`3ms`)
- **`tests/unit/lib/loggerPiiMask.test.ts` (`6/6`, config fiel):**
  - `mascara CPF, CNPJ, e-mail e telefone em texto livre` (`1325ms`)
  - `não altera strings sem PII` (`2ms`)
  - `sanitiza mensagem de Error (err.message/err.stack)` (`3ms`)
  - `sanitiza objetos aninhados` (`1ms`)
  - `respeita profundidade máxima sem quebrar` (`3ms`)
  - `preserva objetos não-plain (Date, Buffer, Map, Set, instâncias)` (`2ms`)
- **`tests/unit/lib/queue/deadLetter.test.ts` (`8/8`, somente diagnóstico `--environment=node`):**
  - `isFinalAttempt` (3 casos: `51ms`, `2ms`, `1ms`)
  - `failure state` (1 caso: `9ms`)
  - `recordDeadLetter` (4 casos: `5ms`, `4ms`, `3ms`, `1ms`)
- **`src/lib/audit/__tests__/audit.unit.test.ts` (`3/3`, somente diagnóstico `--environment=node`):**
  - `should call prisma.auditLog.create with correct data` (`38ms`)
  - `mascara PII em beforeState/afterState antes de persistir em details` (`4ms`)
  - `redacta chaves sensíveis e preserva campos forenses de audit` (`2ms`)

### 3.3 Causa Raiz Detalhada das Falhas sob `jsdom` em `onda-045-pend180`

- **Erro 1 (`forks` e `threads`):**
  ```text
  Error: [vitest-pool]: Failed to start forks|threads worker for test files ...
   ❯ node_modules/vitest/dist/chunks/cli-api.B0Pz1_R7.js:3532:94
  Caused by: Error: [vitest-pool-runner]: Timeout waiting for worker to respond
   ❯ Timeout.<anonymous> node_modules/vitest/dist/chunks/cli-api.B0Pz1_R7.js:3108:58
  ```
  `PoolRunner.start()` usa `START_TIMEOUT = 6e4` (`cli-api.B0Pz1_R7.js:2861`). Nenhum parâmetro de CLI altera `START_TIMEOUT`. Como `deadLetter.test.ts` e `audit.unit.test.ts` não possuem `// @vitest-environment node`, o worker tenta carregar `jsdom` a partir de `D:\Github\Birthub-360-worktrees\onda-045-pend180\node_modules` antes de emitir `{ type: "started" }` e estoura 60s.
- **Erro 2 (`vmThreads`):**
  ```text
  ReferenceError: TransformStream is not defined
   ❯ node_modules/@mswjs/interceptors/src/interceptors/fetch/utils/brotli-decompress.ts:3:0
   ❯ tests/mocks/server.ts:1:1
  ```
  `tests/mocks/setup.ts:17` importa `./server` (`msw/node`), incompatível com o contexto VM de `jsdom` criado pelo pool `vmThreads`.

---

## 4. Parte 2 — Evidência Dinâmica `PEND-171` em `handoff-59-drift-monitor-v2`

Todos os comandos abaixo foram executados em `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2` (`HEAD a3c425a5a5abe1730878d314f9bc431366fd719e`) usando `vitest.unit.config.ts` **sem override de ambiente** (`environment: 'jsdom'`):

```powershell
node .\node_modules\vitest\vitest.mjs run -c vitest.unit.config.ts --pool=<forks|threads> --no-file-parallelism --maxWorkers=1 --hookTimeout=120000 --testTimeout=120000 --reporter=verbose <arquivo>
```

| Arquivo | Pool | Resultado | Contagem | Duração Vitest | Observações |
|---|---|---|---|---|---|
| `tests/unit/architecture/worker-registry-parity.test.ts` | `forks` | **PASS** (`EXIT=0`) | **4 passed / 0 failed** (1 file) | `72.67s` (`environment 40.96s`) | Valida paridade de registro entre `worker.ts` e `src/bootstrap/workers.ts`. |
| `tests/unit/bootstrap/workers.test.ts` | `forks` | **FAIL** (`EXIT=1`) | `no tests` (1 failed suite) | `91.13s` | `Error: Cannot find module './tracestate-impl'` via `@opentelemetry/api/build/src/trace/internal/utils.js` ← `prom-client` (embora `tracestate-impl.js` exista com `3627` bytes). |
| `tests/unit/bootstrap/workers.test.ts` | `threads` | **PASS** (`EXIT=0`) | **2 passed / 0 failed** (1 file) | `70.59s` (`import 67.35s`) | Pool padrão da config; stderr registra `NOAUTH HELLO` de `ioredis` em imports não mockados de `src/bootstrap/workers.ts`, mas ambos os testes passam. |
| `tests/unit/bootstrap/worker-entrypoint-registration.test.ts` | `forks` | **PASS** (`EXIT=0`) | **4 passed / 0 failed** (1 file) | `7.66s` | Valida registro em `worker.ts`. |
| `src/features/integrations/bitrix/service/__tests__/driftScan.test.ts` | `threads` | **PASS** (`EXIT=0`) | **5 passed / 0 failed** (1 file) | `3.82s` | Cobre `runBitrixDriftScan` (sem conexão, alinhado, drift em lead, drift em deal, falha Bitrix). |
| `src/features/integrations/bitrix/service/__tests__/driftMonitor.test.ts` | `threads` | **PASS** (`EXIT=0`) | **2 passed / 0 failed** (1 file) | `3.33s` | Cobre checksum SHA-256 canônico e detecção de mismatch/missing. |
| `src/features/cadence/__tests__/scheduling.test.ts` | `threads` | **PASS** (`EXIT=0`) | **11 passed / 0 failed** (1 file) | `3.38s` | Cobre `isVerifiableConfirmation` e `scheduleMeetingIfConfirmed`. |
| `tests/unit/features/cadence/application/scheduleMeeting.test.ts` | `threads` | **PASS** (`EXIT=0`) | **4 passed / 0 failed** (1 file) | `4.93s` | Cobre `scheduleVerifiedMeeting`. |
| `tests/unit/features/cadence/infra/PrismaCalendarSchedulerPort.test.ts` | `threads` | **PASS** (`EXIT=0`) | **8 passed / 0 failed** (1 file) | `4.88s` | Inclui caso `ONDA-021 P0-03: falha do Google Calendar grava nulls (sem fallback-event fabricado) e não envia convite`. |

**Subtotal `PEND-171` (8 arquivos distintos em `handoff-59-drift-monitor-v2`):** **40 passed / 0 failed** sob `vitest.unit.config.ts` (`threads`/`forks`, `jsdom` padrão).

---

## 5. Recomendações Acionáveis de Harness (sem alteração aplicada nesta missão)

1. **Para CI / Agente 09 (`RES-045-04`):** executar `npx vitest run -c vitest.unit.config.ts tests/unit/lib/queue/deadLetter.test.ts src/lib/audit/__tests__/audit.unit.test.ts tests/unit/lib/security/auditSanitizer.test.ts tests/unit/lib/loggerPiiMask.test.ts` em runner Linux limpo do GitHub Actions (onde o cold-load de `jsdom` não disputa disco `D:` com `112` worktrees).
2. **Para saneamento estrutural futuro (donos: `02 — Bento` / `03 — Nina` / proprietários):** adicionar `// @vitest-environment node` no cabeçalho dos testes puramente de backend/domínio que não usam `window`/`document` (`deadLetter.test.ts`, `audit.unit.test.ts`, `driftScan.test.ts`, `driftMonitor.test.ts`, `scheduling.test.ts`, `scheduleMeeting.test.ts`, `PrismaCalendarSchedulerPort.test.ts`, `workers.test.ts`, `worker-registry-parity.test.ts`). Como medido acima, isso reduz o tempo por arquivo de `>60s` (timeout) para `2s–5s` localmente e evita carregar `jsdom` desnecessariamente.
3. **Regra local para execuções em série no Windows:** preferir `--pool=threads --no-file-parallelism --maxWorkers=1` (alinhado ao `vitest.unit.config.ts`), pois `--pool=vmThreads` quebra com `msw` (`TransformStream is not defined`) em `tests/mocks/server.ts` e `--pool=forks` falhou na resolução de `./tracestate-impl` em `workers.test.ts`.
