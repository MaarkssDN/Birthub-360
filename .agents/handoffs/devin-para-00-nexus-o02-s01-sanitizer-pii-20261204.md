# Handoff — NP-O02-S01 · Sanitizer anti-PII WhatsApp

- **De:** executor NP-O02-S01 (slot funcional; ID real de agente não atribuído pelo 00 neste pacote — registrado como pendência de reconciliação)
- **Para:** Agente 00 (coordenação/consolidação) · Agente 94 Tess (operações Git) · Agente 09 Silas (auditoria independente)
- **Missão:** B360-MISSAO-NEXUS-PRIME-001 · Onda NP-O02 (P0/P1)
- **Data:** 2026-12-04
- **Status:** implementado e testado localmente — **não commitado** (diff no working tree para Tess)
- **Veredito técnico:** correção cirúrgica aplicada; regressão reproduzida antes e verde depois. Não é aprovação própria — submeter a Silas.

## 1. Identificação, gate e base

| Item | Valor |
|---|---|
| Worktree | `C:\Users\Marcelo\birthub-wt\devin-sanitizer-pii` |
| Branch | `devin/20261204-sanitizer-pii` |
| HEAD (preflight) | `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (= base exigida origin/main) — confirmado via `git rev-parse HEAD` |
| Status inicial | working tree limpo |
| Gate | execução autorizada para escopo não destrutivo em isolamento; sem commit/push/merge (entrega de diff ao 00/Tess) |
| Checkout principal `D:\Github\Birthub-360` | **não tocado** |

## 2. Auditoria do estado (T02/T03)

Mapeamento dos pontos de sanitização anti-PII reais:

- `src/lib/security/piiMask.ts` — regexes CPF/CNPJ/e-mail/telefone + `maskPiiInText` (máscara irreversível). Base correta.
- `src/lib/logger.ts` — hook `logMethod` → `sanitizeLogValue` → `maskPiiInText` em toda string logada; `redact.paths` cobre credenciais e campos `cpf`/`email`. **Coberto.**
- `src/lib/security/piiTokenizer.service.ts` — tokenização reversível p/ IA; usa as mesmas regexes.
- `src/lib/audit/audit.service.ts` — **FALHA**: `details` = `JSON.stringify({device, beforeState, afterState})` gravado cru em `AuditLog.details`. Estados de contato (`phone`, `whatsapp`, `email`, `cpf`) vazavam PII para a trilha.
- `src/lib/queue/deadLetter.ts` — **FALHA**: `sanitize()` só truncava strings e redigia chaves de `SENSITIVE_KEY` (authorization/token/secret/…); `sanitizeError()` redigia segredos mas **não** CPF/e-mail/telefone. Consequência real: `handleWhatsAppJobFailure` (`whatsappCommand.worker.ts`) chama `recordDeadLetter({ data: job.data })` onde `job.data` de comandos `type:'send'` contém `number` (telefone) e `text` (corpo da mensagem — pode conter CPF/e-mail/nomes). Tudo ia cru para `AuditLog.details` (action `QUEUE_DEAD_LETTER`). Idem `whatsappSignal.worker.ts` (data = leadId/orgId, menor risco) e demais filas que usam `recordDeadLetter`.
- `src/lib/queue/whatsappCommand.worker.ts` — **FALHA correlata**: `enqueueWhatsAppDlq({ errorMessage: err.message })` gravava mensagem de erro crua na DLQ `whatsapp-messages-dlq` (Redis, retenção 30d), divergente do `lastError` sanitizado do AuditLog.
- `src/lib/queue/whatsappCommand.queue.ts` — `enqueueWhatsAppDlq` armazena `command` completo (number/text) na DLQ. **Decisão:** mantido intacto — é o payload necessário para reprocessamento manual; Redis DLQ é efêmero/transitório por desenho. Registrado como risco/limitação (§7), não alterado para não quebrar reprocessamento.
- `src/features/integrations/whatsapp/whatsappMessage.service.ts` — persistência de `body`/`phoneE164` em `WhatsAppMessage`, payload do `domainEventMesh` e `TimelineEvent.description` é **armazenamento de produto** (a mensagem é o dado de negócio), não superfície de log — fora do escopo cirúrgico; nomes em texto livre não são detectáveis por regex (limitação documentada, ver §7).
- `src/lib/zodSanitizer.ts` — sanitização anti-XSS de entrada, não máscara de PII. Sem ação.
- `src/lib/crypto/piiFields.ts` — criptografia em repouso de `Contact.email/phone/whatsapp` (AES-256-GCM + índices cegos). Íntegro, sem alteração.

Referência ONDA-045 (worktree `onda-045/pend180-pii-auditlog-dlq`): não localizada em `D:\Github\Birthub-360-worktrees` (listagem não continha o diretório); auditoria feita diretamente sobre a base `1aaebb82bc`.

## 3. Reprodução da regressão (T04) — ANTES

Novos testes adicionados e executados **antes** da correção:

- `tests/unit/lib/queue/deadLetter.test.ts` — novo `describe('recordDeadLetter — máscara anti-PII (WhatsApp/DLQ)')` com 3 casos: PII em mensagem de erro, PII em `data` do job (`number`/`text`/`context.email`), variantes telefone `+55`/DDD/JID `@s.whatsapp.net`.
- `tests/unit/lib/audit/audit.service.pii.test.ts` — novo arquivo: PII em `beforeState`/`afterState` + caso negativo (details sem PII preservado).

**Resultado ANTES (exit code 1):**
`npx vitest run -c vitest.unit.config.ts tests/unit/lib/queue/deadLetter.test.ts tests/unit/lib/audit/audit.service.pii.test.ts`
→ 3 testes falharam comprovando vazamento: `lastError` continha `joao.silva@empresa.com.br`, `123.456.789-09`, `+55 11 98765-4321`; `details.data` continha `5511987654321`, CPF e e-mail crus; `details` continha JID `5511912345678@s.whatsapp.net`.
(O arquivo de teste do AuditService tinha path relativo errado na 1ª rodada — corrigido para `../../../../src/...` antes da rodada válida.)

## 4. Correção aplicada (T05) — diff resumido

| Arquivo | Alteração |
|---|---|
| `src/lib/queue/deadLetter.ts` | import `maskPiiInText`; `sanitize()`: strings agora passam por `maskPiiInText(value).slice(0,500)` (máscara **antes** do truncate — fatiar depois do mask nunca deixa PII parcial); `sanitizeError()` exportada e passa a aplicar `maskPiiInText` após as redações de segredo existentes (Bearer/sk-*/api_key). Comportamento de truncamento/profundidade/`[REDACTED]` preservado. |
| `src/lib/audit/audit.service.ts` | `details` agora é `maskPiiInText(JSON.stringify({...}))` — JSON segue parseável; `beforeState`/`afterState`/`device` com CPF/CNPJ/e-mail/telefone saem mascarados. Falha de escrita e rethrow em transação ativa inalterados. |
| `src/lib/queue/whatsappCommand.worker.ts` | `enqueueWhatsAppDlq`: `errorMessage: err.message` → `errorMessage: sanitizeError(err)` — mesma sanitização (segredos+PII) do `lastError` do AuditLog. |

Não alterado: regexes de `piiMask.ts` (cobrem CPF formatado/não, CNPJ, e-mail, telefone +55/DDD/8-9 dígitos/JID), thresholds, waivers, baselines, contratos de DLQ/reprocessKey.

## 5. Testes executados (T06/T07)

| # | Comando | Exit | Resultado |
|---|---|---|---|
| 1 | `npx vitest run -c vitest.unit.config.ts tests/unit/lib/queue/deadLetter.test.ts tests/unit/lib/audit/audit.service.pii.test.ts` (ANTES) | 1 | 3 failed / 7 passed — regressão reproduzida |
| 2 | mesmo comando (DEPOIS) + `tests/unit/lib/queue/whatsapp-queue-dlq.test.ts tests/unit/lib/loggerPiiMask.test.ts` | 0 | 22/22 passed |
| 3 | `npx vitest run -c vitest.unit.config.ts tests/unit/lib/queue tests/unit/lib/security tests/unit/lib/audit tests/unit/lib/loggerPiiMask.test.ts tests/unit/features/integrations/whatsapp` | 0 | 18 arquivos, 204/204 passed |
| 4 | `npx tsc --noEmit --ignoreConfig --skipLibCheck --module nodenext --target es2022 --moduleResolution nodenext src/lib/queue/deadLetter.ts src/lib/audit/audit.service.ts` | 0* | *sem erros nos arquivos tocados; erros preexistentes de tipagem ioredis em `src/lib/queue/redis.ts`/`metrics.ts` (artefato do `--ignoreConfig`, fora do escopo). `tsc --noEmit` completo do projeto não executado (risco OOM documentado na missão). |

Cobertura de variantes (positiva e negativa): CPF `123.456.789-09` e não formatado (via regex existente), CNPJ, e-mail, telefone `+55 11 98765-4321`, `(11) 91234-5678`, E.164 `5511987654321`, JID `5511912345678@s.whatsapp.net`, payload de erro com PII, `data` de job aninhado, details sem PII intacto, JSON de AuditLog continua parseável, contrato DLQ (`reprocessKey`, `lastError`, campos legados `attemptsMade`/`error`) preservado.

## 6. Arquivos tocados

- `src/lib/queue/deadLetter.ts` (modificado)
- `src/lib/audit/audit.service.ts` (modificado)
- `src/lib/queue/whatsappCommand.worker.ts` (modificado)
- `tests/unit/lib/queue/deadLetter.test.ts` (modificado — +70 linhas, novo describe)
- `tests/unit/lib/audit/audit.service.pii.test.ts` (**novo**)

Diff completo disponível via `git diff` no working tree — **não commitado** (Tess executa).

## 7. Riscos, limitações e bloqueios

- **Nomes de pessoas em texto livre** (ex.: corpo de mensagem WhatsApp "Olá Maria") não são detectáveis pelas regexes de `piiMask` — limitação inerente ao mecanismo existente, mantida (não inventar heurística frágil). Superfícies de log/audit agora mascaram CPF/CNPJ/e-mail/telefone; nomes seguem dependentes de minimização de dados.
- **DLQ Redis (`whatsapp-messages-dlq`)** continua armazenando `command` completo (number/text) por até 30 dias — necessário para reprocessamento; se a política exigir mascaramento também na fila, é decisão de produto/segurança a escalar ao 00 (impacta replay).
- **`AuditLog.details` de outras actions** que recebam `beforeState`/`afterState` com PII agora saem mascarados globalmente — efeito desejado; consumidores que esperem valores brutos em details devem ser avaliados por Silas (busca rápida não indicou leitores dependentes de PII em details).
- **Ambiente de teste:** `node_modules` da worktree era um stub incompleto (~6 escopos). Solução aplicada **sem npm install**: `node_modules` original movido para `C:\Users\Marcelo\birthub-wt\node_modules-stub-devin-sanitizer-pii` e substituído por junction para `C:\Users\Marcelo\birthub-wt\consol-prep\node_modules` (package.json quase idêntico; vitest resolveu binários via cadeia de junctions existente para `valida-lote-3`). Junction é gitignored; stub preservado fora do repo. Se o 00 preferir node_modules próprio, remover a junction e rodar install autorizado.
- Sem bloqueios de escopo; ID real de agente não atribuído — pendência de reconciliação NP-O01.

## 8. Rollback

`git checkout -- src/lib/queue/deadLetter.ts src/lib/audit/audit.service.ts src/lib/queue/whatsappCommand.worker.ts tests/unit/lib/queue/deadLetter.test.ts` e remover `tests/unit/lib/audit/audit.service.pii.test.ts`. Sem migrações, sem dados, sem commits — rollback trivial. Junction `node_modules` pode ser removida sem efeito no código.

## 9. Destinação

Diff não commitado na branch `devin/20261204-sanitizer-pii` (worktree `devin-sanitizer-pii`). Proposta de commit atômico para Tess: `fix(security): mask PII in DLQ dead-letter payloads and AuditLog details (NP-O02-S01)`. Auditoria independente: Silas. Consolidação: Agente 00.

## 10. Veredito técnico

Regressão de vazamento de PII confirmada e corrigida nos três pontos de persistência não-log (AuditLog.details via AuditService e DLQ, errorMessage da DLQ WhatsApp). Testes novos falhavam antes e passam depois; suítes adjacentes (queue/security/audit/whatsapp, 204 testes) verdes. Aguarda revisão independente — **não aprovado por mim**.

## 11. REWORK pós-overlap (2026-12-04, slot fix-S01-overlap)

**Motivo:** o fix original do S01 duplicava trabalho superior já existente na branch `onda-045/pend180-pii-auditlog-dlq` (tip `5e1c374a4e`; delta pend180 = commits `64706eb370` + `35382321d9` + `5e1c374a4e` sobre `ae395c348e`). A abordagem S01 (`maskPiiInText(JSON.stringify(...))` em `audit.service.ts`) mascarava PII mas **não redactava chaves de credencial** (password/token/apiKey) — inferior à canônica.

**O que foi revertido:**
- `src/lib/audit/audit.service.ts` — abordagem `maskPiiInText(JSON.stringify)` **descartada**; substituída pela canônica pend180: `JSON.stringify(sanitizeAuditPayload({...}))` (sanitização estrutural pré-stringify que redacta `AUDIT_SENSITIVE_KEY` e mascara PII por valor, incluindo instâncias de classe via JSON round-trip).
- `src/lib/queue/deadLetter.ts` — versão S01 **descartada**; adotada a versão pend180 integral (sanitize com `maskPiiInText` antes do slice; `sanitizeError` com redação de segredos + `maskPiiInText`). **Única adaptação própria:** `sanitizeError` passou de privada para `export` (necessário ao delta do worker; comportamento idêntico).
- `tests/unit/lib/queue/deadLetter.test.ts` — teste PII do S01 dentro do describe **substituído** pelo teste canônico pend180; o `describe` extra do S01 (3 casos WhatsApp/JID) foi **preservado** por ser aditivo e passar contra a implementação canônica.

**O que veio do pend180 (via `git checkout onda-045/pend180-pii-auditlog-dlq -- <arquivos>` — verificado que os arquivos eram idênticos entre `ae395c348e` e a base `1aaebb82bc`, logo o resultado = base + delta pend180 exato):**
- `src/lib/security/auditSanitizer.ts` (**novo**, 78 linhas)
- `src/lib/audit/audit.service.ts`, `src/lib/audit/__tests__/audit.unit.test.ts` (+2 testes, incl. **redação de credenciais** — prova de superioridade)
- `src/lib/queue/deadLetter.ts`, `tests/unit/lib/queue/deadLetter.test.ts` (+1 teste PII canônico)
- `tests/unit/lib/security/auditSanitizer.test.ts` (**novo**, 6 testes)

**Delta próprio preservado:**
- `src/lib/queue/whatsappCommand.worker.ts` — `errorMessage: sanitizeError(err)` na DLQ (pend180 **não** toca esse arquivo). Agora usa o `sanitizeError` canônico exportado de `deadLetter.ts`.
- `tests/unit/lib/audit/audit.service.pii.test.ts` (**novo**, mantido — passa contra a implementação canônica; 2/2 verde).
- `describe` extra em `deadLetter.test.ts` (PII em erro/`data`/JID — 3 casos, verde).

**Testes pós-rework:** `npx vitest run -c vitest.unit.config.ts` nos arquivos audit/queue/security/whatsapp → **30/30 passed** (22 audit+dlq+sanitizer + 8 whatsapp dlq/signal). `npx tsc --noEmit` → exit 0. `npx biome check` nos arquivos tocados → sem erros. **Sem commit** — tudo no working tree para Tess.
