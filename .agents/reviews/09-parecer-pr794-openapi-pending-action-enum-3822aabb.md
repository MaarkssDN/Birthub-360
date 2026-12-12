Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 00 — enum de `AIPendingAction.action` e `execution.reason` do retry no contrato OpenAPI — PR #794 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/00-openapi-pending-action-enum → main
Hash/Commit Auditado: 3822aabbbae85a8cdfbe17b67fae34cd714a88e6 (merge-base e87fff13f = main atual; 1 commit, 1 arquivo, +15/−1). Head conferido por `git fetch origin pull/794/head` no início e no fim da auditoria: o mesmo.
Parecer: APROVADO (condições: CI do SHA e decisão do Marcelo abaixo)

## Arquivos auditados (sha256, 16 primeiros hex)
- `docs/openapi.yaml` — ad74ef4437a913ab

## Verificações de Gate
- [x] Escopo: só `docs/openapi.yaml`. Duas mudanças: o enum de `components.schemas.AIPendingAction.properties.action` (`openapi.yaml:14873-14886`) passa de 3 para 11 valores, e `target_not_found` entra no enum de `data.execution.reason` de `POST /intelligence/pending/{id}/retry` (`openapi.yaml:4320`). Nenhum código, teste, rota, schema Prisma ou migração tocado.
- [x] Causa confirmada no log do CI: Schemathesis do #787 (job 150524123450) falhou com ST108 em `GET /intelligence/pending` (`"universal_tasks_and_notes" is not one of ...`); o do #781 (job 150524024882) com ST108 em `GET /intelligence/pending`, `GET /intelligence/pending/failed` e `POST /intelligence/pending/{id}/retry` (`universal_tasks_and_notes` e `"target_not_found" is not one of ...`). As duas mudanças do PR cobrem exatamente esses valores. A linha que o fuzz gerou vem de um caminho determinístico, sem LLM: `ingestEcosystemEvent` (`ecosystemPlaybooks.service.ts:683-713`) chama `universalTasksAndNotesTool` e `scriptAndPromptTool` direto, que desde o #786 gravam `AIPendingAction` via `pendingWriteProposal.ts`.
- [x] `reason`: o enum novo do retry é idêntico ao tipo `ExecutionResult.reason` (`aiPendingAction.service.ts:31-43`): `not_configured`, `send_failed`, `unsupported_action`, `missing_owner`, `credentials_unreadable`, `target_not_found`. Completo. O approve (`POST /pending/{id}/approve`) devolve o mesmo `execution`, mas o contrato dele é `DataEnvelope` genérico, sem enum de `reason`, então não fica inconsistente.
- [x] Outros pontos do contrato que expõem `AIPendingAction.action`: todos usam `$ref: '#/components/schemas/AIPendingAction'` (`GET /pending` `:4208`, `GET /pending/failed` `:4270`, retry `:4303`, `GET /pending/awaiting-outcome` `:4353`, `POST /pending/{id}/outcome` `:4387`). Não há cópia inline do enum; a mudança vale para os cinco. `execution.reason` só aparece inline no retry.
- [x] Quem cria `AIPendingAction` no código (todos os `aIPendingAction.create` em `src/`), e se o valor está no enum novo:
  - `sdrOutboundDraft.agent.ts:196` `send_email` — sim; `:353` `send_whatsapp_reply` — sim
  - `opsPendingActions.tool.ts:95` `create_follow_up` — sim; `:170` `notify_team` — sim
  - `swarmScheduler.service.ts:392` `send_whatsapp_reply` (`NEGOTIATOR_ACTION_TYPE`, `:349`) — sim; `:489` `swarm_recommendation` (`PENDING_ACTION_TYPE`, `:30`) — sim
  - `pendingWriteProposal.ts:53` (genérico), chamado por `crmTools.ts:217` `update_lead_qualification`, `scriptAndPromptTool.ts:127` `save_prompt`, `universalTasksAndNotesTool.ts:115` e `copywriterTool.ts:74` `universal_tasks_and_notes` — sim
  - `commercialTools.ts:203` `CADENCE_TOUCH` — **não** (ver D-1)
  - `universalMessagingTool.ts:140` `SEND_TEAMS_MESSAGE`, `:231` `SEND_TELEGRAM_MESSAGE`, `:281` `SEND_SMS_MESSAGE`/`SEND_WHATSAPP_MESSAGE` — **não** (ver D-1)
- [x] Valores do enum sem produtor: `send_whatsapp`, `send_sms` e `start_cadence` só existem como ramos do executor (`aiPendingAction.service.ts:226`, `:246`, `:285`); nenhum código cria `AIPendingAction` com eles (o `send_whatsapp` de `adaptiveMultichannelCadence.service.ts:42` é passo de cadência, outro modelo). Num schema de resposta, valor a mais não quebra validação (ver O-1).
- [x] Coluna `action` é `String` livre no Prisma (`schema.prisma:3262`) e `listPendingActions`/`listFailedActions` (`pending-actions.service.ts:22-31`) não filtram por tipo: qualquer valor gravado chega na resposta.
- [x] `npm run -s verify:openapi-drift`: exit 0 — "Nenhuma deriva estrutural" (81 prefixos, 498 paths, 79 routers).
- [x] `npm run -s verify:ownership`: exit 0 — "1 arquivo alterado · nenhum arquivo de dono exclusivo tocado sem handoff". `docs/openapi.yaml` não está na matriz de dono exclusivo. `npm run -s verify:ownership-coverage`: exit 0 (23 escopos).
- [x] Checagens locais: `npx tsc --noEmit` — 12 erros (`DataTable.tsx`/`ContactList.tsx`), o mesmo número na main e87fff13 (pré-existente, ambiente local; o PR não tem TS). `biome format`/`biome lint` ignoram `.yaml` (o biome do repo não processa o arquivo). `npx vitest run -c vitest.unit.config.ts` nos testes de contrato/OpenAPI (`tests/unit/contracts`, `tests/unit/shared/openapiRouteInventory.test.ts`, `tests/unit/shared/verifyOpenapiDriftSubRoutes.test.ts`, `tests/unit/shared/contracts/lead-openapi-contract.test.ts`, `src/bootstrap/__tests__/apiDocs.unit.test.ts`): 16 arquivos, 98/100; as 2 falhas são de `apiDocs.unit.test.ts` (404 ao servir a spec) e falham igual na main e87fff13 com o mesmo ambiente — não são do PR.

## CI do SHA (check-runs, lido às 07:22 UTC de 12/12)
- Verdes: secret scan, `validate-agent-rules`, Dependency Review, RLS, Detectar escopo visual.
- Em andamento/fila: **Schemathesis** (é o check que este PR deve destravar), SonarQube, Trivy, CodeQL, Semgrep, SBOM, Visual Regression Gate. O `application gate` ainda não aparece.
- Fora do escopo deste PR: o Schemathesis do #781 também bloqueou por ST301 em `DELETE /lgpd/titular/{id}` (recurso apagado ainda responde 200) e por um "Network Error" de execução. O #794 não mexe nisso; esses bloqueios continuam no #781 depois do merge.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1 (valores sem produtor)** `send_whatsapp`, `send_sms` e `start_cadence` entram no enum só porque o executor tem ramo para eles; nenhum caminho do servidor cria linha com esses tipos. Não quebra o Schemathesis, mas o contrato passa a anunciar tipos que a API nunca devolve hoje. Aceitável se a intenção é documentar "tipos que o executor sabe executar"; nesse caso, vale dizer isso numa `description` do campo.
- **O-2 (resumo desatualizado)** O summary de `POST /intelligence/pending/{id}/approve` (`openapi.yaml:4217`) ainda diz "e-mail, nota de recomendação ou follow-up"; o executor hoje cobre 11 tipos.

### DECISÃO HUMANA
- **D-1 (contrato de API, gap pré-existente)** O enum novo **não cobre tudo o que o servidor pode devolver**. Cinco tipos em maiúsculas são gravados como `AIPendingAction` pendente desde 20eed2c88 (23/10): `CADENCE_TOUCH` (ferramenta `cadence`, `commercialTools.ts:203`) e `SEND_TEAMS_MESSAGE`, `SEND_TELEGRAM_MESSAGE`, `SEND_SMS_MESSAGE`, `SEND_WHATSAPP_MESSAGE` (ferramenta `universal_messaging_hub`, `universalMessagingTool.ts:140/231/281`). As duas ferramentas estão nos agentes OPS e SDR (`ops.agent.ts:12-16`, `sdrQualification.agent.ts:25`) e no catálogo de capacidades (`capabilityToolRegistry.ts:9/24`). Uma linha dessas em `GET /intelligence/pending` viola o schema; se aprovada, o executor devolve `unsupported_action` (não há ramo para esses nomes) e ela passa a aparecer também em `/pending/failed` e no retry. O CI não pega porque esses caminhos só rodam via LLM, não pelo fuzz. Não é regressão do PR, mas o PR se apresenta como "documentar as ações" e deixa o contrato ainda incompleto. Há três saídas, e escolher é decidir contrato: (a) acrescentar os cinco nomes ao enum (documenta tipos que nunca executam); (b) trocar os produtores para os nomes que o executor entende (`start_cadence`, `send_whatsapp`, `send_sms`, ...), mudança de código, em outro PR; (c) tirar o enum e deixar `type: string` com `description`. Recomendo (b), que também conserta a aprovação que hoje sempre falha, com (a) como paliativo se o Marcelo quiser o contrato fiel já.

## Decisão
**APROVADO** (commit 3822aabbbae85a8cdfbe17b67fae34cd714a88e6), com as condições:
1. O Schemathesis deste SHA terminar sem ST108 nas operações `/intelligence/pending*`. Falha que só repita bloqueios alheios ao PR (como o ST301 de `/lgpd/titular` visto no #781) não invalida o parecer; qualquer ST108 em `/intelligence/pending*` invalida.
2. O Marcelo ciente de D-1: depois do merge, o contrato de `AIPendingAction.action` continua sem os cinco tipos em maiúsculas que OPS/SDR gravam em produção. Abrir demanda separada para (a), (b) ou (c).

- Integração/e2e com Postgres não rodados localmente (CI). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
