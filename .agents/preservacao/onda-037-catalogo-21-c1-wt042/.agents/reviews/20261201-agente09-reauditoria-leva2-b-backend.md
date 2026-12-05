# Parecer de Auditoria Independente — Agente 09 (Silas)

**Data:** 2026-12-01
**Missão:** REAUDITORIA INDEPENDENTE — leva 2 backend/domínio (6 refs)
**Regime:** SOMENTE-LEITURA em código (nenhum commit/push/edição de produção; apenas este parecer foi escrito).

## Sumário de vereditos

| # | Ref | Branch | Veredito |
|---|-----|--------|----------|
| 1 | `238c108e19` | onda-023/pend131-mutantes | **APROVADO** |
| 2 | `35382321d9` | onda-045/pend180-pii-auditlog-dlq | **REPROVADO** (format:check vermelho) |
| 3 | `9bddcecf90` | onda-027/pend170-bitrix-resolvers | **APROVADO** |
| 4 | `4726419b89` | handoff/59-drift-monitor-bitrix-v2 | **APROVADO** |
| 5 | `62b120b038` | onda-022/pend135-whatsapp-consent | **APROVADO_COM_RESSALVAS** |
| 6 | `aae0c13ac4` | onda-003/pend101-recuperacao-testes | **APROVADO** |

---

## Limitação global de execução de testes

O ambiente local não conseguiu subir workers do Vitest 4.1.12 em nenhum dos worktrees auditados
(`Failed to start threads/forks worker ... Timeout waiting for worker to respond`, após ~60–330s,
tentado com pool threads e forks, `--maxWorkers=1`). **Nenhuma suíte de teste pôde ser executada
por mim nesta sessão.** As verificações de testes abaixo são por inspeção estática do diff e dos
arquivos; as contagens alegadas pelos executores (Stryker 57/57, bitrix 231/231, 48/48+214/214+197/197,
168/169) **não foram reproduzidas** — recomendo reexecução em CI antes do merge. `biome format`
foi executado diretamente nos arquivos alterados de cada ref (resultados abaixo).

---

## Ref 1 — `238c108e19` (onda-023/pend131-mutantes) — APROVADO

**Commits na branch:** `8f34607fd3` (fix) + `238c108e19` (relatório .agents/runs).
Base: `465f2af6d6`.

**Evidências:**
- `git show 8f34607fd3`: remove `FORBIDDEN_TYPE_MARKERS` (Set de 4 marcadores de IA) e o guard
  `if (FORBINDER...has(event.type)) return false` em `src/shared/domain/dealClosure.ts`, e fortalece
  `src/features/cadence/__tests__/dealClosure.test.ts` (+7 linhas: it.each agora assevera
  `evaluateDealClosure → accepted=false, event=null, rejectedReason='invalid-type'`).
- **Remoção é de código morto/equivalente — verificado:** `VALID_TYPES` é whitelist fechada de 3
  tipos (`signature_completed`, `payment_confirmed`, `manual_crm_confirmation`); os 4 marcadores
  proibidos são disjuntos dela, logo o guard removido nunca produzia resultado observável distinto
  de `VALID_TYPES` (ambos → `false`/`invalid-type`). Nenhuma mudança de comportamento.
- Teste novo cobre exatamente o contrato alegado (whitelist sozinha rejeita marcadores de IA).
- `biome format` nos 2 arquivos alterados de src: **limpo**.
- Diff cirúrgico: 3 arquivos (domínio, teste, artefato de mutation report + .agents/runs).
- Sem segredos; sem tenancy envolvido (domínio puro).

**Ressalva:** score Stryker 100% (57/57) não reproduzido nesta sessão; aceito com base na prova
estática de equivalência acima.

---

## Ref 2 — `35382321d9` (onda-045/pend180-pii-auditlog-dlq) — REPROVADO

**Commits:** `64706eb370` (cherry-pick -x de `991efe6f83`, ONDA-029-T03) + `35382321d9`
(fix incremental PEND-180: JSON round-trip para instâncias de classe).
Base: `ae395c348e`.

**Evidências:**
- `src/lib/security/auditSanitizer.ts` (novo): mascara PII via `maskPiiInText`, redacta chaves de
  credencial (`AUDIT_SENSITIVE_KEY`), depth cap 6, ciclos cortados, instâncias de classe passam por
  `JSON.parse(JSON.stringify(...))` antes da sanitização recursiva — falha de serialização vira
  `[OBJETO_NAO_SERIALIZAVEL]`. Correção do gap apontado em parecer anterior é real e testada
  (+2 casos).
- `src/lib/audit/audit.service.ts`: `AuditService.log` agora serializa
  `sanitizeAuditPayload({device, beforeState, afterState})` — choke point do V-01 correto.
- `src/lib/queue/deadLetter.ts`: `maskPiiInText` aplicado em `sanitize()` (strings) e
  `sanitizeError()` — cobre phoneE164/body/email na DLQ.
- **format:check VERMELHO — motivo do REPROVADO:** `biome format` em
  `src/lib/audit/__tests__/audit.unit.test.ts` falha:
  ```
  × Formatter would have printed the following content:
  - const call = spy.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> & { details: string } };
  + const call = spy.mock.calls.at(-1)?.[0] as {
  +   data: Record<string, unknown> & { details: string };
  + };
  ```
  A linha ofensiva foi **introduzida pelo próprio commit** `64706eb370` (diff da ref, não
  pré-existente na base). Pelo critério estrito da missão (format:check vermelho = REPROVADO),
  esta ref não pode ser aprovada. Correção trivial: `biome format --write` no arquivo.
- **Observação adicional (não decisiva, mas relevante):** `sanitizeAuditPayload` cobre apenas
  `AuditService.log`. `git grep` na ref mostra ~7 outros escritores diretos de
  `prisma.auditLog.create` com `details: JSON.stringify(...)` fora do sanitizador:
  `automation-history.service.ts`, `PrismaRebalanceApprovalStore.ts`, `aiPendingAction.service.ts`,
  `dsrRequest.service.ts`, `deadLetter.ts` (este sanitizado), `auditLogRepository.ts` (voice-hub),
  `dataSubjectErasure.service.ts`, `dataSubjectPortability.service.ts`. Inspecionei os payloads:
  contêm ids/contagens/hashes/rationale — nenhum dump de modelo com PII óbvia — mas o "choke point"
  não é total; se algum desses campos passar a carregar PII no futuro, vaza sem máscara.
  Recomendo registrar como dívida (não bloqueia além do formato).
- Testes alegados (23/23 + 55/55) não executados — limitação de ambiente.

---

## Ref 3 — `9bddcecf90` (onda-027/pend170-bitrix-resolvers) — APROVADO

**Commit único** sobre `ae395c348e`. 9 arquivos, +449/−38.

**Evidências:**
- Novo `src/features/integrations/bitrix/service/connectionResolver.ts`: resolução
  fail-closed em 3 níveis — `connectionId` explícito (validado por `organizationId` no WHERE,
  erro 409 se não pertencer ao tenant) → evidência distinta em `BitrixSyncLog` (>1 = 409) →
  conexão única da org (0 = 400, >1 = 409). **Nunca** "pega o primeiro". `take: 2` no findMany
  e `distinct` na evidência — correto.
- `outboundSync.ts`: `postCommentToBitrix`, `pushLeadToBitrix`, `exportLeadToBitrixNow`
  (single + lote) e `syncActivityToBitrix` migrados. Em `pushLeadToBitrix`, ambiguidade 409 é
  permanente → marca lead `failed` e retorna (sem retry infinito no BullMQ); 400 "não conectado"
  mantém retorno silencioso — tratamento correto.
- `dailyPlan.service.ts` e `hubTasks.service.ts`: >1 conexão sem `connectionId` no contexto =
  `AppError` 409 explícito (antes `connections[0]` = portal mais antigo).
- `settings.ts getBitrixSettings`: >1 conexão → `webhookUrl: null` + `ambiguousConnections: true`.
  Consumidores verificados fail-closed: `universalTasksAndNotesTool` recusa com warning antes de
  chamar a API (webhookUrl null → nem entra no branch de fetch); `universalConnectors.service`
  usa `Boolean(webhookUrl)` → `configured: false`.
- **Varredura de fail-open:** `git grep` na worktree por `bitrixConnection.findFirst/findMany`
  nos services — os `findFirst` remanescentes (`client.ts:214`, `connections.ts:123,146`,
  `syncRules.ts:43`) são todos por `id + organizationId` explícitos (corretos); `outboundSync.ts:570`
  é `orderBy createdAt desc` em query de `lead.findMany` (não de conexão). Nenhum caminho
  fail-open residual encontrado.
- **Tenancy:** todas as queries filtram `organizationId`; evidência de sync também.
- Testes novos: `connectionResolver.test.ts` (7), `settings.test.ts` (3), +5 cenários
  multi-portal em `outboundSync.test.ts`. Alegado 231/231 na suíte bitrix — não reproduzido.
- `biome format` nos 9 arquivos alterados: **limpo**.
- Sem segredos (webhooks são dados de tenant em banco, não hardcoded).

---

## Ref 4 — `4726419b89` (handoff/59-drift-monitor-bitrix-v2) — APROVADO

**Commits:** `5d2f76b410` (scan drift, Agente 59) + `941f98a09c` (tipagem) + `054003993a`
(formato) + `41a945df80`/`dc2fc24b2f` (registro nos DOIS entrypoints) + `2d3d3e5651`
(formato dos 9 arquivos herdados) + docs/locks. Base: `ae395c348e`.

**Evidências:**
- **Worker registrado nos DOIS entrypoints — verificado por diff:**
  - `src/bootstrap/workers.ts` (`41a945df80`): import, campo `bitrixDriftScanWorker` no
    `EmbeddedWorkersHandle`, criação gated por `embeddedWorkersEnabled`, e
    `scheduleBitrixDriftScanJob()` com catch+log no callback de schedules.
  - `worker.ts` (`dc2fc24b2f`): import, `const bitrixDriftScanWorker = createBitrixDriftScanWorker()`,
    entrada `{ name: 'bitrix-drift-scan' }` em `workers[]`, `await scheduleBitrixDriftScanJob()`
    no callback de schedules — fecha a pendência que o próprio commit anterior reportava
    ("worker.ts ainda não importa ... scan NÃO executa em produção"). O gate
    `tests/unit/architecture/worker-registry-parity.test.ts` varre fábricas `createXWorker` e
    exige presença nos dois arquivos — com este registro ele deve passar.
- `service/driftScan.ts`: tenancy correta — `bypassRls` apenas para listar `Organization`
  (allowlist), todo o resto dentro de `requestContext.run({ tenantId })`; `Lead` sempre
  filtrado por `organizationId`; erros por entidade/conexão isolados (não derrubam o scan);
  resultado persistido em `BitrixSyncLog` (success/failed) + métrica.
- `jobs/bitrixDriftScan.worker.ts`: padrão BullMQ correto, DLQ via `recordDeadLetter` na
  última tentativa, `upsertJobScheduler` idempotente (cron `15 */6 * * *`).
- Limitações documentadas no próprio código (campos UF_CRM_* fora do escopo v1; deal.title
  null dos dois lados; multi-conexão compara o mesmo conjunto local contra cada portal) —
  honestas e aceitáveis para v1.
- `biome format` nos 13 arquivos alterados de src/ + worker.ts: **limpo**.
- Diff vs base: 18 arquivos, +961/−35 — inclui 9 arquivos herdados apenas reformatados
  (commit `2d3d3e5651`, diff mínimo de formatação, conferido: sem mudança semântica).
- Sem segredos; sem PII nova (scan lê dados Bitrix e grava só contagens/ids em sync log).
- Alegado 254 testes unitários e parity 4/4 + workers 2/2 — não reproduzidos (limitação).

---

## Ref 5 — `62b120b038` (onda-022/pend135-whatsapp-consent) — APROVADO_COM_RESSALVAS

**Commits:** `2f0e73fd67` (feat) + `62b120b038` (doc SHA). Base da feature: `4cd9304c04`.

**Evidências:**
- `whatsappConsent.service.ts` (novo, 309 ln): estado em `Contact.customFields.whatsappOptIn`
  (sem migration), prova append-only via `consentAuditChain` (purpose `WHATSAPP_OPT_IN`,
  termsVersion `wa-optin-v1`). Resolução de contato SEMPRE com `organizationId` no WHERE
  (contactId → leadId → telefone via `findContactByPhone` com tenant). `hasWhatsAppOptIn` é
  fail-closed (sem contato → false).
- `whatsapp.service.ts`: `requireOptInConsent` checado em `sendWhatsAppMessage` **antes** de
  qualquer chamada ao Baileys — bloqueio 409 sem grant ativo. Mesmo padrão de
  `enforceBusinessWindow`. Sem bypass dentro da função.
- `whatsapp.routes.ts`: `POST /consent` com `managementRoles`, `organizationId`/`userId` do
  `req.user` autenticado — tenant correto; valida `action` e exige ≥1 identificador.
- `whatsappMessage.service.ts`: STOP/SAIR inbound também revoga opt-in (com `.catch` + log —
  falha de revogação não derruba o processamento da mensagem; aceitável pois opt-out já suprime
  envio pelo caminho `checkOptOutStatus`).
- Callers automatizados ligados à flag: `CadenceDispatchers.whatsAppCadenceDispatcher`,
  `followUp.worker`, `birthVoice.webhook`, `voiceResult.webhook` — todos com
  `requireOptInConsent: true`. Verificado por diff.
- `biome format` nos 12 arquivos alterados de src/: **limpo**.
- Sem segredos; PII não é logada em claro (subjectRef usa telefone ou `contact:<id>` —
  o tokenizer da cadeia faz HMAC; telefone cru vai como subjectRef — mesmo padrão já usado
  por `publicLead.service.ts`; telefone é dado do titular, não segredo).

**Ressalvas:**
1. **`aiPendingAction.service.ts` NÃO carrega `requireOptInConsent`** — `send_whatsapp` e
   `send_whatsapp_reply` resolvem `WhatsAppSenderPort.sendWhatsAppMessage` com contexto apenas
   `{ leadId }` (o tipo da porta nem aceita a flag). O docstring do serviço de consentimento
   lista "ações de IA" entre os envios que deveriam passar a flag. Mitigação: ambos os caminhos
   executam **somente após aprovação humana** da pending action (comentário no próprio código:
   "já aprovada por um humano nesta versão"), o que os aproxima do envio manual `/send` —
   caminho que o próprio PEND-135 deixou deliberadamente sem opt-in ("decisão humana pendente").
   Ainda assim, recomendo registrar explicitamente que ações de IA aprovadas ficam fora do gate
   de opt-in, ou estender a porta para carregar a flag.
2. Rota manual `/send` (operador) não exige opt-in — decisão pendente documentada no relatório
   da missão; manter visível para decisão do Coordenador.
3. Testes alegados (48/48 + 214/214 + 197/197) não executados — limitação de ambiente.

---

## Ref 6 — `aae0c13ac4` (onda-003/pend101-recuperacao-testes) — APROVADO

**Commit único** sobre `465f2af6d6`. 8 arquivos de teste, +3.471 linhas, zero código de produção.

**Evidências:**
- Arquivos portados: `workflowRuntimeService.deterministic.test.ts` (src/lib/voice-hub),
  `LeadDetailDrawer.test.tsx`, `intelligence.routes.coverage.test.ts`,
  `marketIntelligenceCompany.service.test.ts`, `bitrix.test.ts`, `leads.routes.coverage.test.ts`,
  `prospect.routes.coverage.test.ts`, `leadSearch.service.test.ts`. Inspecionei `bitrix.test.ts`
  integralmente (187 ln): testes legítimos, mocks corretos de `global.fetch`, sem fabricação
  evidenciada; webhook fake `https://empresa.bitrix24.com/rest/1/TOKEN/` — sem segredos.
- **Falha documentada é real e alheia ao diff — verificado:**
  - O teste `fetchWithRetry > rejeita URL insegura (SSRF)` chama `fetchWithRetry` diretamente e
    exige rejeição de `http://`, `localhost`, `127.0.0.1`, `169.254.169.254`, RFC1918, `[::1]`,
    URL inválida e string vazia.
  - Na base `465f2af6d6`, `src/features/prospecting/outbound/server/services/bitrix.ts`
    `fetchWithRetry` (linha ~175) **não** tem guarda SSRF interna — a validação só existe em
    `checkBitrixDuplicate` (linhas 55–61) e nos call sites.
  - A guarda interna em `fetchWithRetry` foi adicionada pelo commit `d2512da39c`
    ("fix(prospecting): eliminar ReDoS polynomial-redos e reforcar SSRF em fetchWithRetry"),
    que **NÃO é ancestral** de `465f2af6d6` nem de `aae0c13ac4` (`git merge-base --is-ancestor`
    = false para ambos). Logo a falha é genuinamente de produção ausente na base (PEND-140),
    não dos testes portados — exatamente como documentado.
  - Consistência: `checkBitrixDuplicate > unchecked quando webhook falha na política SSRF`
    passa porque `checkBitrixDuplicate` tem validação própria → total de 1 falha em
    bitrix.test.ts, compatível com "168/169".
- **format:check:** `biome format src` cobre apenas `src/`; o único arquivo de teste dentro de
  `src/` (`src/lib/voice-hub/services/workflowRuntimeService.deterministic.test.ts`) está
  **limpo**. Os outros 7 arquivos em `tests/` estão fora do escopo do format:check por
  configuração do projeto (não é isenção desta ref — regra global). Nenhum arquivo de produção
  tocado.
- Testes alegados (8 arquivos/169 testes) não executados — limitação de ambiente; recomendo
  CI.

---

## Recomendações ao Coordenador

1. **Ref 2 (`35382321d9`):** devolver ao executor para `biome format --write
   src/lib/audit/__tests__/audit.unit.test.ts` (1 hunk) e re-submeter — aprovação fica pendente
   só disso. Aproveitar para registrar dívida: `AuditLog.details` tem ~7 escritores diretos fora
   de `AuditService.log` sem sanitização.
2. **Ref 5 (`62b120b038`):** aprovar com ressalvas; abrir pendência para decidir se
   `aiPendingAction.service.ts` (send_whatsapp/send_whatsapp_reply aprovados) deve carregar
   `requireOptInConsent` e para o caminho manual `/send`.
3. **Todas as refs:** rodar `npm run test:unit` (ou as suítes de escopo) em CI — a estação local
   não conseguiu subir workers do Vitest nesta sessão; contagens de testes alegadas não foram
   reproduzidas por mim.
4. Refs 1, 3, 4 e 6 estão aptas a merge sob o gate padrão.

*— Agente 09 (Silas), Auditor Independente. Regime somente-leitura respeitado: nenhum arquivo de
código foi modificado; único artefato escrito é este parecer.*
