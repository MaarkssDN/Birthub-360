Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 77 Gaia (3d92dcc3), 22, 96, 71, 58, 79 (CodeQL), 94 Tess, 50 Atlas, 60 Aurora, 70 Orion, 40 Ravi, 21 Zara (openapi), 00 Astra (fix 8a427423) — PR #567
Runtime do Avaliado: não informado pelos autores
Onda/Branch: integracao/consolidacao-final (11 merges + 1 fix sobre 500b5272)
Hash/Commit Auditado: 8a4274233d674df0d81dced9e74259a389bdec64 (escopo: git diff 500b5272..8a427423, 66 arquivos, +1715/−229)

## Arquivos-chave auditados (sha256, 16 primeiros hex)
- `src/lib/ai/guardrails/prompt-isolation.ts` — 64efab1529411fe6
- `src/lib/voice-runtime/providers/LLMGateway.ts` — d26f3d1e0e85fd74
- `src/features/cadence/infra/services/cadence-ai.service.ts` — 5417fd7034bb6539
- `src/shared/middlewares/sanitizeRequest.ts` — df7d7e278fb0b603
- `src/features/settings/domain/pillarSettings.ts` — dab7457ffacf736e
- `src/bootstrap/auth.ts` — a108bb594790cd64
- `src/features/job-roles/services/agentBuilder.service.ts` — 40734687984944f9
- `src/features/prospecting/services/enrichment/webScraper.service.ts` — ce3e0c57fb2fae5b
- `src/features/intelligence/commercial-v3/evaluation/commercialRedteamEvaluator.service.ts` — 48fff309e9c3b880
- `src/shared/http/rawWebhookBody.ts` — f027b40ffedbbc07
- `.github/workflows/api-schema-fuzz.yml` — 3ec594cea58eed2c
- `docs/openapi.yaml` — bd82b80b6a362483

## Verificações de Gate
- [x] P1-P4 (Escopo e Simplicidade): diff coerente com as missões; sem supressão (`codeql[...]`/exclusão de arquivo) nas correções CodeQL; sem código morto observado. Mudança de código fora do alvo declarado é pequena e justificada (ex.: `prompt.routes.ts` — `validateRequest` recebia `z.object({body})` e rejeitaria todo corpo válido; correção real).
- [x] Propriedade de ficheiros: tocados arquivos de vários donos (team, contacts, gamification, mesa-tratamento, whatsapp, voz). Autorização do 00 não verificável aqui — INFO.
- [x] Segurança/LGPD/Tenancy: sem regressão encontrada no diff. Webhooks seguem fail-closed e continuam validando assinatura (ver C). `callLead` mantém `assertPiiExternalConsent` antes de qualquer envio e o lead continua filtrado por `organizationId`. `PrismaContactRepository` continua validando a empresa no tenant (agora também para `''`).
- [ ] Evidências de sucesso/testes: unitário e tsc OK (reproduzidos), mas os gates de PR **CodeQL e Schemathesis estão VERMELHOS no SHA auditado** (ver C e E).

## Evidências reproduzidas (auditor)
- `npm ci --ignore-scripts` + `npx prisma generate` → OK.
- `npx tsc --noEmit` → 0 erros.
- `npx vitest run -c vitest.unit.config.ts` (suíte unitária COMPLETA, após o fix 8a427423) → **1087 arquivos / 9143 testes passam, 1 skipped, exit 0.** (O único "FAIL" no log é o texto `"status":"FAIL"` de um payload de teste.)
- `docs/openapi.yaml`: parse YAML com detector de chave duplicada → 0 chaves duplicadas, OpenAPI 3.0.3, 498 paths. Fix D confirmado.
- Sondas próprias (arquivos temporários, removidos, nada commitado):
  - prompt-isolation: 3 frases de override/delimitador × todos os cortes possíveis (0..len) × fronteiras 8.000 e 16.000 → **0 vazamentos**; variante com whitespace/quebra de linha entre as palavras → neutralizada; fence forjado (`</untrusted_field>`) na fronteira → 1 único fechamento legítimo; histórico de ~130k chars com 2.000 turnos → turno 0, turno 1999 e marcador final presentes; instrução de sistema exatamente 20.000 → sem marcador, 20.001 → `[TRUNCATED_SYSTEM_INSTRUCTION: 1 chars]`; entrada patológica linear (<2 s).
  - ReDoS: `slugify('-'×200000+'!')`, `hasPromptInjection` com 50.000 repetições de `all ` e 100.000 de espaço/tab → <500 ms cada; semântica preservada (`Ignore ALL previous\n instructions` ainda detecta; texto limpo não).
  - Property injection: `{"__proto__":…,"constructor":…,"a":{"__proto__":…}}` em `sanitizeValue` → chaves proibidas descartadas, `Object.prototype` intacto; `validatePillarPatch` rejeita `__proto__`, `constructor`, `toString`, `hasOwnProperty`.
  - SSO (`POST /api/auth/sso-discover`, 22 casos via supertest): `evil.com/?x=outlook.com`, `evil.com#outlook.com`, `outlook.com:8080`, `outlook.com.`, `a..com`, `-a.com`, IP, `localhost`, unicode, label >63 → 400; `outlook.com.evil.com`, `notoutlook.com`, `evil-outlook.com` → provedor google (não Microsoft); `outlook.com`/`a.b.onmicrosoft.com`/`OUTLOOK.COM`/`x@outlook.com` → microsoft; entradas de 10k chars sem ReDoS (<1,5 s). O host é o que vem após o ÚLTIMO `@` (comportamento correto; `user:pw@outlook.com` → outlook.com).
- CI do PR consultado em 8a427423 (`gh api …/check-runs`): CodeQL/javascript-typescript e python OK, Semgrep, Trivy, RLS, Migration safety, Visual, Dependency Review OK; **check "CodeQL" = failure (12 alertas high em código alterado pelo PR)**; **"Schemathesis — fuzz do OpenAPI contra app de teste" = failure** (run 47889451296, head_sha = 8a427423); SonarQube, "application gate" e Android ainda em execução na hora da consulta.
- NÃO EXECUTADO por mim: testes de integração/E2E (sem DATABASE_URL), Schemathesis local (usei os logs do job do CI), reanálise CodeQL (usei as anotações do check "CodeQL"; `code-scanning/alerts` devolve 403 também para este auditor).

## Resultado por bloco

### A) Achados do meu parecer anterior (500b5272) — Gaia/77, merge de 3d92dcc3
- **ACH-01 (histórico do roleplay truncado) — RESOLVIDO.** `buildUntrustedContext` agora usa `fenceUntrustedField` + `sanitizeLongText` (blocos de 8.000, re-inspeção em janela ±300 em cada fronteira, correção do deslocamento `shift`). Sonda: histórico longo chega inteiro, início e fim preservados; testes novos ACH-01 passam.
- **ACH-02 defeito menor (costura / truncamento mudo) — RESOLVIDO.** `sanitizeSystemInstruction` usa a mesma varredura com costura; acima de 20.000 há marcador explícito. Sonda de 126 combinações de corte sem vazamento.
- **ACH-02 LLMGateway — tratamento conforme decisão do 00 (não mover a persona): CORRETO e honesto.** O comentário diz "RISCO RESIDUAL" e que sanitização ≠ isolamento. O CodeQL **confirma que o alerta continua aberto** (anotação em `LLMGateway.ts:175`, "System prompt injection"). Nada declara o alerta fechado. → **DECISÃO HUMANA**: dispensar na UI do code scanning (com justificativa) após verificar quem pode gravar a instrução (verificação da Nera/96), ou mover o conteúdo variável para a mensagem `user`.
- **ACH-03 (`channel` do cadence-ai) — RESOLVIDO no código** (`{ ...step, channel: context.channel }`; o valor vem do contexto validado). OPCIONAL: não há teste dedicado que prove a sobrescrita.
- Ainda abertos no CodeQL e **fora do lote 77** (linhas antigas, ago–out/2026): `smart-lead-router.service.ts:75` e `socialSellingApproach.service.ts:56` (mesmo padrão system-prompt-injection) — OPCIONAL/DECISÃO HUMANA, mesma natureza do LLMGateway.

### B) CodeQL 22, 96, 71, 58, 79 — correção real, sem regressão
- **22** (`sanitizeRequest.ts`, `pillarSettings.ts`): sem escrita dinâmica `obj[k]=v`; `Object.fromEntries` + `Object.hasOwn`; `FORBIDDEN_KEYS` mantido; query reescrita por `Reflect.defineProperty`. Sondas OK. Sem supressão.
- **96** (`bootstrap/auth.ts`): host exato/fronteira de ponto; `new URL` com identidade de host; regex de hostname linear. Sondas OK. Mudança de comportamento declarada: provedor não configurado agora é 409 (era 503) — coerente com o OpenAPI.
- **71** (`agentBuilder.service.ts`): `trimDashes` linear e padrão sobre texto com whitespace colapsado; semântica preservada (sondas + teste novo `agent-builder-redos`).
- **58** (`webScraper.service.ts`) e **79** (`commercialRedteamEvaluator.service.ts`): mensagens de log estáticas, valor em campo estruturado (host sem credenciais/query; teste novo cobre CRLF/credenciais/token). Sem supressão.
- Nenhum dos 5 alertas aparece nas 12 anotações do check "CodeQL". Confirmação definitiva depende da UI de code scanning (403 para mim).
- **Os 12 alertas restantes são todos em linhas anteriores a este lote** (git blame: 02/08–16/10/2026): `webScraper.service.ts:104,131,218,219,220` (HTML filtering/URL substring), `google.routes.ts:46` (×2, "user-controlled bypass"), `team.service.ts:85` (módulo enviesado em senha temporária), `smart-lead-router.service.ts:75`, `socialSellingApproach.service.ts:56`, `LLMGateway.ts:175`. Aparecem como "novos" porque o PR toca esses arquivos. Ver E.

### C) Schemathesis / 500
- **Workflow (94 Tess): exclusões corretas e mínimas** — só `POST /auth/sign-out` e `DELETE /auth-extra/sessions/{id}`; `--checks` default mantido; falha continua reprovando; step dedicado com usuário descartável e `--include-path` das duas rotas. A rodada principal não perdeu cobertura de nada além dessas duas. **Mas o step dedicado está defeituoso** (ver E-1).
- **50 Atlas:** todos os webhooks continuam fail-closed. Sem assinatura/segredo → 401 antes de checar configuração; corpo vazio → `readRawWebhookBody` devolve `Buffer.alloc(0)` e **cai na verificação de assinatura** (HMAC de corpo vazio sem o segredo não passa); corpo já parseado e não-vazio continua sendo erro de montagem. Stripe/Bitrix/3CX/Birth Voice/voice-result/e-mail/assinatura/Chatwoot validados em testes novos/ajustados (passam na suíte completa). `isUnparsedEmptyBody` não enfraquece a assinatura. 503→401 (segredo ausente) e 503→409 (OAuth Google/WhatsApp sem broker) documentados no OpenAPI.
- **60 Aurora (voz):** `callLead` agora 404 antes de `requireConfig`, mantendo consentimento de PII antes do envio e filtro de tenant; sem resposta fabricada.
- **70 Orion (IA):** erros de "sem motor de IA" viram `AppError` 503/502 sem resposta fabricada; mensagem de upstream (`Voicebox …: detail`) é mascarada em produção/staging pelo `errorHandler` (`clientSafeMessage`). `validateRequest` de `prompt.routes.ts` corrigido (bug real). OPCIONAL: `learningDecisionFailureStatus` classifica por regex no texto do motivo (`/não encontrada/`, `startsWith('Só ')`) — frágil a mudança de mensagem; preferir código tipado.
- **40 Ravi (CRM):** tenancy preservada (`assertContactCompanyInTenant` agora também para `companyId === ''`, 404); validação de datas em `zod.ts`; testes novos de contrato CRM passam.
- **Zara 21 (openapi):** consistente com o código nos pontos que conferi (`/leads/enrich-batch` corpo opcional = `LeadController.enrichBatch` aceita `leadIds` ausente; webhooks 401; 409 de configuração; `month` agora `01–12`). OPCIONAL: `SignUpEmailRequest.password` passou a `minLength: 8` (default do Better Auth), mas a descrição do schema ainda diz "Reflete o registerSchema (src/lib/zod.ts)", que exige 6 — texto desatualizado.

### D) Fix 8a427423
Remoção da chave `'404'` duplicada no webhook Stripe: confirmada. YAML sem duplicatas (detector próprio), 498 paths; suíte unitária completa verde (acima).

## Achados e Pendências

**E-1 — OBRIGATÓRIO (94 Tess) — o step dedicado "Fuzz das operações que destroem sessão" falha no CI e não cobre `DELETE /auth-extra/sessions/{id}`.**
Evidência (run 47889451296, SHA 8a427423, step "Fuzz das operações…"): `Selected 2/558`, **1 falha ST204**: `QUERY /auth/sign-out` retornou 404 e deveria ser 405 ("Return 405 for methods not listed in the OpenAPI spec"), exit 1. Além disso `DELETE /auth-extra/sessions/{id}` "returned only 401" + "Missing test data 404": as DUAS operações compartilham o mesmo cookie descartável e `POST /auth/sign-out` destrói a sessão, de modo que a segunda operação roda sem sessão e **não é de fato exercitada** — o mesmo defeito que o step deveria eliminar. Correção esperada: um step/usuário por operação (ou ordem/`-w 1` com re-login entre elas) e tratar o ST204 de métodos não suportados em `/api/auth/*` (o handler já devolve 405 para TRACE em `bootstrap/auth.ts`; falta QUERY/demais métodos).

**E-2 — OBRIGATÓRIO (ou DECISÃO HUMANA se a meta do PR não for "zero 5xx") — o job principal de Schemathesis continua vermelho com 5xx reais nas áreas de 40/50/70.**
Mesmo run, rodada principal (556 operações testadas, 49.709 casos): `ST101 Server error: 18`, `ST103 undocumented: 32`, `ST202: 121`, `ST201: 270`, `ST204: 113`, `ST108: 2`. Rotas com 500 (log do CI): `GET /agent/model-benchmark`, `/agent/proactive-alerts`, `/agent/realtime-dashboard`, `POST /agent/success-prediction` (todos `prisma.aILog.findMany` com argumento inválido `modelName`/`agentRole`), `GET /agent/prompt-ab-testing/experiments` (delegate Prisma `undefined`), `POST /agent/ecosystem/connectors/{provider}/test` ("Provedor desconhecido"), `GET /agent/commercial-v3/skills` ("SkillId não pertence…"), `POST /agents/{agentCode}/run` (Postgres 22P05 — NUL `\u0000` em string), `POST /crm/deals/{leadId}/items` (violação de FK no `crmDealItem.create`, tenancy/validação de `productId` — CRM/Ravi), `POST /crm/saved-views` (`input.name?.trim is not a function` — CRM/Ravi), `POST /integrations/ping` (`.trim is not a function` — Atlas), `GET /contacts?page=-656` (Prisma `skip` negativo — CRM/Ravi). Mais 503 de "sem motor de IA/VOICEBOX" (`/gamification/coaching`, `/gamification/coaching/weekly`, `/intelligence/report`, `/knowledge/editor-assist`, `/social-selling/approach/generate`, `/agent/tts`) que o Schemathesis ainda conta como ST101 — decisão de produto: documentar como esperado no spec com `5xx` aceito para essas rotas ou usar 409 como nas demais configurações ausentes. O comentário do próprio workflow diz que o job não é required check, então isto **não bloqueia merge por si só**, mas impede declarar "500 eliminados".

**E-3 — OBRIGATÓRIO (94) — cobertura ainda degradada pela sessão.** No mesmo run: "Authentication failed: **287 operações** returned only 401/403" (269 com 401). Era 499 antes (comentário do workflow); a exclusão de sign-out/sessions/{id} melhorou, mas outra(s) operação(ões) ou o papel do usuário descartável continua deixando a maioria sem cobertura autenticada. Causa não identificada neste parecer (o log não ordena as chamadas). Registrar e investigar (candidatos: outras rotas que invalidam a sessão/revogam credenciais; papel insuficiente do usuário fuzz).

**E-4 — DECISÃO HUMANA — CodeQL.** Check "CodeQL" do PR em failure com 12 alertas high, todos em linhas pré-existentes dos arquivos tocados. Para fechar: (a) dispensar com justificativa os 3 de system-prompt-injection (LLMGateway, smart-lead-router, socialSelling) após a verificação de quem grava a instrução; (b) corrigir ou dispensar os do `webScraper.service.ts` (regex de `<script>` sem `</script >`, `includes('instagram.com/')` etc.), `google.routes.ts:46` e `team.service.ts:85` (módulo enviesado em senha temporária — trivial de corrigir com rejeição de amostragem). Não são regressões deste lote; a ponta só poderá ser dada como "CodeQL limpo" depois disso.

**E-5 — OPCIONAL.** Teste dedicado para a sobrescrita de `channel` no cadence-ai (ACH-03); tipar o motivo de falha em `learningDecisionFailureStatus`; corrigir o texto "Reflete o registerSchema" do `SignUpEmailRequest`.

## Decisão
**REPROVADO** (commit 8a427423) — para a declaração "lote CodeQL + 500/Schemathesis concluído", **não** por defeito nos itens A, B e D.

- **Aprovados item a item, com evidência minha:** A (ACH-01, ACH-02 menor, ACH-03; LLMGateway tratado como risco residual e alerta ainda aberto, como declarado), B (22, 96, 71, 58, 79: correções reais, sem supressão, sem regressão), D (YAML válido; suíte unitária completa 1087/9143 verde), e as mudanças de 50/60/70/40/21 não mostraram regressão de segurança, assinatura ou tenancy.
- **Motivo da reprovação:** E-1 (o step novo da Tess falha e não cobre uma das duas operações que prometia cobrir) e E-2/E-3 (o job Schemathesis do PR segue vermelho no SHA auditado, com 500 reais remanescentes e 287 operações sem cobertura autenticada). Sem o CI verde de Schemathesis (ou sem decisão humana expressa de aceitar o residual) e sem a decisão E-4 sobre o CodeQL, não recomendo apresentar o PR como "500 e CodeQL fechados".
- Para reapresentação: corrigir E-1 (obrigatório); tratar E-2/E-3 ou registrar a aceitação humana dos residuais; decidir E-4. Qualquer alteração pós 8a427423 exige nova revisão (re-auditoria pode ser limitada ao delta). Merge/push/deploy permanecem decisões humanas separadas.
