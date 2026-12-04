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
