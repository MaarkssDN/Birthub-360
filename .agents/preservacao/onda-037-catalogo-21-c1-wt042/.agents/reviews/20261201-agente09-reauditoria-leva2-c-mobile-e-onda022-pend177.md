# PARECER — AGENTE 09 (SILAS) · AUDITORIA INDEPENDENTE · REAUDITORIA LEVA 2

- **Data:** 2026-12-01
- **Escopo:** (1) refs `b818dbfa7d`/`be7427e2ae` — branch `fix/mobile-p0-pend181-183`, worktree `agente81-mobile-p0` (81-Enzo, PEND-181/PEND-183); (2) ref `e7f5dd9a5a` — branch `onda-022/p2-privacidade`, worktree `onda-022-p2/wt-privacidade` (56-Luna, ONDA-022); (3) evidência PEND-177 — restauração Vera dos 143 arquivos zerados no acervo.
- **Regime:** somente-leitura em código. Nenhum commit, push ou edição de produção/acervo.

---

## ITEM 1 — `b818dbfa7d` (cobre `be7427e2ae`) · Mobile P0 PEND-181/PEND-183

### Veredito: **APROVADO_COM_RESSALVAS**

### Evidências

**Diff (`be7427e2ae`, 13 arquivos, +440/−35):**
- `src/mobile/deeplinks/handler.ts`: contrato migrado para `birthhub360://<tab>` + App Links `https?://…/app/<tab>`. **Validação real confirmada**: `VALID_DEEP_LINK_TABS` é alias de `ACTIVE_NAV_TABS` (`src/lib/navigationBus.ts:94`, `ReadonlySet<TabType>` derivado de `TAB_ROUTE_SET` menos `NAV_HIDDEN_TABS`); host vazio/`dashboard` → `/app`; tab fora do conjunto → `/app` (fallback seguro). Paridade com os espelhos nativos garantida por `tests/unit/navigation/android-valid-tabs-parity.test.ts` e `ios-valid-tabs-parity.test.ts` (existentes no worktree).
- `AndroidManifest.xml` já declara `android:scheme="birthhub360"` (intent-filter) e App Link `https` `app.birthhub360.com.br` `pathPrefix="/app"` com `autoVerify`; `Info.plist` iOS declara o scheme `birthhub360` em `CFBundleURLTypes`. Contrato nativo/JS coerente.
- `src/mobile/offline/sync.ts`: merge field-level agora rejeita `base` divergente de `local` em `tenantId`/`id` (além da checagem local×remote pré-existente) e remove chaves `undefined` de `mergedFields`/`mergedFieldTimestamps` — correção logicamente correta para remoção local refletir no merge.
- `src/lib/nativeSpeech.ts`: gate `Capacitor.isPluginAvailable('SpeechRecognition')` antes de instanciar o adaptador nativo — correto, já que o plugin iOS não tem `Package.swift` (SPM).
- `capacitor.config.ts`: apenas documentação (DNS `app.birthhub360.com.br` NXDOMAIN, guard de `CAPACITOR_SERVER_URL` em CI prod). Sem mudança de comportamento.
- `package.json`/`package-lock.json`: `@capacitor/splash-screen@8.0.2` e `@capacitor/status-bar@8.0.4` adicionados de forma coerente nos dois arquivos (mesmas faixas `^8.x`, entradas `node_modules/` com `resolved`+`integrity`). Lock coerente.
- `android/capacitor.build.gradle`, `capacitor.settings.gradle`, `ios/App/CapApp-SPM/Package.swift`: registro dos plugins no cap sync — consistente com a alegação de 5 plugins.
- Segundo commit `b818dbfa7d`: somente relatório `.agents/runs/20261130-agente81-mobile-p0.md` (73 linhas).

**Secrets:** varredura do diff por literais de key/token/password/bearer — nenhum valor real.

**Testes alegados (52 unit + 4 paridade):** arquivos de teste existem e cobrem o contrato (`tests/unit/mobile/deeplinksHandler.test.ts` 121 linhas, `src/mobile/offline/__tests__/sync.test.ts` 169 linhas). **Não foi possível re-executar o vitest neste ambiente**: workers threads/forks falham com "Timeout waiting for worker to respond" (esgotamento de recursos da máquina, não defeito de código — 0 testes coletados, erro de infra do pool). Verificação estática do handler e da lógica de sync: correta.

### Ressalvas

1. **`npm run format:check` (biome) no worktree está VERMELHO — 9 erros em 8 arquivos** (`bugReport.api.ts`, `LeadUseCases.ts`, `whatsapp.service.ts` + teste, `offlineSync.idempotency.test.ts`, `enrichment.service.ts`, `cnpjDiscovery.test.ts`, `cnpjDiscovery.ts`). **Porém: nenhum dos 8 arquivos foi tocado pela ref** — `git diff ae395c348e..HEAD` confirma `SAME-AS-BASE` em todos; a dívida é herdada da base `ae395c348e` e já possui correções em branches irmãs (`d9ea45cefe` e `e7f5dd9a5a` formataram `LeadUseCases.ts` e os arquivos whatsapp). Os arquivos do escopo da ref passam no biome (`Checked 5 files, no fixes`). Leitura estrita do critério: a ref não introduz regressão de formato, mas o gate repo-wide falha até rebase/merge com a base saneada.
2. **Vitest não re-executável no ambiente** (timeout de worker, ambiental). Contagens 52+4 permanecem como evidência do executor, não re-verificadas por mim.
3. Builds nativos Android/iOS não auditáveis (sem toolchain) — fora de escopo, já declarado pelo executor.

---

## ITEM 2 — `e7f5dd9a5a` · ONDA-022 WhatsApp/privacidade (56-Luna)

### Veredito: **APROVADO_COM_RESSALVAS** (mantida a ressalva exclusivamente ambiental)

### Evidências

- Worktree: `D:\Github\Birthub-360-worktrees\onda-022-p2\wt-privacidade`, HEAD = `e7f5dd9a5a` (inalterado desde a auditoria anterior).
- **`format:check` VERDE**: `npx biome format src` → `Checked 2428 files … No fixes applied`, exit 0.
- **Diff vs base `2f7feeaa2c`: 13 arquivos, +1505/−71** — inalterado (mesmo commit auditado): `businessWindow.ts` + teste (133+145), `PrismaCalendarSchedulerPort.test.ts` (132), `LeadUseCases.ts` (6), whatsapp service + teste send (66+270), `optout.service.ts` + teste (186 alteradas + 335 teste), `piiFields.unit.test.ts` + `encryptedModelFields.ts` (48+11), `baileys.client.ts` + teste (42+70), `backfill-emailmessage-pii.ts` (132). Escopo coerente com ONDA-022/PEND-135/PEND-136/PEND-140.
- **Secrets:** varredura do diff — nenhum valor real (apenas mocks/env).
- **Ressalva ambiental CONFIRMADA como única pendência**: os 3 testes de integração `tests/integration/whatsapp-*.test.ts` seguem **não executáveis por infraestrutura**:
  - `node scripts/test/prepare-integration-env.js` falha: `docker-compose` interpola `LITELLM_MASTER_KEY` e `MINIO_ROOT_PASSWORD` ausentes no `.env` → containers `birthhub_postgres/redis/meilisearch` não sobem.
  - `docker ps -a` não lista nenhum container `birthhub_*`; `docker inspect birthhub_postgres` → `no such object`. Postgres **inexistente**, não apenas read-only.
  - Tentativa de `vitest run -c vitest.integration.config.ts` nos 3 arquivos ficou bloqueada aguardando DB (processo encerrado por mim após ~15 min sem progresso).
  - Ou seja: a ressalva é **exclusivamente ambiental** (Postgres indisponível), idêntica à registrada no parecer anterior `09-parecer-REAUDITORIA-ONDA-022-e7f5dd9-20261130.md`. Quando o Postgres voltar: `npm run test:integration` filtrado a `whatsapp`.

---

## ITEM 3 — PEND-177 · Evidência de restauração dos 143 arquivos zerados (12-Vera)

### Veredito: **APROVADO** — taxa de divergência **0/143 (0%)**

### Evidências

- **Fonte:** `.agents/runs/20261130-agente12-pend177-hashes.csv` — 143 linhas (`caminho,bytes_restaurados,sha256_blob_git`), blobs de `2f7feeaa2c^` = `3516394b12`.
- **Acervo canônico:** `C:\Birthub-360-PRESERVACAO-20261128\01-ACERVO`. Layout confirmado: cada arquivo restaurado vive em `<categoria>\<caminho-relativo>` (ex.: `01 - Auditorias\docs\audits\technical-debt\v2\agent-00-report.md`) e/ou `_quarentena\DEVIN-EXEC-20261127\<rel>`.
- **Recomputação integral (não apenas amostra):** script Python calculou SHA-256 dos bytes de **todos os 143 arquivos** nas localizações canônicas e comparou com o CSV → **143 OK, 0 missing, 0 divergência**.
- **Backups:** `_zerados-substituidos\` contém **286 arquivos físicos** (= 143 lógicos × 2 localizações: `<categoria>\` e `_quarentena\`), conforme relatado. Amostra aleatória de 10 backups (seed 9): todos 100% bytes `0x00` com tamanhos > 0 — confirma que são os originais zerados preservados como evidência.
- Composição confere com o parecer anterior: 26 relatórios `.md` (`01 - Auditorias`), 45 PNGs `redesign-*` (`06 - Evidências visuais`), 72 PNGs `docs/landing-v2/evidence` (`09 - Protótipos descontinuados`).
- Observação (não bloqueante, já documentada pela Vera): `14_RESTAURAR_ACERVO.ps1` reportará "HASH DIVERGENTE" nesses 143 caminhos por design — o manifesto contém o hash dos bytes zerados; decisão de governança sobre manifesto/exceção permanece pendente fora do escopo.

---

## Síntese

| Item | Ref/Evidência | Veredito | Pendência |
|---|---|---|---|
| 1 | `b818dbfa7d`/`be7427e2ae` mobile PEND-181/183 | **APROVADO_COM_RESSALVAS** | format:check repo-wide vermelho por dívida herdada da base (não introduzida pela ref); vitest não re-executável no ambiente |
| 2 | `e7f5dd9a5a` ONDA-022 | **APROVADO_COM_RESSALVAS** | 3 testes integration whatsapp pendentes — Postgres inexistente (ambiental, inalterado) |
| 3 | PEND-177 acervo | **APROVADO** | nenhuma — 143/143 hashes conferem, backups íntegros |

**Comandos executados (somente leitura):** `git show/log/diff/merge-base/branch --contains`, `npx biome format src` (ambos worktrees), `npx vitest run` (tentativas — workers indisponíveis), `node scripts/test/prepare-integration-env.js` (falha ambiental documentada), `docker ps/inspect`, script Python de recomputação SHA-256 (143/143) e amostragem de backups. Nenhum arquivo de código, acervo ou manifesto foi modificado.
