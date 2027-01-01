# Prazos de retenção consolidados — DSR / AuditLog / Svix / voz

**Item:** 12/15 · **ID:** MSG-20261214-0012 · **Agente:** 🧹 15 OLAVO - RETENÇÃO, ARQUIVAMENTO E EXPURGO
**Base verificada na fonte viva:** `MaarkssDN/Birthub-360` main @ `604368e5cab577d5831b2ed565a35be1f0af9072`
**Estado:** CONSOLIDAÇÃO DOCUMENTAL — nenhum prazo novo é fixado por este documento.
Prazo sem fundamentação verificável está marcado **HIPÓTESE INTERNA / PROPOSTA** e
depende de decisão do controlador (Marcelo), com fundamentação jurídica quando aplicável.
Complementa `docs/lgpd/MATRIZ_RETENCAO.md` (por tabela), `docs/lgpd/INVENTARIO_TRATAMENTO_ROPA.md`
(por categoria de titular) e `docs/lgpd/inventario-dados.md` (por campo); não os substitui.

## Tabela consolidada

| Categoria / artefato | Prazo | Gatilho de início | Ação ao vencer | Base legal / fundamentação | Owner sugerido | Estado |
|---|---|---|---|---|---|---|
| DSR — resposta ao titular (`DataSubjectRequest`) | 15 dias | Recebimento do pedido confirmado | Responder; não é expurgo | LGPD art. 19 (citado no código: `RESPONSE_DEADLINE_DAYS = 15` em `src/features/lgpd/dsrRequest.service.ts:60`) | Dora 08 (LGPD/DSR) | **Vigente no código** |
| DSR — token de verificação/status | 72 horas, uso único | Emissão do token | Token expira; novo pedido gera novo token | Spec interna citada no código (`VERIFICATION_TOKEN_TTL_MS`, "spec do 21: 24–72h"); sem base legal específica localizada | Dora 08 | **Vigente no código** |
| DSR — registro do pedido (e-mail e detalhes cifrados) | Ciclo do pedido + prazo de prova (**valor não fixado**) | Encerramento do pedido | Expurgo/anonimização do registro | ROPA: art. 7º, II; ônus da prova art. 8º, §2º e conservação art. 16, I — nenhum dos dois fixa número de dias | Dora 08 + controlador | **PENDENTE DE DECISÃO** — não há `delete` desta tabela em `src/` (matriz de retenção) |
| AuditLog (actorId, IP, detalhes de ações) | **Sem prazo vigente** (o antigo `auditLogDays: 365` foi removido por ser ficção: calculava corte nunca usado) | — | Nenhuma hoje; expurgo exigiria migration derrubando o trigger `auditlog_no_mutation` (ato deliberado) | Append-only: migration `20261114160000_auditlog_append_only_immutability`. ROPA cita 6 meses para *logs de conexão de operadores* (Marco Civil) — **não comprovado que AuditLog = registro de acesso do art. 15 do Marco Civil**; equiparar exige fundamentação | Ciro 20 / controlador | **PENDENTE DE DECISÃO** |
| Svix/webhooks — payload e tentativas de entrega | 30 dias (**HIPÓTESE INTERNA**) | Criação/entrega final do evento | Expurgo do payload | Sem fundamentação jurídica localizada; Svix nem existe na main (só no PR #890, Lia 29, rascunho) | Lia 29 | **PROPOSTA — não fixar sem decisão** |
| Svix/webhooks — metadados de entrega/DLQ (sem payload) | 90 dias (**HIPÓTESE INTERNA**) | Entrega final ou ida para DLQ | Expurgo dos metadados | Idem; analogia operacional com `DomainEventOutbox` vigente (publicado 30 d / DLQ 90 d / consumo 30 d) é só analogia, não base legal | Lia 29 | **PROPOSTA — não fixar sem decisão** |
| Voz — áudio bruto (`VoiceCallLog.recordingUrl`) | 90 dias | Fim da chamada/gravação | Exclusão do blob | ROPA (VoiceHub): 90 dias, base art. 7º, I e IX. **Conflito:** `inventario-dados.md` §2 e o metadado `retention: 'voice-call-recordings-7y'` em `src/features/voice-hub/recording/storage.ts:97` dizem 7 anos "compliance telecom" **sem citar norma** — 7 anos **não** se mantém sem fundamentação jurídica | Aurora 60 (voz) + controlador | **CONFLITO — decisão do controlador**; proposta consolidada: 90 dias |
| Voz — transcrição | Anonimizada após o prazo do áudio; prazo próprio **não fixado** | Fim da chamada | Redação de PII / anonimização | ROPA: "transcrição anonimizada"; `CopilotoTranscriptSegment`: inventario diz "expurgo programado pós-chamada", mas nada está agendado (só `updateMany` no erasure) | Aurora 60 | **PENDENTE DE DECISÃO** |
| Logs técnicos (contexto, já vigente) | AILog 90 d; BitrixSyncLog/ExternalCrmSyncLog 60 d | Criação do registro | `DELETE` em lote por organização | Valores preexistentes no código (`DEFAULT_RETENTION_POLICY`); rotina `executeRetentionPurge` **não agendada** | Ciro 20 | Vigente no código, sem agendamento |

## Inconsistências encontradas

1. **Voz 90 dias × 7 anos** — três fontes divergem (ROPA 90 d; inventario-dados 7 anos;
   código grava metadado `voice-call-recordings-7y`). Nenhuma fonte dos 7 anos cita a norma
   de telecom que o imporia. Pela missão, 7 anos sem fundamentação não se fixa; a proposta
   consolidada é 90 dias, mas trocar o metadado no código e o inventario é ato posterior à
   decisão do controlador (muda comportamento/metadado de objetos novos).
2. **AuditLog 365 dias era ficção** — já corrigido na main (remoção de `auditLogDays`, PR #779);
   segue sem prazo e sem rotina possível sem migration deliberada.
3. **DSR sem expurgo do registro** — prazo de resposta (15 d) e token (72 h) estão no código,
   mas o registro do pedido não tem prazo numérico nem rotina de expurgo.
4. **Svix inexistente na main** — busca na fonte viva só achou menções em skills de teste;
   a implementação está no PR #890 (rascunho). Logo 30/90 é hipótese sobre algo ainda não
   mergeado; não pode virar constante vigente antes do PR e da decisão.
5. **Rotinas não agendadas** — `executeRetentionPurge` (logs técnicos) e expurgo de áudio/
   transcrição não têm agendamento; prazo em documento sem rotina não é retenção executada.

## O que NÃO foi feito (propositalmente)

- Nenhum prazo jurídico novo fixado; nenhum "7 anos" mantido como válido.
- Nenhuma mudança de comportamento de expurgo; nenhum expurgo executado.
- Nenhuma alteração de código nesta entrega: só este documento em `docs/lgpd/`. O alinhamento
  de `inventario-dados.md` e do metadado em `storage.ts` fica para ato posterior, se o
  controlador confirmar 90 dias para voz com fundamentação.
