# Matriz de retenção por tabela com dado pessoal — LGPD Art. 15–16 / B-13

**Demanda:** DEM-20261211-008 · **Autora:** Agente 08 (Dora) · **Base:** `origin/main` `00d0a6cf`
**Status:** RASCUNHO — **todos os prazos novos abaixo são PROPOSTA "A VALIDAR" pelo controlador.**
Nenhum prazo novo vale antes dessa validação. Os prazos já existentes no código estão marcados
como "vigente" e não foram alterados.

Complementa (não substitui) `INVENTARIO_TRATAMENTO_ROPA.md` (por categoria de titular) e
`inventario-dados.md` (por campo). Esta matriz é por **tabela** e acrescenta a coluna "rotina
existente?", com a evidência que a sustenta.

## Como ler

- **Vigente:** prazo que já está no código ou em documento homologado.
- **Proposta (A VALIDAR):** só aparece onde há fonte no repositório. Onde não há, a coluna diz
  **SEM PROPOSTA — decisão do controlador**; eu não inventei prazo.
- **Rotina existente?** = existe código que apaga/anonimiza **e** está agendado. "Existe mas não
  agendada" não conta como rotina.

## 1. Logs técnicos (PR desta demanda)

| Tabela | Dado pessoal | Vigente | Proposta (A VALIDAR) | Ação no fim do prazo | Rotina existente? (evidência) |
|---|---|---|---|---|---|
| `AILog` | Entrada/saída de IA: pode conter PII indireta (NÃO VERIFICADO campo a campo) | 90 dias (`DEFAULT_RETENTION_POLICY.aiLogDays`) | manter 90 | `DELETE` em lote por organização | **Agendada com kill switch desligado** (`retentionPurge.worker.ts`, diário 04:45, só roda com `RETENTION_PURGE_ENABLED=true` — FIX-RETENCAO-LGPD-20261215). Linhas com `organizationId` nulo ficam fora do ciclo (não pertencem a tenant; RLS não as expõe) — **decisão aberta**. |
| `BitrixSyncLog` | Payload de sincronização (PII de leads) | 60 dias (`syncLogDays`) | manter 60 | `DELETE` em lote | **Agendada com kill switch desligado** (idem). |
| `ExternalCrmSyncLog` | Payload de sincronização | 60 dias (`syncLogDays`) | manter 60 | `DELETE` em lote | **Agendada com kill switch desligado** (idem). |

Correções deste PR em `src/shared/services/retentionPurge.service.ts`:

1. **Sem contexto de tenant o purge não apagava nada.** `AILog` e `ExternalCrmSyncLog` têm
   `FORCE ROW LEVEL SECURITY`; fora de `requestContext.run({ tenantId })` o `findMany` volta vazio
   (DEBT-0021). O serviço agora roda uma organização por vez sob o próprio tenant, com a listagem
   de organizações em `bypassRls` (mesmo padrão de `bitrixExtractionPurge.worker.ts`).
2. **Falha não era visível.** Cada erro era engolido e o ciclo logava "concluído com sucesso".
   Agora o resultado traz `failures` e o log sai como `concluído COM FALHAS`.
3. **`auditLogDays` removido.** Calculava um corte (365 dias) que nunca era usado em nenhum
   `DELETE`; `AuditLog` é append-only por trigger. Mantê-lo sugeria uma retenção que não existe.

## 2. Tabelas com dado pessoal já cobertas por rotina

| Tabela | Vigente | Rotina existente? (evidência) |
|---|---|---|
| `Lead` (desqualificado) | 90 dias → anonimização | Sim: `src/features/crm/jobs/autoAnonymizeDisqualified.worker.ts`, agendada em `src/bootstrap/workers.ts:297`. |
| `Lead` (origem landing) | 90 dias sem avanço → anonimização | Sim: `src/features/lgpd/jobs/landingLeadRetention.worker.ts`. |
| `AgentMemory` | 90 dias (`AGENT_MEMORY_RETENTION_DAYS`) | Sim: `agentMemoryCleanup.worker.ts`, cron `0 4 * * *` (`:145`). |
| `BitrixExtractionRun` | 45 dias (`BITRIX_EXTRACTION_RETENTION_DAYS`) | Sim: `bitrixExtractionPurge.worker.ts`, registrado em `worker.ts:164`. |
| Checkpoints LangGraph | 30 dias | Sim: `src/lib/queue/checkpointerPrune.worker.ts`, agendado em `worker.ts:253`. |
| `DomainEventOutbox` | publicado 30 d / DLQ 90 d / consumo 30 d (`DEFAULT_RETENTION`) | Sim: purge diário dentro do `OutboxRelay` (`outboxRelay.service.ts:175`), iniciado em `worker.ts:136`. NÃO VERIFICADO se esse purge roda sob contexto de tenant (mesmo risco do DEBT-0021). |
| `ConsentAuditRecord` | crypto-shredding (`inventario-dados.md` §2) | Fora do escopo desta matriz. |

> Estas linhas **contrariam o relato inicial** de que não havia rotina para checkpoints e
> `DomainEventOutbox`: há rotina para os dois, conforme as evidências acima.

## 3. Tabelas com dado pessoal SEM rotina de retenção

| Tabela | Dado pessoal | Vigente | Proposta (A VALIDAR) | Ação | Observação / evidência |
|---|---|---|---|---|---|
| `AuditLog` | `actorId`, IP, detalhes de ações | nenhum (o `365` era ficção) | **SEM PROPOSTA — decisão do controlador.** ROPA cita 6 meses para logs de conexão de operadores (Marco Civil). | Qualquer expurgo exige migration que derrube o trigger `auditlog_no_mutation` (ato deliberado). | Append-only: `prisma/migrations/20261114160000_auditlog_append_only_immutability`. |
| `SwarmAuditLog` | `ipAddress`, `userAgent`, `userId`, `parameters` | nenhum | **SEM PROPOSTA** | a definir | A própria migration registra "retenção PENDENTE (decisão humana, 07/15)" (`20261120120000_swarm_audit_log`). Nenhum purge encontrado. |
| `Session` / `Verification` | `ipAddress`, `userAgent`; sessão expira em 7 dias (`src/lib/auth.ts:302`) | expiração lógica, sem apagar a linha | **SEM PROPOSTA** | `DELETE` das expiradas | Não encontrei limpeza das linhas expiradas. NÃO VERIFICADO se o Better Auth faz isso internamente. |
| `Contact` (inativo) | e-mail, telefone, WhatsApp | ROPA: ciclo comercial + 12 meses → anonimização | ROPA já registra "ciclo + 12 meses" | anonimização | Só há anonimização por DSR/opt-out; não encontrei rotina por inatividade. "Inativo" precisa de definição (qual evento encerra o ciclo?). |
| `WhatsAppMessage` / `EmailMessage` (corpo) | conteúdo das mensagens | nenhum específico | **SEM PROPOSTA** | mascarar corpo | Só mascaramento por erasure/dedup (`dataSubjectErasure.service.ts:141`, `LeadDeduplicationService.ts:143,183`). |
| `ConversationSignal`, `TimelineEvent` | sinais/eventos ligados ao titular | nenhum específico | **SEM PROPOSTA** | a definir | Só tratados no erasure por DSR. |
| `VoiceCallLog` (áudio, transcrição) | voz e transcrição | **CONFLITO entre 3 fontes** (abaixo) | **decisão do controlador** | exclusão do blob + redação | Não encontrei rotina que apague áudio por prazo; só `updateMany` no erasure (`:243`). |
| `CopilotoTranscriptSegment` | texto de transcrição | `inventario-dados.md`: "expurgo programado pós-chamada" | **SEM PROPOSTA** | expurgo | Nada agendado; só `updateMany` no erasure (`:181`). |
| `DataSubjectRequest` | e-mail (cifrado), detalhes (cifrado) | ROPA: ciclo do pedido + prazo de prova; tokens 72 h | **SEM PROPOSTA** (o prazo de prova é jurídico) | expurgo do registro | Não encontrei `delete` desta tabela em `src/`. |

### Conflito de prazo — gravações de voz (DECISÃO HUMANA)

| Fonte | Prazo |
|---|---|
| `INVENTARIO_TRATAMENTO_ROPA.md` (VoiceHub) | 90 dias para áudio bruto |
| `inventario-dados.md` §2 (`VoiceCallLog.recordingUrl`) | 7 anos (compliance telecom) |
| `src/features/voice-hub/recording/storage.ts:97` | `retention: 'voice-call-recordings-7y'` |

Os documentos e o código divergem. Nenhum agente deve escolher; o controlador precisa decidir qual
vale e alinhar os três.

## 4. Decisões que dependem do controlador

1. `AuditLog`: manter indefinidamente ou autorizar migration de expurgo (e com qual prazo).
2. `SwarmAuditLog` e `Session`/`Verification` (IP e user-agent): definir prazo.
3. Voz: 90 dias ou 7 anos (tabela acima), para áudio e transcrição.
4. `Contact` inativo: qual evento encerra o ciclo comercial.
5. Corpo de `WhatsAppMessage`/`EmailMessage`, `ConversationSignal`, `TimelineEvent`,
   `CopilotoTranscriptSegment`, `DataSubjectRequest`: prazos.
6. `AILog` com `organizationId` nulo: apagar por prazo global ou manter.

## 5. Agendamento do `executeRetentionPurge`

Implementado em FIX-RETENCAO-LGPD-20261215 (Olavo 15): worker
`src/features/lgpd/jobs/retentionPurge.worker.ts` registrado no modo embutido
(`src/bootstrap/workers.ts`) e no processo dedicado (`worker.ts`), ciclo diário
04:45, falha parcial vira erro do job (retry/DLQ). Kill switch
`RETENTION_PURGE_ENABLED` nasce `false`: nenhum expurgo real roda sem opt-in
explícito. Só os três logs técnicos acima entram; **nenhum prazo novo é
agendado** antes da validação do controlador (§4 segue aberto).
