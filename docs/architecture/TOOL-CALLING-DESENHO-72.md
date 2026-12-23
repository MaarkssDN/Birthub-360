# 72 Ada — Desenho tool calling / disponibilidade de tools (B-08)

Data: 2026-12-13 ~01:17 -03 · Despacho: Astra 00 (reserva desenhada
`DEMANDAS-DESENHADAS.md`: "72 Ada tools", apoio a Orion 70/Gaia 77/Mina 79)

## Registro / lock

- Clone isolado: `~/workspace/birthub360-ada-tool-calling`
- Branch: `agente/72-tool-calling` (criada localmente no clone)
- Base: main `a3ae71310f151d315f12bf78cb2b85b02208706d` (merge PR #811)
- Lock proposto/detido por Ada 72: `src/lib/ai/tools/**`, trecho tool-calling de
  `src/lib/ai/gateway/chat-model.ts` e contrato de
  `src/lib/voice-runtime/ToolEngine.ts`. Fora do lock (só leitura/coordenação):
  catálogo LangChain `src/features/intelligence/tools/**` (Orion 70),
  guardrails (Gaia 77), executores job-roles, UI ToolRegistry (Lena 65).
- Sem push/PR/merge/deploy. R$ 0, dados sintéticos, sem autoaprovação.

## Execução — Fatia 1 (2026-12-13, clone destravado por Marcelo via Astra)

Clone destravado e Fatia 1 implementada nesta branch: gateway lista/executa
pela camada Ada (`listToolsForModel`/`execute`), erro por tool_call volta como
mensagem `role:'tool'` tipada sem derrubar o invoke, argumentos JSON
inválidos/não-objeto viram erro (nunca `{}` silencioso) e tool registrada
direto no engine continua anunciada (metadado `isAvailable=false` manda e a
retira). Fatias 2–3 seguem desenho, sem implementação.

## Inventário (arquivo:linha, base a3ae7131)

### O que existe e está correto

1. **Engine único, sem split-brain** — `src/lib/ai/tools/registry.ts:31-33`:
   `toolRegistry = toolEngine` (singleton de
   `src/lib/voice-runtime/ToolEngine.ts:173`). Correção B-08 da Onda 4.
2. **Engine** — `ToolEngine.ts:58-173`: `registerTool` (:60),
   `executeTool` (:64) com allowlist por tenant (`ctx.allowedTools`, :83-93),
   `requiredPermission` × `ctx.grantedPermissions` (:97-108), timeout rígido
   capado em 15 s (`MAX_RUNTIME_TOOL_TIMEOUT_MS`, :19; clamp :114),
   `getAvailableTools(ctx)` filtrando allowlist+permissão (:148-171),
   observabilidade start/denied/completed/timeout/failed.
3. **Camada IA (Ada)** — `src/lib/ai/tools/executor.ts:78-179`:
   `AiToolRegistry` com `argsSchema` zod validado antes de executar (:152-165,
   inválido → `ToolInputValidationError`, tool não roda), `isAvailable`
   fail-closed (:98-112; health-check que lança = indisponível),
   `listToolsForModel` só anuncia allowlist+permissão+disponível (:119-139),
   `registerAiTool`/`aiToolRegistry` singleton (:174-179).
4. **Gateway** — `src/lib/ai/gateway/chat-model.ts:286-356`: monta catálogo
   function-calling, loop até `maxToolRounds` (default 5, :300), executa
   tool_calls e devolve mensagens `role:'tool'`; tipos em
   `src/lib/ai/gateway/types.ts:11-40` (`toolContext?: ToolExecutionContext`).
5. **Testes existentes** (não executados nesta frente): 12 casos
   `src/lib/ai/tools/__tests__/aiToolRegistry.test.ts`, 6 em `registry.test.ts`,
   3 em `src/lib/ai/__tests__/gatewayToolCalling.test.ts`.
6. **HTTP tool (voz)** — `src/lib/voice-runtime/HttpToolExecutor.ts:25-150`:
   timeout 4 s default/6 s máx., retry ≤1, `isSafeToolUrl` (:60),
   `AbortSignal.timeout` (:131), falha resolvida como `{ok:false}`.
7. **Catálogo real de tools do enxame** —
   `src/features/intelligence/tools/capabilityToolRegistry.ts:52-431`:
   catálogo universal LangChain (`DynamicStructuredTool`), kits por papel
   `getToolsForSwarmRole` (:365, bdr/sdr/closer/crm/ops/universal), consumido
   por bdr/closer/crm/universalSpecialist agents.
8. **Executores job-roles** — `src/features/job-roles/services/toolExecutors.ts`
   (912 linhas): `TOOL_EXECUTORS` (:824), timeout default **120 s** (:876),
   consumido por `agentRuntime.service.ts:193`.

### Lacunas (o desenho ataca nesta ordem)

- **P1 — Tool calling do gateway está morto em produção.** Busca textual em
  `src/**` (fora testes): **nenhum** chamador de `registerAiTool`/
  `aiToolRegistry.register`/`toolEngine.registerTool` e **nenhum** chamador
  passa `toolContext` a `getAiModel` (só `gatewayToolCalling.test.ts:133,226`).
  Catálogo anunciado = vazio; B-08 "tools inacessíveis" persiste na prática,
  apesar de engine+camada+testes existirem.
- **P1 — Gateway contorna a camada Ada.** `chat-model.ts:288` usa
  `toolRegistry.getAvailableTools` e `:342` `toolRegistry.executeTool`
  direto: `isAvailable` (disponibilidade B-08) e `argsSchema` (validação zod)
  **nunca** são aplicados no caminho real da LLM. Anuncia tool com backend
  fora e executa argumento não validado contra schema.
- **P1 — Erro de tool derruba o invoke inteiro.** Loop sequencial
  `chat-model.ts:340-354` sem try/catch por tool_call: permissão negada,
  timeout ou erro da tool aborta a resposta toda, sem mensagem `role:'tool'`
  de erro para o modelo se corrigir. `parseToolArguments` (:233-239):
  JSON inválido lança; não-objeto vira `{}` silenciosamente.
- **P2 — Três silos de tools sem ponte:** (a) engine/gateway
  (`lib/ai/tools`), (b) catálogo LangChain do enxame
  (`capabilityToolRegistry`, com tools de escrita: e-mail, mensageria,
  promoção ao CRM, sync multi-CRM), (c) `TOOL_EXECUTORS` job-roles
  (timeout 120 s × 15 s do engine). `ToolPermissionPolicy`
  (`gateway/toolPermissionPolicy.ts`, 30 linhas) não tem nenhum consumidor —
  política morta/duplicada com allowlist do engine.
- **P2 — Observabilidade vaza payload:** `ToolEngine.ts:104-108` loga `args`
  crus e `:121-125` loga `result` cru (PII potencial de lead/contato) sem
  redação. Coordenar com Gaia 77/Teca 67 (sanitização fail-closed).
- **P2 — Timeout não cancela a tool:** `Promise.race` (:120) abandona a
  espera, mas `tool.execute` segue rodando (efeito colateral pode concluir
  depois do timeout reportado). Sem `AbortSignal` no contrato
  `ToolDefinition.execute` (:54). Registro duplicado sobrescreve em silêncio
  (`registerTool` :60-62, `AiToolRegistry.register` executor.ts:84-87);
  sem `unregister`/isolamento — testes poluem o singleton.
- **P2 — Sem classificação leitura×escrita nem idempotência:** nada distingue
  tool que só lê de tool que envia e-mail/mensagem ou grava CRM; sem chave de
  idempotência, retry de rodada pode duplicar efeito. Sem cache/TTL de
  `isAvailable` (health-check a cada listagem+execução).

## Desenho — fatias (cada uma: clone/branch acima, testes sintéticos, G4)

### Fatia 1 — Gateway usa a camada Ada (sem tool nova)
- `chat-model.ts`: catálogo via `aiToolRegistry.listToolsForModel(ctx)`,
  execução via `aiToolRegistry.execute(...)`; manter engine como revalidação.
- Erro por tool_call vira mensagem `role:'tool'` com erro tipado
  (permissão/indisponível/schema/timeout/falha), sem derrubar o invoke;
  limite de rodadas e orçamento inalterados. `parseToolArguments` inválido →
  erro de tool, nunca `{}` silencioso.
- Testes: gateway anuncia só disponível+permitida; args inválidos não
  executam; erro de uma tool não mata as demais nem a resposta; regressão dos
  3+12+6 casos existentes. Gates locais do domínio (`src/lib/ai/AGENTS.md`):
  tsc, lint, testes do domínio, build — só após destrave do clone.

### Fatia 2 — Bootstrap de registro (catálogo real, somente leitura primeiro)
- Adaptador `capabilityToolRegistry → AiToolDefinition` em módulo de bootstrap
  server-only, registro idempotente (nome duplicado = erro, não sobrescrita):
  `parameters` a partir do schema zod da `DynamicStructuredTool`,
  `argsSchema` = mesmo schema, `isAvailable` por dependência declarada.
- Primeira leva **somente tools de leitura** (ex.: busca/contexto de lead,
  battlecard, playbook, health de deal — lista exata a confirmar com Orion 70
  na fonte). Tools de escrita (e-mail/mensageria/CRM/sync) fora até decisão.
- `toolContext` derivado **no servidor** da config do agente/tenant
  (allowedTools/grantedPermissions nunca vindos do cliente/LLM); primeiro
  chamador real de `getAiModel` com toolContext nomeado na fatia.

### Fatia 3 — Endurecimento do engine
- `AbortSignal` opcional em `ToolDefinition.execute`, abortado no timeout;
  tools HTTP repassam ao fetch (padrão `HttpToolExecutor.ts:131`).
- Redação de `args`/`result` na observabilidade (chaves sensíveis/PII,
  fail-closed — revisão Gaia 77); métricas por tool (latência, erro, timeout)
  sem payload.
- Cache curto de disponibilidade (TTL + invalidação em falha), classificação
  `read|write` + `requiredPermission` para escrita, chave de idempotência
  obrigatória em escrita; aposentar ou ligar `ToolPermissionPolicy` (sem
  política morta). Convergência de timeout com job-roles é decisão à parte
  (15 s × 120 s) — não unificar sem dono (Orion 70).


## Matriz de autonomia de Marcelo (2026-12-13) × catálogo real — Fatia 2

Autorização de Marcelo nesta data, aplicada em
`src/features/intelligence/tools/catalogAutonomy.ts` (classificação das 29
tools do `capabilityToolRegistry`, adaptador p/ a camada Ada, testes em
`__tests__/catalogAutonomy.test.ts`). G4 da Fatia 1 (`5c6f9806`) APROVADO
COM RESSALVAS pelo Silas: R1 mutação exige confirmação + permissão por
organização (esta matriz/RBAC), R2 tokens de tool call no teto de IA
(usage das rodadas já somado no gateway).

| Capacidade | Autonomia | Tools do catálogo |
|---|---|---|
| Consultar leads/contatos/empresas | Automática | `search_leads`, `get_lead_context`, `summarize_lead_history`, `cnpj_lookup`, `company_discovery`, `universal_email_intelligence`, `universal_messaging_hub:read_messages`, `multi_crm_sync:list_connections`, `universal_tasks_and_notes:list_*` |
| Consultar pipeline/oportunidades | Automática | `pipeline_management`, `check_deal_health`, `inspect_contract_readiness` |
| Consultar agenda/disponibilidade | Automática | `universal_meetings_hub:get_booking_links/list_upcoming` |
| Consultar métricas/relatórios | Automática | `forecast`, `competitor_analysis`, `cross_sell_analysis`, `churn_analysis`, `market_research`, `search_playbook`, `get_objection_battlecard` |
| Criar tarefas / notas internas | Automática e auditada* | `universal_tasks_and_notes:create_task/create_note` (*hoje propõe p/ aprovação, DEM-011 — mais restritivo; separar interno×externo no executor p/ liberar o automático), `universal_meetings_hub:synthesize_transcript` |
| Preparar propostas/mensagens | Somente rascunho | `generate_proposal`, `generate_cold_email_copy`, `script_and_prompt_factory`, `universal_office_suite` |
| Alterar dados cadastrais | Aprovação humana | `update_lead_qualification` (propõe), `promote_and_enrich_lead`, `lead_enrichment`, `multi_crm_sync:create/update` (não executa sem aprovação) |
| Alterar estágio de negociação | Aprovação humana | via `multi_crm_sync:create/update` (não executa sem aprovação); nenhuma tool interna de estágio no catálogo |
| Enviar e-mails/WhatsApp | Aprovação humana | `cadence` (propõe), `universal_messaging_hub:send_or_propose_message`, `universal_notifications_dispatcher` (não executa sem aprovação) |
| Realizar ligações | Aprovação humana | nenhuma tool de ligação no catálogo (voz é frente Aurora 60) |
| Confirmar agendamentos externos | Aprovação humana | `universal_meetings_hub:schedule_meeting` (não executa sem aprovação) |
| Operações financeiras | Bloqueada | nenhuma no catálogo; tool desconhecida = bloqueada por padrão |
| Excluir registros / alterar permissões | Bloqueada | `multi_crm_sync:delete` bloqueada; nenhuma de permissão no catálogo |

Controles no adaptador: RBAC por permissão (`tools:read:crm/pipeline/agenda/
metrics`, `tools:write:internal`, `tools:draft`, `tools:approval-required`)
conferido no anúncio e na execução por ação; isolamento por organização —
`organizationId` do modelo é descartado e não é anunciado, tenant vem de
`ctx.tenantId` (servidor) e é fixado no AsyncLocalStorage; idempotência de
escrita/rascunho/proposta (30 min, em memória; `AIPendingAction` já deduplica
no banco); auditoria estruturada sem payload (tenant/tool/ação/autonomia/
desfecho); rate limit por organização+tool (60/min leitura, 20/min escrita)
além do timeout de 15 s do engine. Ação não mapeada de tool multi-ação =
bloqueada.

Bootstrap ligado (branch `agente/72-tool-bootstrap-context`):
`registerGatewayCatalogTools()` roda em `bootstrapApplicationServices()` e
`deriveToolContextFromSession({organizationId, role})` deriva
allowedTools/grantedPermissions da sessão autenticada no servidor
(VISUALIZADOR só leitura; SDR/CLOSER/GESTOR/ADMIN + escrita interna, rascunho
e propor aprovação; papel desconhecido/sem organização = contexto vazio).
Registrar não anuncia nada: falta o chamador do gateway (rota/copiloto)
passar esse `toolContext` — até lá, nenhuma tool é anunciada em produção.

## Fora de escopo
Tool nova de negócio; escrita externa (e-mail/WhatsApp/CRM) sem aprovação;
PSTN/telefonia; troca de provider/modelo; produção/deploy; custo > R$ 0.

## Decisões que voltam a Marcelo (via Astra, não bloqueiam Fatia 1)
1. ~~Aval para processar o clone travado~~ — destravado em 2026-12-13.
2. Catálogo inicial somente-leitura da Fatia 2: aprovar lista com Orion 70.
3. Tools de escrita via tool calling: exigem aprovação humana por ação ou
   permissão de tenant basta? (impacta Fatia 3/idempotência)
4. Timeout único 15 s para toda tool de IA ou exceção nomeada p/ job-roles?

## Revisão pedida
Orion 70 (dono enxame/catálogo) e Gaia 77 (guardrails/redação) sobre este
desenho; G4 do Silas 09 quando houver SHA de código (regra 007).
