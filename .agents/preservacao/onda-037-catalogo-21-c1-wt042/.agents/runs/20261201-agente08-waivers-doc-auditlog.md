# Relatório de Execução — Agente 08 (Dora) · `RES-045-01` (`AUDIT_WAIVERS.md`) + Choke Point `AuditLog.details`

- **Agente:** 08 — Dora (Direitos do Titular, LGPD/PII e Governança de Waivers, Squad 00)
- **Data:** 2026-12-03 (missão aberta em 2026-12-01, retomada pós-reinício em 2026-12-03)
- **Branch aditiva entregue:** `agente/08-res045-waivers-doc-e-auditlog`
- **SHA exato do commit:** `682053575a1be0209eb12dbaf64f1bbee969785e`
- **Base:** `5e1c374a4e3dd3748d47197e872ccf72b1f5f071` (`onda-045/pend180-pii-auditlog-dlq`)
- **Modo de criação:** Git plumbing com `GIT_INDEX_FILE` temporário (`read-tree` + `hash-object` + `update-index` + `write-tree` + `commit-tree` + `update-ref`), sem alterar o checkout principal `D:\Github\Birthub-360`, a worktree `D:\Github\Birthub-360-worktrees\onda-045-pend180`, branches existentes ou `node_modules`.
- **Push / Merge / Deploy:** não executados (conforme governança; NO-GO global respeitado).

---

## Frente 1 — Reconciliação Editorial de `docs/security/AUDIT_WAIVERS.md` (`RES-045-01`)

- **Paridade verificada com:** `onda-045/pend178-waivers` @ `7fca35c9da` (já aprovada pelo Agente 09 em `.agents/reviews/09-parecer-ONDA-045-WAIVERS-7fca35c-20261201.md`) e alinhamento prévio no board com `@vito-99` (#8/#11) e `@tess-94` (#13).
- **Situação anterior em `5e1c374a4e` (`b7d32ded9b`):** `## Waivers ativos` ainda listava entradas obsoletas (`effect` duplicado, `picomatch`, `better-auth`, `dompurify`, `nodemailer`, `source-map-js`, `undici`, `deepmerge-ts`), totalizando 10+27 IDs expirados/resolvidos nos lockfiles + `picomatch` (`GHSA-FC5Q-39XC-VJPF` retirado upstream em 2026-11-18).
- **Estado reconciliado em `682053575a`:**
  - `git diff 7fca35c9da 682053575a1be0209eb12dbaf64f1bbee969785e -- docs/security/AUDIT_WAIVERS.md` → **vazio** (`WAIVER_PARITY_EXIT=0`, paridade byte-a-byte em LF).
  - `## Waivers ativos` registra explicitamente `**Nenhum waiver ativo em 2026-12-01.**` (`WAIVERS_SECTION_FOUND=true`, `ACTIVE_GHSA_COUNT=0` no parser equivalente ao de `scripts/security/check-audit-waivers.ts`).
  - As entradas encerradas permanecem preservadas apenas para trilha de auditoria sob `## Waivers encerrados em 2026-11-24 — triagem POS4 (registro histórico, NÃO autoriza nada)`, com `## Histórico` atualizado para `2026-11-24` e `2026-12-01`.

---

## Frente 2 — Auditoria e Saneamento dos 7 Escritores Diretos de `AuditLog.details`

Varredura em `5e1c374a4e:src/` (`git grep -n "auditLog\.create" 5e1c374a4e -- src/`) confirmou exatamente 9 ocorrências: 1 choke point principal (`src/lib/audit/audit.service.ts`), 1 DLQ já saneada (`src/lib/queue/deadLetter.ts`) e os **7 escritores diretos** abaixo:

| # | Arquivo (`src/`) | Função / Chamada | Risco / Contrato pré-alteração | Decisão aplicada em `682053575a` | Integridade de Hash / Contrato | Teste unitário |
|---|---|---|---|---|---|---|
| 1 | `src/features/automations/automation-history.service.ts` | `automationHistoryService.record` | `sanitizeValue` local truncava strings e redactava apenas 8 chaves, **sem mascarar PII** (`CPF/CNPJ/e-mail/telefone`) em `eventData`, `actionConfigSnapshot` ou `error` (ex.: `stagnation-scanner` envia `lead.owner`). | **Saneado com `sanitizeAuditPayload(details)`** após `sanitizeValue`/`sanitizeAutomationError`. | Sem hash. Chaves usadas em `contains` por `stagnation-scanner.service.ts` (`"entityId"`, `"streakKey"`, `"status":"success"`) permanecem intactas. | `tests/unit/features/automations/automation-history.service.test.ts` (novo) |
| 2 | `src/features/commercial-intelligence/infra/PrismaRebalanceApprovalStore.ts` | `PrismaRebalanceApprovalStore.save` | Gravava `JSON.stringify(record)` diretamente; campo livre `note?: string` (até 1000 chars) podia conter PII. | **Saneamento seletivo de `record.note` via `sanitizeAuditPayload`** (`record.note !== undefined ? { ...record, note: sanitizeAuditPayload(record.note) as string } : record`). | **Contrato de read-back:** `findByRecommendation` desserializa `row.details` para `samePayload(existing, input)` (`leadId`, `fromOwner`, `toOwner`, `decision`). Preservar `fromOwner`/`toOwner` evita quebrar replay idempotente (`200 alreadyRecorded` vs `409 CONFLICT`) caso contenham e-mail; `note` não entra em `samePayload` e é saneado. | `tests/unit/commercial-intelligence/PrismaRebalanceApprovalStore.test.ts` (novo) |
| 3 | `src/features/intelligence/services/aiPendingAction.service.ts` | `recordHumanDecisionFeedback` | Gravava `rationale` (texto livre humano) sem máscara; `LearningAgent.reflectAndLearn` lê esses logs e envia para modelo de IA. | **Saneado com `sanitizeAuditPayload`** antes de `JSON.stringify`. | Sem hash. Preserva `actionType`, `leadId`, `decision`, `timestamp` e `rationale` não-sensível. | `tests/unit/features/intelligence/services/aiPendingAction.feedback.test.ts` (ampliado) |
| 4 | `src/features/lgpd/dsrRequest.service.ts` | `auditDsr` | Gravava `{ rightType, subjectHash? }` sem passar pelo choke point global. | **Saneado com `sanitizeAuditPayload`** antes de `JSON.stringify` (defesa em profundidade). | `subjectHash` é SHA-256 hex (64 chars) computado antes; chave e valor não são afetados por `AUDIT_SENSITIVE_KEY` nem `maskPiiInText`. | `tests/unit/features/lgpd/dsrRequest.service.test.ts` (ampliado) |
| 5 | `src/lib/voice-hub/repositories/auditLogRepository.ts` | `createAuditLog` | **Vazamento real:** aceita `details?: unknown` arbitrário e `user.controller.ts:24` (`USER_CREATE_BY_ADMIN`) enviava `{ targetUserId, email: user.email }` em claro. | **Saneado com `sanitizeAuditPayload(data.details)`** preservando `null` quando `data.details === undefined`. | Sem hash. `entityId` continua extraído de `detailsObj?.entityId` antes da serialização. | `tests/unit/lib/voice-hub/auditLogRepository.test.ts` (novo) |
| 6 | `src/shared/services/dataSubjectErasure.service.ts` | `eraseDataSubject` | Gravava `{ subjectHash, contadores, executedAt }` fora do choke point global. | **Saneado com `sanitizeAuditPayload`** antes de `JSON.stringify`. | `subjectHash` (SHA-256 de `${orgId}:${contactId}`), contadores e `executedAt` preservados intactos. | `tests/unit/shared/services/dataSubjectErasureCascade.test.ts` (ampliado) |
| 7 | `src/shared/services/dataSubjectPortability.service.ts` | `exportDataSubjectDossier` | Gravava `{ exportId, dataSubjectHash, contadores, encrypted, exportedAt }` fora do choke point global. | **Saneado com `sanitizeAuditPayload`** antes de `JSON.stringify`. | `dataSubjectHash` (SHA-256) e `exportId` preservados intactos; `dossier`/`jsonPackage` retornado ao titular permanece inalterado. | `tests/unit/services/portability-full-export.test.ts` (ampliado) |

> **Observação de descoberta empírica durante os testes (`piiMask.ts`):** `maskPiiInText` aplica `CPF_REGEX` (`\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b`) antes de `PHONE_REGEX`. Strings numéricas de 11 dígitos sem separadores (ex.: `11987654321`) são mascaradas como `[CPF_OCULTO]` (PII continua 100% mascarada); telefones formatados como `(11) 98765-4321` são mascarados como `[TELEFONE_OCULTO]`. Os testes sintéticos refletem exatamente esse contrato real de `piiMask.ts`.

---

## Arquivos Alterados/Adicionados em `682053575a1be0209eb12dbaf64f1bbee969785e` (15 arquivos)

- `docs/security/AUDIT_WAIVERS.md`
- `src/features/automations/automation-history.service.ts`
- `src/features/commercial-intelligence/infra/PrismaRebalanceApprovalStore.ts`
- `src/features/intelligence/services/aiPendingAction.service.ts`
- `src/features/lgpd/dsrRequest.service.ts`
- `src/lib/voice-hub/repositories/auditLogRepository.ts`
- `src/shared/services/dataSubjectErasure.service.ts`
- `src/shared/services/dataSubjectPortability.service.ts`
- `tests/unit/commercial-intelligence/PrismaRebalanceApprovalStore.test.ts` (novo)
- `tests/unit/features/automations/automation-history.service.test.ts` (novo)
- `tests/unit/features/intelligence/services/aiPendingAction.feedback.test.ts`
- `tests/unit/features/lgpd/dsrRequest.service.test.ts`
- `tests/unit/lib/voice-hub/auditLogRepository.test.ts` (novo)
- `tests/unit/services/portability-full-export.test.ts`
- `tests/unit/shared/services/dataSubjectErasureCascade.test.ts`

---

## Validações Executadas e Evidências

Todas as verificações abaixo foram executadas após a edição final sobre os blobs exatos de `682053575a1be0209eb12dbaf64f1bbee969785e` (em diretório temporário LF isolado `dora08-verify` usando junção read-only para `node_modules` de `onda-045-pend180`, removido ao final):

| Gate / Verificação | Comando / Escopo | Resultado |
|---|---|---|
| Blobs Git LF (`CR=0`) | `git cat-file blob` nos 15 arquivos de `5e1c374a4e..682053575a` | **15/15 LF (`CR=0`)**, `git diff --check` **EXIT 0** |
| Paridade `AUDIT_WAIVERS.md` | `git diff 7fca35c9da 682053575a -- docs/security/AUDIT_WAIVERS.md` + parser regex de `check-audit-waivers.ts` | **Diff vazio (`EXIT 0`)**; `WAIVERS_SECTION_FOUND=true`, `ACTIVE_GHSA_COUNT=0` |
| `biome 2.5.14 format --line-ending=lf` | 7 arquivos alterados em `src/` | **EXIT 0** (`Checked 7 files in 2s. No fixes applied.`) |
| `biome 2.5.14 lint` | 7 arquivos alterados em `src/` | **EXIT 0** (0 erros; apenas 1 warning pré-existente `noUnusedImports` para `Prisma` em `auditLogRepository.ts:1`) |
| `biome 2.5.14` (testes em staging) | 7 arquivos em `tests/unit/` com `biome.json` adaptado | **EXIT 0** (format e lint limpos) |
| `gitleaks git --redact` | `gitleaks git --redact --log-opts="5e1c374a4e..agente/08-res045-waivers-doc-e-auditlog" .` | **EXIT 0** (`1 commits scanned`, `18.16 KB`, `no leaks found`) |
| Vitest — 7 suítes dos escritores | `vitest run -c vitest.unit.config.ts --pool=vmThreads --environment=node --maxWorkers=1` nas 7 suítes | **EXIT 0** — **7/7 arquivos, 18/18 testes passaram** (`4.98s`) |
| Vitest — 5 suítes de regressão | `auditSanitizer.test.ts`, `audit.unit.test.ts`, `stagnation-scanner.service.test.ts`, `automation-engine-run.test.ts`, `erasure-transaction-rollback.test.ts` (`--pool=vmThreads --environment=node --maxWorkers=1`) | **EXIT 0** — **5/5 arquivos, 41/41 testes passaram** (`4.58s`) |
| TypeScript focado (`ts.createProgram`) | 7 arquivos alterados em `src/` com opções de `tsconfig.json` | **EXIT 0** (`FOCUSED_TSC_DIAGS=0`) |

---

## Notas e Ressalvas Honestas

1. A execução Vitest foi realizada em modo focado com `--pool=vmThreads --environment=node --maxWorkers=1` (por limitação ambiental conhecida de `jsdom` + `TransformStream` em `vmThreads` e workers `threads`/`forks` nesta estação); a suíte completa de `npm run test:unit`, `npx tsc --noEmit` global e `npm run lint:architecture` deve rodar normalmente no CI Linux.
2. `tests/unit/security/trivy-pr-gate.test.ts` e `.trivyignore.yaml` / `.github/workflows/*.yml` não foram alterados nesta branch por estarem fora do escopo (já tratados e aprovados em `onda-045/pend178-waivers` @ `7fca35c9da` e nas branches dos Agentes 99 e 94).
