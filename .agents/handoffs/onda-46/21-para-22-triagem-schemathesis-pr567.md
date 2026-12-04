De: 21 (Zara)
Para: 22 (Hugo) — webhooks/rotas; 50 (Atlas) — integrações; 70 (Orion) — Slack/ecosystem; 94 (Tess) — workflow; cópia 00 (Astra)
Onda: 46
Status: aberto
Prioridade: alto
Bloqueador-ref: nenhum (gate Schemathesis é não-bloqueante por desenho; ver cabeçalho de api-schema-fuzz.yml)
Sprint destino: a definir pelo 00

## Problema
Job "Schemathesis — fuzz do OpenAPI contra app de teste" do PR #567 (head 3970593f59, run 47242147248): 1343 passed / 979 failed.
A premissa "a maioria é ST101 500" NÃO se confirma: ST101 = 11 operações; ST103 (status não documentado) = 511 ocorrências, 483 delas com 401 "Autenticação necessária.".

## Comparação com a main (evidência)
- Main (run agendado 47042973949, sha 057b25f44a): o passo "Subir app de teste" FALHOU — `SyntaxError: ... '@opentelemetry/api' does not provide an export named 'logs'`. O Schemathesis nunca rodou na main (passos 13–16 skipped; "Relatório JSON ausente"). Mesmo erro nos runs agendados desde 2026-11-27. Logo NÃO existe baseline de endpoints na main; a main "falha" por servidor que não sobe.
- PR run 47239054777 (head 480ff8eb43): mesmo crash do otel; nenhum fuzz rodou (os números 1343/979 NÃO são deste run).
- PR run 47242147248 (head 3970593f59): o commit 3970593f59 (`@opentelemetry/api ^1.10.0`) fez o servidor subir; é a primeira vez que o fuzz executa de fato (558/558 operações testadas).
- Conclusão: nenhuma das 979 é "regressão da consolidação" comprovável; o fix de dependência é da consolidação e apenas tornou o gate visível. Para as causas de runtime abaixo, o código é idêntico na main (grep em main e consolidacao-final).

## Agrupamento por causa raiz (run 47242147248)
Failures por check: ST103=511, ST204=12, ST101=12, ST201=6, ST202=5, ST108=3, ST401=2.

A. Autenticação do fuzz (483 dos 511 ST103 + warning "536 operations returned only 401/403"): requests chegam com Cookie mas a API responde 401 `{"error":"Autenticação necessária."}`, embora o passo de provisionamento tenha validado get-session com o mesmo cookie. Causa NÃO provada (hipóteses: o cookie não é aplicado/é sobrescrito nas chamadas do `st run`; ou authenticateToken rejeita por outro fator). Dono: 94 (workflow) + 96 (Nera, auth). Enquanto isso, o fuzz autenticado é praticamente inócuo. Próximo passo: `st replay PO6hu6` / curl local com a mesma sessão.
B. 5xx por "não configurado" (ST101 com 503, 7 ops: /auth/sso-discover, /integrations/3cx|chatwoot/webhook, /integrations/birth-voice/webhook (2º caso), /webhooks/email|signature/webhook, /webhooks/voice-result): comportamento intencional (fail-closed). Já documentados com 503 em docs/openapi.yaml (verificado). O Schemathesis trata qualquer 5xx como ST101; resolver é configuração do check (ex.: aceitar 503) — workflow, 94.
C. 500 reais (4 casos):
  C1. POST /agent/ecosystem/connectors/{provider}/test → `prisma.slackConnection.findFirst({ where:{ organizationId, enabled:true } })`: `enabled` (e `channelName`, usado no select/create/update) NÃO existem em `model SlackConnection` (prisma/schema.prisma:3037). Arquivos: src/features/intelligence/services/universalConnectors.service.ts linhas 60-61, 166-175. Bug de runtime/schema drift PRÉ-EXISTENTE (idêntico na main). Também quebra o salvar do conector Slack. Dono: 70 (Orion/Squad 70) e, se a decisão for adicionar colunas, 11 (Pietro)+12 (Vera); alternativa sem schema: ajustar o service ao schema real.
  C2/C3. POST /integrations/birth-voice/webhook e /integrations/stripe/webhook/{connectionId} → 500 "Configuração de rota inválida." quando `req.body` não é Buffer (requisição sem corpo ou content-type não bruto). Arquivos: src/features/integrations/birth-voice/birthVoice.webhook.ts (~323), src/features/integrations/stripe/stripe.webhook.ts:41; padrão idêntico em chatwoot, email e signature. Entrada inválida de cliente deveria ser 400 (ou 401 por assinatura ausente), não 500. PRÉ-EXISTENTE. Dono: 22 (Hugo)/Squad 50. Se mudar para 400, atualizar docs/openapi.yaml (21 documenta junto).
  C4. TRACE /auth/sso-discover e /auth/sso-providers → 500 `{"error":"Erro interno no servidor"}` (ST101+ST204): método não suportado cai no error handler em vez de 405/404. src/bootstrap/auth.ts:19,33. Baixa prioridade. Dono: 22.
D. Contrato do better-auth (ST108×3, ST201×6, ST202×5, ST401×2): GET /auth/get-session, POST /auth/sign-up/email, /auth/sign-out, /auth/sso-discover, /public/demo-leads, /public/lead-capture, /integrations/bitrix/webhook/{connectionId}, /api-keys, /agent/swarm/learn, /auth-extra/*. Rotas de lib/públicas: parte (get-session, sign-out) é pública por design (ST401). Triagem de schema por operação fica para uma rodada própria de 21; sem corrigir em massa agora (freeze, sem evidência por endpoint).
E. ST204 (12) TRACE em rotas de mutação: método TRACE não suportado devolve resposta inadequada; mesma causa de C4 (tratamento global de método).

## Alteração necessária
- 94: diagnosticar A (replay) e configurar checks (B, ST204); não alterado por 21 (workflow é da Tess).
- 70/11/12: C1.
- 22/50: C2-C4 (400 em vez de 500) e avisar 21 para atualizar o contrato.

## Teste esperado
Após A resolvido, novo run do job com contagem de ST103/401 próxima de zero e C1–C3 sem 500.

## Contexto adicional
Logs analisados via `gh run view --log` (runs 47242147248, 47239054777, 47042973949). Nenhum arquivo de src/workflows foi editado por 21. docs/openapi.yaml: nenhum ajuste necessário (503 já documentados).

---

## Adendo 2026-12-04 — run 47258552508 (head 404667b3c4) — pedido do 00 (a/b/c/d)
Mesmos números do resumo colado pelo humano: 551 falhas únicas / 57163 casos; ST103=511, ST204=12, ST101=12, ST201=6, ST202=5, ST108=3, ST401=2; warnings: 536 ops só 401/403, 4 ops 429, 6 ops 404 (sem dados de teste). O artefato não subiu (`Artifact storage quota has been hit`), então a análise usa o log do job (`gh run view 47258552508 --log`).

### (a)(b) Contrato — CORRIGIDO por 21 (commit na branch local `agente/21-openapi-fuzz-404`, ver relatório)
| Check | Operação | Causa real | Correção em `docs/openapi.yaml` |
|---|---|---|---|
| ST108 | GET /auth/get-session | Better Auth responde `200 null` sem sessão; schema exigia objeto | `AuthSessionOrNull` (`nullable`) + `security: []` |
| ST108 ×2 / ST202 | POST /auth/sign-up/email | 400 vem do Better Auth (`{message, code}`, sem `success`; `code` livre, ex. `PASSWORD_TOO_SHORT`); senha mínima real é 8 (default Better Auth; `src/lib/auth.ts` não define `minPasswordLength`) e o spec dizia 6 | `BetterAuthBadRequest`/`BetterAuthError`; `password` 8..128; mesmo 400 em sign-in |
| ST202 | POST /auth/sso-discover | handler devolve 400 sem `domain`/`email`; schema aceitava `{}` | `anyOf` required + `minLength`/`pattern` espelhando o handler |
| ST202 | POST /public/demo-leads, /public/lead-capture | `z.literal(true)` no consentimento (LGPD); schema aceitava `false` | `consent: enum [true]` |
| ST202 | POST /integrations/bitrix/webhook/{connectionId} | 400 sem `auth.application_token`; timestamp anti-replay 401; conexão inexistente 404 (spec dizia 401) | `auth.application_token` obrigatório, header `x-bitrix-timestamp`, 400/401/404 documentados |
| ST201 | POST /agent/swarm/learn | spec exigia body `{userId, organizationId}`; handler ignora o body (tenant/usuário vêm da sessão, por segurança) | `requestBody` removido + `pendingApproval` na resposta |
| ST401 / ST201 | GET /auth/get-session, POST /auth/sign-out | públicos por desenho (200 sem sessão) mas herdavam `sessionCookie` | `security: []` |
| ST103 | 17 POSTs com validação Zod (access-requests approve/deny/revoke, agent-builder proposals approve/reject, agent-bus complete/fail, agent/tts, 8× commercial-cell/*/run, rebalance/approvals) e GET/POST /calendar/book/{slug} 404 | status real não documentado | `400 BadRequest` / `404` |

NÃO corrigível no contrato (ST201 restante, 3 casos): POST /api-keys, /auth-extra/sessions/revoke-others, /auth-extra/welcome-email — "Missing `better-auth.session_token` at cookie" aceito com 200 porque o workflow injeta o cookie via `-H "Cookie: …"` em TODA requisição, anulando a mutação negativa do cookie. É limitação do harness (Tess), não defeito da API.

### (c) Para o Hugo (22) — rota/runtime, NÃO é contrato
12 respostas ST101 (5×500 + 7×503):
- 500 `POST /agent/ecosystem/connectors/{provider}/test` — `prisma.slackConnection.findFirst()` com campos `enabled/channelName` inexistentes no model (dono: 70/11; ver seção C1 acima).
- 500 `POST /integrations/birth-voice/webhook` e `POST /integrations/stripe/webhook/{connectionId}` — "Configuração de rota inválida." quando `req.body` não é Buffer (o spec do Stripe já documenta 500 como "montada incorretamente"; entrada do cliente não deveria produzir 500 → 400). Padrão repetido em chatwoot/email/signature.
- 500 `TRACE /auth/sso-discover` e `TRACE /auth/sso-providers` — método TRACE cai no error handler (`{"error":"Erro interno no servidor"}`, sem `success`) em vez de 405.
- 503 ×7 (`/auth/sso-discover`, 3cx, birth-voice, chatwoot, email, signature, voice-result): fail-closed intencional "não configurado"; já documentado. ST101 conta qualquer 5xx → ajuste de check no workflow (Tess), não no app.
ST204 (12): métodos não declarados respondem 404 (`{"success":false,"error":"Not found"}`) em 9 rotas e 401 em chatwoot/webhook; Schemathesis espera 405. Pedido ao Hugo: responder 405 (+ `Allow`) para método não suportado em rota existente, e tratar TRACE/OPTIONS antes do error handler. Se virar 405, o contrato não muda (método não declarado).
Quando o Hugo mudar webhooks para 400, 21 atualiza o spec (já documentado o 400 do Stripe; faltam birth-voice/chatwoot/email/signature).

### (d) 401/403 em massa — workflow (Tess/94), não o app (evidência + grau de certeza)
1. A autenticação do workflow FUNCIONA: provisiona usuário (sign-up+sign-in) e valida o cookie com `get-session` contendo o e-mail antes do fuzz (api-schema-fuzz.yml, passo "Provisionar sessão de teste"). Nas rotas testadas enquanto a sessão estava viva, o cookie injetado foi aceito: `/api-keys` 201, `/auth-extra/sessions/revoke-others` 200 `{revoked:1}`, `/agent/swarm/learn` 200.
2. O fuzz inclui `POST /auth/sign-out` com o cookie real injetado por `-H` e a API respondeu `200 {"success":true}` (caso YjT9Ua). Sign-out do Better Auth REVOGA a sessão → todo o resto da execução recebe 401 "Autenticação necessária." (483 ST103 = 401; 536 de 558 ops "só 401/403"; as ~22 restantes são as públicas e as testadas antes do sign-out). O mesmo vale para ops 2xx→401 dentro da mesma operação (swarm/learn: caso 1 = 200, caso 2 = 401).
3. Nível de certeza: ALTO (circunstancial, consistente com todos os dados), NÃO reproduzido localmente (precisa de app+Postgres+Redis). Verificação barata para a Tess: rodar com `--exclude-path /auth/sign-out` (flag existe no Schemathesis 4.34.4: `--exclude-TYPE VALUE`) e comparar o aviso "Authentication failed: N operations"; se persistir, abrir `st replay` de um caso 401 para ver o Cookie realmente enviado.
4. Outro problema do workflow, separado: o job "Schemathesis API Fuzzing Gate" (`schemathesis-fuzzing.yml`, run 47258552631) falha em `Error: No such option '--junit-xml'` (4.34.4 usa `--report junit --report-junit-path …`); o passo de upload não acha o XML. Fora do escopo (workflow = Tess).
