# Continuidade Integração em Lotes — Revalidação L4 e L6 (03/12/2026)

- **Papel:** Agente 00 — Astra (Coordenação / Execução e Validação)
- **Runtime:** Antigravity
- **Escopo executado:** Conferência de SHAs e revalidação de `integracao/lote-4` (`5c4a2c3bae`) e `integracao/lote-6` (`39415de6af`) após propagação da correção do ciclo `no-circular` do LOTE 3 (`f13135a2c2`).
- **Worktree de validação utilizada:** `C:\Users\Marcelo\birthub-wt\valida-lote-4` (detached `HEAD`, com `node_modules` do mesmo lockfile; worktrees de integração não alteradas).
- **Fora de escopo (respeitado integralmente):** Sem novos merges, sem push/PR, sem alterações de código, sem revalidação do L3 (já validado pelo Agente 00 Claude: `tsc 0`, ciclo resolvido, WhatsApp `77/77`) e sem parecer de auditoria (reservado ao Agente 09 — Silas Claude).

---

## 1. Conferência de SHAs (`git rev-parse --short=10`)

| Branch | SHA conferido | Observação |
|---|---|---|
| `agente/00-onda-025-fixes` | `024f208f3a` | Homologada / congelada |
| `chore/email-institucional` | `b883462b0b` | Aprovada com ressalvas |
| `integracao/consolidacao-final` | `abe2fbfafb` | Publicada no `origin` (024f + e-mail + L1 + L2) |
| `integracao/lote-1` | `9acd8f1f06` | Aprovado, já na consolidação |
| `integracao/lote-2` | `4dffe261a0` | Aprovado, já na consolidação |
| `integracao/lote-3` | `f13135a2c2` | Validado pelo Agente 00 Claude (ciclo PEND-135 resolvido) |
| `integracao/lote-4` | `5c4a2c3bae` | Merge limpo de `integracao/lote-3` (`f13135a2c2`) sobre `19e5008311` (feito pelo Agente 00 Claude) |
| `integracao/lote-6` | `39415de6af` | Merge limpo de `integracao/lote-4` (`5c4a2c3bae`) sobre `c1a9d9da96` (feito pelo Agente 00 Claude) |
| `integracao/lote-7` | `a5aa01ba78` | Aprovado (somente docs) |

---

## 2. Validação do LOTE 4 — `integracao/lote-4` @ `5c4a2c3bae`

Executado em `C:\Users\Marcelo\birthub-wt\valida-lote-4` (`git checkout --detach 5c4a2c3bae`, `NODE_OPTIONS=--max-old-space-size=8192`):

| Comando | Exit | Resultado | Observações / Causa |
|---|---|---|---|
| `npx prisma generate` | `0` | **OK** | Prisma Client v7.10.0 gerado em `3.57s` |
| `npx tsc --noEmit` | `0` | **OK** | 0 erros de compilação |
| `npx biome lint src` | `0` | **OK** | 2713 arquivos, 0 erros, 1529 warnings, 3 infos |
| `npm run format:check` | `0` | **OK** | 2713 arquivos, 0 desvios de formatação |
| `npm run lint:architecture` | `1` | **ESPERADO** | 1 erro pré-existente (`no-cross-feature-imports: src/features/integrations/whatsapp/whatsapp.service.ts → src/features/cadence/domain/businessWindow.ts`, que some na consolidação). **0 violações `no-circular`** (2121 módulos, 6957 dependências). |
| `MEILI_MASTER_KEY=ci-test-meili-key npx vitest run -c vitest.unit.config.ts --no-file-parallelism src/features/crm src/features/cadence src/features/calendar src/features/integrations src/lib/integrations src/features/voice-hub src/lib/voice-hub src/features/prospecting src/features/intelligence src/features/notifications tests/unit/architecture tests/unit/bootstrap` | `0` | **OK** | **289/289 arquivos, 2959/2959 testes passaram** (`980.25s`, 0 falhas, 0 quedas de memória) |

*(Nota operacional: a primeira tentativa sem `-c vitest.unit.config.ts` usou o `vitest.config.ts` padrão, que só inclui `tests/unit/**` e ignorava `src/**`. Reexecutado com `-c vitest.unit.config.ts` conforme o script `test:unit` do `package.json`, passando 289/289 arquivos e 2959/2959 testes.)*

---

## 3. Validação do LOTE 6 — `integracao/lote-6` @ `39415de6af`

Executado em `C:\Users\Marcelo\birthub-wt\valida-lote-4` (`git checkout --detach 39415de6af`, `NODE_OPTIONS=--max-old-space-size=8192`):

| Comando | Exit | Resultado | Observações / Causa |
|---|---|---|---|
| `npx tsc --noEmit` | `0` | **OK** | 0 erros de compilação |
| `npm run lint:architecture` | `1` | **ESPERADO** | Apenas a mesma 1 violação pré-existente (`whatsapp.service.ts → cadence/domain/businessWindow.ts`). **0 violações `no-circular`** (2121 módulos, 6957 dependências). |
| `MEILI_MASTER_KEY=ci-test-meili-key npx vitest run -c vitest.unit.config.ts --no-file-parallelism tests/unit/ci tests/unit/ci-main-protection-workflows.test.ts tests/unit/security tests/unit/architecture src/features/integrations/whatsapp` | `0` | **OK** | **33/33 arquivos, 572/572 testes passaram** (`118.55s`, 0 falhas) |
| `npm run security:gate` | `0` | **OK** | **APROVADO — 40/40 casos executados** (`3/3` arquivos, 0 falhas, 0 skips injustificados, `8.23s`) |
| `npm run check:hotspots` | `1` | **ESPERADO** | Acusa somente `src/features/commercial-intelligence/domain/CommercialIntelligence.ts` (exceção vencida em `2026-11-30`; na consolidação já renovada até `2026-12-31`). Não alterado conforme instrução. |

---

## 4. Próximo passo (aguardando humano / Agente 09 — Silas Claude)

- Pareceres independentes do Agente 09 (Silas Claude) sobre:
  - `integracao/lote-3` @ `f13135a2c2`
  - `integracao/lote-4` @ `5c4a2c3bae`
  - `integracao/lote-6` @ `39415de6af`
- Após os pareceres: merges na `integracao/consolidacao-final` (sobre `abe2fbfafb`) na ordem L3 → L4 → L6 → L7.

---

## 5. Atualização — Correção dos mocks Bitrix (L3-1 / PEND-170) e propagação L1 → L3 → L4 → L6

Em atendimento ao parecer `09-parecer-LOTE-3-f13135a-20261203.md` e ao adendo de `09-parecer-LOTE-1-9acd8f1-20261202-silas.md` (achado L3-1):

1. **Diagnóstico:** além do mock `prisma.bitrixSyncLog.findMany` (`1852726a3e`), o `connectionResolver.ts` (PEND-170) chama `prisma.bitrixConnection.findMany` e `syncActivityToBitrix` passou a ler `connection.webhookUrl` diretamente de `resolveBitrixConnectionForLead` (não chama mais `getConnectionWebhookUrl`).
2. **Correção cirúrgica em `integracao/lote-1` (somente testes, zero código de produção alterado por este runtime):**
   - `c2bf76879c`: adiciona `bitrixConnection.findMany` (delegando a `bitrixConnectionFindFirst`) nos 3 arquivos (`outboundSync-dedup-edge.test.ts`, `outboundSync-dedup.test.ts`, `syncActivityToBitrix.test.ts`).
   - `8c608987d2`: fix de tenancy B-10 (`updateMany` com `organizationId` no catch 409 de `pushLeadToBitrix`), já presente no L1 e propagado junto.
   - `363ab1ce94`: alinha 2 cenários de `webhookUrl` em `outboundSync-dedup-edge.test.ts` e `syncActivityToBitrix.test.ts` ao `resolveBitrixConnectionForLead`.
3. **Propagação limpa (`git merge --no-ff`) — SHAs finais:**
   - `integracao/lote-1`: **`363ab1ce94`**
   - `integracao/lote-3`: **`1501a2f17c`**
   - `integracao/lote-4`: **`d3e74adc3b`**
   - `integracao/lote-6` (ponta da linha): **`68fcf8ba90`**
   - `integracao/consolidacao-final`: mantida em **`abe2fbfafb`** (intocada até os pareceres do Agente 09).
4. **Validação na ponta `68fcf8ba90` (`C:\Users\Marcelo\birthub-wt\valida-lote-4`):**
   - Vitest 4 arquivos Bitrix (`outboundSync-dedup-edge.test.ts`, `outboundSync-dedup.test.ts`, `syncActivityToBitrix.test.ts`, `outboundSync.test.ts`): **4/4 arquivos, 42/42 testes passaram** (`EXIT=0`, inclui 26/26 dos 3 arquivos do L3-1 e 16/16 do B-10).
   - `npx tsc --noEmit` (`--max-old-space-size=8192`): **OK** (`EXIT=0`, 0 erros).
   - `npm run lint:architecture`: **ESPERADO** (`EXIT=1`, apenas a violação pré-existente `whatsapp.service.ts → cadence/domain/businessWindow.ts`; **0 `no-circular`**).

---

## 6. Ressalva G1 do LOTE 5 (`integracao/lote-5` @ `b3a3fc1370`) — Fechada

Executado `npm run lint:architecture` em `C:\Users\Marcelo\birthub-wt\valida-lote-3` (NVMe, detached `b3a3fc1370`):
- Resultado: `2075 modules, 6814 dependencies cruised`, **0 violações novas** (apenas a 1 violação pré-existente da base `no-cross-feature-imports: src/features/integrations/whatsapp/whatsapp.service.ts → src/features/cadence/domain/businessWindow.ts`, já resolvida na consolidação).
- Worktree `valida-lote-3` restaurada em seguida para `1501a2f17c`.


---

## 7. Fechamento das 6 falhas de `test:unit` e `check:hotspots` na cadeia L1 → L3 → L4 → L6 (03/12/2026 ~15:33)

Em atendimento aos 4 pareceres `REPROVADO` do auditor independente (`09-Silas` via GitHub Copilot App/Auto) sobre `363ab1ce94` (L1), `1501a2f17c` (L3), `d3e74adc3b` (L4) e `68fcf8ba90` (L6):

1. **Causa raiz das 6 falhas em `test:unit` (de 8.855 testes) e `check:hotspots`:**
   - **3 falhas em `tests/unit/db/backup-encrypted-verify-crypto.test.ts`:** no Windows, o wrapper `C:\Program Files\Git\bin\bash.exe` injeta `/mingw64/bin:/usr/bin` antes do `env.PATH`, fazendo o `openssl.exe` real prevalecer sobre o `fakeOpenssl` dos 3 casos negativos (além de evitar queda no `C:\Windows\System32\bash.exe` WSL quando executado fora do Git Bash). Corrigido no **LOTE 1** (`2bdd15482f`) passando `export PATH="$1:$PATH"` explícito dentro do `bash -c` com conversão POSIX (`C:\...` → `/c/...`).
   - **2 falhas em `verify-openapi-drift.test.ts` + 1 falha em `verifyOpenapiDriftSubRoutes.test.ts`:** 3 rotas reais introduzidas no LOTE 3 (`GET /api/intelligence/pending/failed`, `POST /api/intelligence/pending/:id/retry` e `POST /api/whatsapp/consent`) estavam sem entrada em `docs/openapi.yaml`. Documentadas cirurgicamente em `docs/openapi.yaml` no **LOTE 3** (`6d7dfd7c19`).
   - **`check:hotspots` (`CommercialIntelligence.ts`):** renovada a data `Reavaliar até: 2026-12-31` da única exceção ativa em `docs/architecture/HOTSPOT_EXCEPTIONS.md` no **LOTE 4** (`1a4032feee`).

2. **Propagação limpa (`git merge --no-ff`) — Novos SHAs finais:**
   - **`integracao/lote-1`:** `2bdd15482f7a5efd59a7995d7f8169ab7f3f0f1d` (**`2bdd15482f`**)
   - **`integracao/lote-3`:** `6d7dfd7c19d78a2e808e3c7eca42692ce40dc9d5` (**`6d7dfd7c19`**)
   - **`integracao/lote-4`:** `1a4032feee6d93423a35df865fe79e1ae7bca363` (**`1a4032feee`**)
   - **`integracao/lote-6` (ponta da linha):** `dd368d39bbcd29906ef9ee32bfcba2c4cac9dc4a` (**`dd368d39bb`**)

3. **Evidências medidas na ponta `dd368d39bb` (`C:\Users\Marcelo\birthub-wt\valida-lote-4`):**
   - `npx vitest run -c vitest.unit.config.ts --no-file-parallelism tests/unit/db/backup-encrypted-verify-crypto.test.ts tests/unit/contracts/verify-openapi-drift.test.ts tests/unit/shared/verifyOpenapiDriftSubRoutes.test.ts` → **EXIT=0 (`3/3 arquivos, 13/13 testes aprovados`)**
   - `npm run check:hotspots` → **EXIT=0 (`2070 arquivo(s) verificado(s), 0 acima de 1000 linhas sem exceção válida`)**
   - `npm run format:check` → **EXIT=0 (`2713 arquivos`)**
   - `npx biome lint src` → **EXIT=0 (`2713 arquivos, 0 erros`)**
   - `gitleaks git --log-opts="68fcf8ba90..dd368d39bb"` → **EXIT=0 (`0 leaks`)**
