# DEM-20261209-SCHEMATHESIS-VALIDACAO — Triagem da validação frouxa apontada pelo Schemathesis

> Ficha parcial: contém SOMENTE o "Registro do Agente 94" (dados do fuzz). A seção do Agente 00,
> o INDEX e a classificação final ficam com o Agente 00; a triagem por operação é da Zara (21).

## Registro do Agente 00 — Astra

- Status: EM_VALIDAÇÃO (aguarda CI do head do #567 e parecer do Agente 09 no SHA exato).
- Decisão de escopo (aprovada por Marcelo, 2026-12-09): o #567 fecha 5xx (ST101/ST102), 405 sem `Allow`
  (ST204) e conformidade de resposta (ST108). ST201/ST202/ST103 (validação frouxa) viram demanda
  própria, triada pela Zara (21), e não bloqueiam o #567.
- Evidência local (Schemathesis 4.33.4, servidor real tsx + Postgres 16 + Redis, config e exclusões
  idênticas às do workflow, `-n 15`, 900 s, head integrado): ST204 = 0; bloqueantes restantes na
  última rodada = ST101 1, ST108 1, ST302 3, todos tratados depois pelo Agente 40 (`478eac91`).
  ST202 233, ST201 46 e ST103 48 permanecem como relatório. A última correção do Agente 40 NÃO foi
  reexecutada no fuzz completo; só o CI confirma.
- Não executado: suíte de integração (exige Docker, indisponível no ambiente local).
- Decisão humana (Marcelo, 2026-12-09): Quality Gate do SonarCloud (cobertura em código novo 70% < 80%;
  duplicação 9,7% > 3%) aceito como DIFERENÇA DOCUMENTADA DE CONFIGURAÇÃO no #567 (opção 2), sem alterar o
  gate. SonarCloud não é check obrigatório nos rulesets da `main` (main-1/main-2, verificado). Dono: Agente 00;
  demanda posterior: calibrar o gate ("código novo" por versão), contar cobertura de integração e reduzir
  duplicação real. Prazo sugerido: 2027-01-08.
- Pendências: triagem por operação (Zara 21); reprocessar os números com o artefato mais novo do CI;
  possível ST302 em crm360 (documents, deal items), sem alteração nesta rodada.

## Registro do Agente 94 — Tess

### Contexto e decisão
- Origem: PR #567. Em 2026-12-09 o dono do produto (Marcelo) aprovou, no chat da sessão do 94,
  rebaixar **ST201, ST202 e ST103** de bloqueantes para "só reportam" em `api-schema-fuzz.yml`.
  Seguem **bloqueantes**: ST101/ST102 (5xx), ST204 (405 com `Allow`), ST108 (conformidade de
  resposta), demais códigos objetivos, erros de execução e relatório sem cobertura.
- Mecanismo: nenhum check foi desligado. O fuzz roda com todos os checks e
  `scripts/ci/schemathesis-gate.py` lê o relatório JSON; ST201/ST202/ST103 viram `::warning::` e
  o relatório continua publicado como artefato. Reverter: esvaziar `REPORT_ONLY` no gate quando
  esta demanda fechar.
- Fonte dos dados abaixo: log do job 148494538005 (run 48357468650, SHA 2210f1ff, rodada
  principal, fases exemplos/coverage/fuzzing; a fase Stateful não está incluída). Não é o artefato
  JSON (download bloqueado no ambiente). Os números mudam a cada run (Hypothesis); reprocessar com
  o artefato `schemathesis-report-<run>` mais recente antes de triar.

### Totais (rodada principal)
| Código | Significado | Casos | Operações |
|---|---|---|---|
| ST201 | Requisição que viola o schema foi aceita (validação frouxa no código) | 55 | 55 |
| ST202 | Requisição válida pelo schema foi rejeitada (spec mais estrito que o código) | 141 | 138 |
| ST103 | Status não documentado no spec | 39 | 37 |

### Pedido à Zara (21)
Para cada linha: decidir se o defeito é do **código** (apertar a validação → dono do domínio) ou do
**spec** (corrigir `docs/openapi.yaml`). Não é artefato do harness: o falso ST201 de cookie fixo foi
eliminado (274 → 55 casos). ST103 com status 5xx já bloqueia via ST101 e deve ser tratado como 500
de código, não de spec.

### Achados por operação
| Operação | ST201 (entrada inválida aceita) | ST202 (entrada válida rejeitada) | ST103 (status não documentado) |
|---|---|---|---|
| `POST /access-requests` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /access-requests/grants/{grantId}/revoke` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /activities` | — | 1× 400 {"success":false,"error":"A data inicial deve ser anterior à final.","code":"VALIDATION_ERROR"," | — |
| `POST /activities` | — | — | 1× HTTP 404 |
| `PUT /activities/{id}` | 1× in body - violates 'required' at /components/schemas/ActivityInput (was type, owner, date, leadId) | 1× 400 {"success":false,"error":"Data civil inexistente no calendário: \"0028-01-01\".","code":"VALIDAT | — |
| `POST /activities/{id}/snooze` | 1× in body - violates 'enum' at /properties/duration | — | — |
| `GET /agent-builder/proposals` | — | — | 1× HTTP 400 |
| `POST /agent-bus` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /agent/audit-logs` | 1× parameter 'result' in query - result: Invalid enum value | — | — |
| `GET /agent/characters/activity` | 1× parameter 'limit' in query - value greater than maximum | — | — |
| `POST /agent/commercial-cell/churn-retention/run` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/commercial-cell/contract-signature/run` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/commercial-cell/coordinator-commercial/run` | — | — | 1× HTTP 500 |
| `POST /agent/commercial-cell/executive-director/run` | — | — | 1× HTTP 500 |
| `POST /agent/commercial-cell/manager-commercial/run` | — | — | 1× HTTP 500 |
| `POST /agent/commercial-cell/revenue-intelligence/run` | — | — | 1× HTTP 500 |
| `POST /agent/commercial-v3/context` | — | 1× 400 {"success":false,"error":"SkillId não pertence ao agente supervisor ou inexiste: aaaaaaaaaaaaaaa | — |
| `POST /agent/commercial-v3/dispatch` | — | 1× 400 {"success":false,"error":"SkillId não pertence ao agente supervisor ou inexiste: aaaaaaaaaaaaaaa | — |
| `GET /agent/cost-analysis` | 1× parameter 'days' in query - value smaller than minimum | — | — |
| `PUT /agent/ecosystem/connectors/{provider}` | — | 2× 400 {"success":false,"error":"Informe a Slack Incoming Webhook URL.","code":"VALIDATION_ERROR","retr | — |
| `POST /agent/ecosystem/events/ingest` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/ecosystem/office/generate` | 1× in body - slides -> Array with invalid items: slideNumber: Incorrect type | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | 1× HTTP 500 |
| `POST /agent/success-prediction` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/swarm/learn` | 1× Missing request body | — | — |
| `POST /agent/swarm/learn/approve` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/swarm/learn/reject` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/swarm/learn/rollback` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/swarm/mission` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /agent/swarm/stream` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /agent/usage-heatmap` | 1× parameter 'days' in query - value smaller than minimum | — | 1× HTTP 500 |
| `GET /agents` | 1× parameter 'activeOnly' in query - activeOnly: Invalid enum value | — | — |
| `GET /analytics/dashboard` | 1× parameter 'months' in query - value greater than maximum | — | — |
| `GET /analytics/productivity-heatmap` | 1× parameter 'days' in query - value greater than maximum | — | — |
| `GET /analytics/unified-timeline` | 1× parameter 'period' in query - period: Invalid enum value | — | — |
| `GET /analytics/unified-timeline/export` | 1× parameter 'period' in query - period: Invalid enum value | — | — |
| `POST /api-keys` | — | 1× 400 {"success":false,"error":"Payload inválido.","issues":[{"origin":"string","code":"too_small","mi | — |
| `POST /auth/sign-in/email` | — | — | 1× HTTP 403 |
| `POST /auth/sign-up/email` | 1× in body - organizationId: Incorrect type | 1× 400 {"message":"organizationId is not allowed to be set","code":"FIELD_NOT_ALLOWED"}' | — |
| `POST /automations` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `PUT /automations/{id}` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /bitrix/connect` | — | 1× 400 {"success":false,"error":"Informe a URL do webhook de entrada do Bitrix24.","code":"VALIDATION_E | — |
| `PUT /bitrix/connections/{connectionId}/inbound-events` | — | 1× 400 {"success":false,"error":"enabled deve ser booleano."}' | — |
| `POST /bitrix/daily-plan/activity` | — | 1× 400 {"success":false,"error":"title e channel são obrigatórios."}' | 1× HTTP 404 |
| `POST /bitrix/daily-plan/closing` | — | 1× 400 {"success":false,"error":"referenceDate e userComment são obrigatórios."}' | — |
| `POST /bitrix/daily-plan/complete` | — | 1× 400 {"success":false,"error":"itemType e itemId são obrigatórios."}' | — |
| `POST /bitrix/daily-plan/note` | — | 1× 400 {"success":false,"error":"itemType, itemId e note são obrigatórios."}' | — |
| `POST /bitrix/daily-plan/sync` | 1× in body - assignedById: Incorrect type | — | — |
| `GET /bitrix/deal-pipelines` | — | 1× 400 {"success":false,"error":"Informe connectionId (qual portal Bitrix consultar)."}' | — |
| `GET /bitrix/deal-stages` | — | 1× 400 {"success":false,"error":"Informe connectionId (qual portal Bitrix consultar)."}' | — |
| `GET /bitrix/deals` | — | 1× 400 {"success":false,"error":"Informe connectionId (qual portal Bitrix consultar)."}' | — |
| `POST /bitrix/deals/import` | — | 1× 400 {"success":false,"error":"connectionId é obrigatório."}' | — |
| `POST /bitrix/extractions` | — | 1× 400 {"success":false,"error":"connectionId é obrigatório."}' | — |
| `GET /bitrix/fields` | — | 1× 400 {"success":false,"error":"Informe connectionId (qual portal Bitrix consultar)."}' | — |
| `GET /bitrix/hub-tasks` | — | 1× 400 {"success":false,"error":"Conexão com Bitrix24 não encontrada para esta organização.","code":"VA | — |
| `POST /bitrix/hub-tasks` | — | 1× 400 {"success":false,"error":"text e assigneeId são obrigatórios."}' | — |
| `POST /bitrix/hub-tasks/{id}/toggle` | — | 1× 400 {"success":false,"error":"Conexão com Bitrix24 não encontrada para esta organização.","code":"VA | — |
| `GET /bitrix/lead-statuses` | — | 1× 400 {"success":false,"error":"Informe connectionId (qual portal Bitrix consultar)."}' | — |
| `GET /bitrix/leads` | — | 1× 400 {"success":false,"error":"Informe connectionId (qual portal Bitrix consultar)."}' | — |
| `POST /bitrix/leads/export-batch` | 1× in body - leadIds -> Array with invalid items: Incorrect type | 1× 400 {"success":false,"error":"Bitrix24 não está conectado para esta organização.","code":"VALIDATION | — |
| `POST /bitrix/leads/import` | — | 1× 400 {"success":false,"error":"connectionId é obrigatório."}' | — |
| `POST /bitrix/leads/{leadId}/comment` | — | 1× 400 {"success":false,"error":"comment é obrigatório."}' | — |
| `POST /bitrix/leads/{leadId}/export` | — | 1× 400 {"success":false,"error":"Bitrix24 não está conectado para esta organização.","code":"VALIDATION | — |
| `GET /bitrix/sync-logs` | 1× parameter 'take' in query - value greater than maximum | — | 1× HTTP 500 |
| `GET /bitrix/sync-rules` | — | — | 1× HTTP 500 |
| `POST /bitrix/sync-rules` | — | 1× 400 {"success":false,"error":"connectionId é obrigatório."}' | — |
| `PUT /bitrix/sync-rules/{id}` | — | 1× 400 {"success":false,"error":"active deve ser booleano."}' | — |
| `GET /bitrix/users` | — | 1× 400 {"success":false,"error":"Informe connectionId (qual portal Bitrix consultar)."}' | — |
| `GET /bug-reports` | 1× parameter 'status' in query - invalid enum value | — | — |
| `POST /bug-reports` | 1× in body | 1× 400 {"success":false,"error":"Título e descrição são obrigatórios.","code":"VALIDATION_ERROR","retry | — |
| `POST /cadence/leads/{leadId}/schedule-meeting` | — | 2× 422 {"success":false,"error":"Confirmação de horário não é verificável — informe um horário futuro v | — |
| `POST /cadence/opt-outs` | 1× Missing request body | — | — |
| `GET /cadence/runs` | — | 1× 400 {"success":false,"error":"Status de cadência inválido: 'OPEN'. Use Active, Paused, Stopped, Comp | 1× HTTP 400 |
| `POST /cadence/sequences` | — | 1× 400 {"success":false,"error":"Sequência inválida: Toque 1: conteúdo obrigatório para email.","code": | — |
| `POST /calendar/booking-links` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /capabilities` | 1× parameter 'activeOnly' in query - invalid enum value | — | — |
| `POST /capabilities/check` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /commercial-agent/nba/{id}/feedback` | 1× in body - violates 'type' at /properties/feedbackType (was string, became integer) | — | — |
| `POST /commercial-intelligence/ai/bitrix-note` | — | 1× 400 {"success":false,"error":"leadId é obrigatório."}' | — |
| `POST /commercial-intelligence/ai/executive-summary` | — | — | 1× HTTP 409 |
| `POST /commercial-intelligence/ai/loss-reason-analysis` | — | — | 1× HTTP 404 |
| `GET /commercial-intelligence/export` | 1× parameter 'format' in query - format: Invalid enum value | — | — |
| `PUT /commercial-intelligence/goals` | — | 1× 400 {"success":false,"error":"amount precisa ser um número maior ou igual a zero"}' | — |
| `GET /commercial-intelligence/hiring-scenario` | 1× Missing 'additionalReps' at query | — | — |
| `POST /commercial-intelligence/predictive/rebalance/approvals` | — | 1× 422 {"success":false,"error":"Payload inválido.","details":{"toOwner":["toOwner deve ser diferente d | — |
| `POST /companies` | 1× in body - owner: Incorrect type | — | — |
| `GET /companies/market-intelligence` | 1× parameter 'uf' in query - uf: Value not matching the '^[A-Z]{2}$' pattern | 1× 400 {"success":false,"error":"CNPJ deve conter 14 posições (ou 8, para buscar pela raiz de matriz/fi | — |
| `PUT /companies/{id}` | 1× Missing request body | — | — |
| `GET /contacts` | 1× parameter 'page' in query - page: Incorrect type | — | — |
| `POST /contacts` | 1× in body - birthDate: Value not matching the 'date-time' format | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `PUT /contacts/{id}` | 1× Missing request body | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /copiloto-ia/bitrix-field-mappings` | — | 1× 400 {"success":false,"error":"Campo obrigatório: \"semanticField\".","code":"VALIDATION_ERROR","retr | — |
| `GET /copiloto-ia/conversations` | 1× parameter 'status' in query - status: Invalid enum value | — | — |
| `POST /copiloto-ia/conversations` | — | — | 1× HTTP 404 |
| `POST /copiloto-ia/conversations/{id}/audio/complete` | — | 1× 400 {"success":false,"error":"Campo obrigatório: \"objectKey\".","code":"VALIDATION_ERROR","retryabl | — |
| `POST /copiloto-ia/conversations/{id}/consent` | — | 1× 400 {"success":false,"error":"Campo obrigatório: \"method\".","code":"VALIDATION_ERROR","retryable": | — |
| `POST /copiloto-ia/conversations/{id}/crm-field-suggestions` | — | 1× 400 {"success":false,"error":"Campo obrigatório: \"entityId\".","code":"VALIDATION_ERROR","retryable | — |
| `POST /copiloto-ia/conversations/{id}/insights` | — | 1× 400 {"success":false,"error":"Campo obrigatório: \"type\".","code":"VALIDATION_ERROR","retryable":fa | — |
| `POST /copiloto-ia/conversations/{id}/transcript-segments` | — | 1× 400 {"success":false,"error":"Campo obrigatório numérico: \"startMs\".","code":"VALIDATION_ERROR","r | — |
| `GET /copiloto-ia/leads/lookup` | — | 1× 400 {"success":false,"error":"Informe um e-mail, link do Bitrix24 ou id de Lead.","code":"VALIDATION | — |
| `GET /copiloto-ia/leads/search` | — | 1× 400 {"success":false,"error":"Digite ao menos 2 caracteres para buscar por nome.","code":"VALIDATION | — |
| `POST /copiloto-ia/leads/{leadId}/deal-health` | — | 1× 400 {"success":false,"error":"score precisa ser um inteiro entre 0 e 100.","code":"VALIDATION_ERROR" | — |
| `POST /crm/deals/{leadId}/items` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | 1× HTTP 500 |
| `POST /crm/documents` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `PUT /crm/documents/{id}` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /crm/documents/{id}/reconcile-stripe-payment` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /crm/documents/{id}/request-signature` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /crm/products` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /crm/saved-views` | — | 1× 400 {"success":false,"error":"Nome da view é obrigatório.","code":"VALIDATION_ERROR","retryable":fal | — |
| `GET /google/callback` | 1× Missing 'code' at query | — | — |
| `POST /integrations/3cx/call` | — | 1× 400 {"success":false,"error":"Nenhum PABX 3CX conectado para esta organização.","code":"VALIDATION_E | — |
| `POST /integrations/3cx/connect` | — | 1× 400 {"success":false,"error":"Informe a URL do servidor 3CX PABX (ex: https://my-pbx.3cx.us).","code | — |
| `GET /integrations/birth-voice/calls` | 1× parameter 'limit' in query - limit: Value greater than maximum | — | — |
| `POST /integrations/birth-voice/connect` | — | 1× 400 {"success":false,"error":"Informe a URL do Birth Voices Hub.","code":"VALIDATION_ERROR","retryab | — |
| `GET /integrations/email/messages` | — | 1× 400 {"success":false,"error":"leadId é obrigatório."}' | — |
| `POST /integrations/external-crm` | — | 1× 400 {"error":"Não foi possível criar a conexão. Verifique os dados e tente novamente."}' | — |
| `POST /integrations/external-crm/{id}/test` | — | 1× 400 {"success":false,"valid":false,"error":"Credenciais inválidas ou sem permissão de acesso no CRM  | — |
| `POST /integrations/omie/connect` | — | 1× 400 {"success":false,"error":"Informe a Chave de Integração (App Key) e o App Secret do Omie.","code | 1× HTTP 400 |
| `POST /integrations/slack/connect` | — | 1× 400 {"success":false,"error":"Informe a URL do Incoming Webhook do Slack ou um Bot Token (chat.postM | 1× HTTP 400 |
| `POST /integrations/slack/connections/{connectionId}/message` | — | — | 1× HTTP 404 |
| `POST /integrations/stripe/connect` | — | 1× 400 {"success":false,"error":"Informe a chave secreta da API do Stripe.","code":"VALIDATION_ERROR"," | 1× HTTP 400 |
| `GET /integrations/stripe/connections/{connectionId}/charges/{paymentId}` | — | 1× 400 {"success":false,"error":"Id de cobrança inválido — esperado o formato \"pi_...\" do Stripe.","c | — |
| `POST /intelligence` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /intelligence/agents/sdr/qualify` | 1× in body - leadId: Incorrect type | 1× 400 {"error":"Missing leadId"}' | — |
| `PUT /intelligence/ai-settings` | — | — | 1× HTTP 400 |
| `GET /intelligence/chatbook/history` | — | 1× 400 {"success":false,"error":"brand deve ser \"geral\"."}' | — |
| `POST /intelligence/qualify` | 1× in body - companyInfo: Incorrect type | — | — |
| `POST /intelligence/report` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /intelligence/roleplay/finish` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /intelligence/roleplay/history` | — | 1× 400 {"success":false,"error":"brand deve ser \"geral\"."}' | — |
| `GET /intelligence/search` | 1× parameter 'limit' in query - violates 'maximum' at /properties/limit | — | — |
| `POST /intelligence/studio` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /intelligence/studio/stream` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /intelligence/tools/custom` | — | 1× 400 {"success":false,"error":"name, category e prompt são obrigatórios"}' | — |
| `POST /intelligence/win-loss-analysis` | 1× in body - incorrect type | — | 1× HTTP 400 |
| `GET /job-roles` | 1× parameter 'activeOnly' in query - invalid enum value | — | — |
| `POST /job-roles/assignments` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /knowledge` | 1× in body | — | 1× HTTP 413 |
| `POST /knowledge/upload` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /leads` | 1× Missing request body | — | 1× HTTP 404 |
| `POST /leads/batch-update` | 1× in body - updates -> removeTags -> Array with invalid items: Incorrect type | — | — |
| `POST /leads/enrich-batch` | — | — | 1× HTTP 500 |
| `POST /leads/export/bitrix24` | — | 1× 400 {"success":false,"error":"Bitrix24 não está conectado para esta organização.","code":"VALIDATION | — |
| `POST /leads/import/bitrix24` | — | 1× 400 {"success":false,"error":"Nenhuma conexão Bitrix24 configurada.","code":"VALIDATION_ERROR","retr | — |
| `PUT /leads/{id}` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | 1× HTTP 500 |
| `POST /leads/{id}/enrich` | — | 1× 400 {"success":false,"error":"Lead sem empresa vinculada — não é possível enriquecer","code":"VALIDA | 1× HTTP 400 |
| `POST /leads/{leadId}/attachments` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /leads/{leadId}/attachments/upload-url` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /lgpd/audit-logs` | 1× parameter 'limit' in query - value greater than maximum | — | — |
| `POST /lgpd/opt-out` | 1× in body | 2× 400 {"success":false,"error":"contactId é obrigatório."}' | 1× HTTP 500 |
| `POST /market-intelligence/accounts/{id}/refresh` | — | 1× 422 {"success":false,"error":"Não há fonte real suficiente para atualizar a inteligência desta conta | — |
| `GET /memory/candidates` | — | — | 1× HTTP 400 |
| `POST /memory/candidates` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /mesa-tratamento/dashboard` | 1× parameter 'period' in query - invalid enum value | — | — |
| `POST /mesa-tratamento/lead/{id}/comment` | — | 1× 400 {"success":false,"error":"Este Lead ainda não está vinculado ao Bitrix24.","code":"VALIDATION_ER | — |
| `POST /mesa-tratamento/lead/{id}/decide` | 1× in body - violates 'type' at /properties/note (was string, became null) | — | — |
| `POST /mesa-tratamento/lead/{id}/reassign` | — | 1× 400 {"success":false,"error":"Selecione o novo responsável.","code":"VALIDATION_ERROR","retryable":f | — |
| `POST /mesa-tratamento/lead/{id}/register` | — | 1× 400 {"success":false,"error":"Registre uma observação antes de continuar.","code":"VALIDATION_ERROR" | — |
| `POST /mesa-tratamento/pomodoro/session` | — | 1× 400 {"success":false,"error":"Duração do bloco de foco inválida.","code":"VALIDATION_ERROR","retryab | — |
| `POST /mobile/field-meetings/sync` | — | 1× 400 {"success":false,"error":"Gravação de reunião de campo rejeitada: ausência de consentimento verb | 1× HTTP 500 |
| `DELETE /module-access/{userId}/{moduleKey}` | 1× parameter 'moduleKey' in path - invalid enum value | — | — |
| `GET /notifications` | 1× parameter 'unread' in query - invalid enum value | — | — |
| `PUT /organization-modules` | — | 1× 400 {"success":false,"error":"Módulo desconhecido: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa | — |
| `GET /playbook/objection-matrix` | 1× parameter 'brand' in query - invalid enum value | — | — |
| `POST /playbook/objection-matrix` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `GET /playbook/qualification-matrix` | 1× parameter 'brand' in query - invalid enum value | — | — |
| `POST /playbook/qualification-matrix` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prompts` | — | 1× 400 {"success":false,"error":"Nome do prompt é obrigatório.","code":"VALIDATION_ERROR","retryable":f | — |
| `POST /prospecting/cold-email` | — | 1× 400 {"success":false,"error":"targetEmail é obrigatório"}' | — |
| `POST /prospecting/companies/{id}/enrich-cascade` | 1× in body - async: Incorrect type | — | — |
| `POST /prospecting/decision-makers` | — | 1× 400 {"success":false,"error":"Informe um domínio válido da empresa"}' | — |
| `POST /prospecting/discover` | 1× Missing request body | — | — |
| `POST /prospecting/enrich` | — | 1× 400 {"success":false,"error":"URL bloqueada pela política de segurança SSRF"}' | — |
| `POST /prospecting/enrich-cnpj` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/icebreaker` | — | 1× 400 {"success":false,"error":"companyName é obrigatório"}' | — |
| `POST /prospecting/interpret` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/ocr` | — | 1× 400 {"success":false,"error":"Envie uma imagem no campo \"image\"."}' | — |
| `POST /prospecting/promote` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/reject` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/saved-searches` | 1× in body | 1× 400 {"success":false,"error":"name é obrigatório"}' | — |
| `POST /prospecting/tools/apollo` | 1× Missing request body | — | — |
| `POST /prospecting/tools/github` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/tools/github/profile` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/tools/hunter` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/tools/hunter/verify-email` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/tools/news` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /prospecting/tools/youtube` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /public/demo-leads` | 1× in body - website: Incorrect type | 1× 400 {"ok":false,"error":"invalid_payload","fields":{"consent":"required"}}' | — |
| `POST /role-supervisor/run` | — | 1× 400 {"success":false,"error":"Erro de Validação","code":"VALIDATION_ERROR","retryable":false,"reques | — |
| `POST /roleplay/sessions` | — | 1× 400 {"success":false,"error":"personaId é obrigatório"}' | 1× HTTP 404 |
| `PUT /settings/pillars/{pillar}` | — | 1× 400 {"success":false,"error":"Campo desconhecido para o pilar \"ai\": clickToCall"}' | — |
| `POST /social-selling/approach/generate` | — | — | 1× HTTP 500 |
| `POST /social-selling/interactions` | — | — | 3× HTTP 404, 429, 500 |
| `POST /team` | — | 1× 400 {"success":false,"error":"Nome é obrigatório."}' | — |
| `POST /team/invite` | — | 1× 400 {"success":false,"error":"Papel (role) inválido","code":"VALIDATION_ERROR","retryable":false,"re | — |
| `DELETE /team/{id}` | — | 1× 400 {"success":false,"error":"Você não pode excluir sua própria conta por aqui."}' | 1× HTTP 400 |
| `GET /usage` | 1× parameter 'days' in query - value greater than maximum | — | — |
| `POST /webhooks/voice-result` | — | — | 1× HTTP 400 |
| `POST /whatsapp/consent` | — | — | 1× HTTP 500 |
| `POST /whatsapp/send` | — | 1× 400 {"success":false,"error":"number e text são obrigatórios."}' | — |
| `GET /whatsapp/signals` | — | 1× 400 {"success":false,"error":"leadId é obrigatório."}' | — |

### Registro de teste
- `actionlint .github/workflows/api-schema-fuzz.yml` → exit 0. `bash -n scripts/ci/schemathesis-isolated-ops.sh` → ok.
- `scripts/ci/schemathesis-gate.py` testado localmente com relatórios de exemplo: ST101 bloqueia (exit 1); só ST103 passa (exit 0, warning); relatório ausente bloqueia.
- NÃO EXECUTADO: o fuzz completo com o gate no CI (depende do próximo run).
