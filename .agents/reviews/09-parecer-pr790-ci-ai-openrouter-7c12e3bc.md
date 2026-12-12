Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 00 — fallback do passo "Verify AI" do application gate: Groq (429) → OpenRouter → Cloudflare Workers AI — PR #790 (draft)
Runtime do Avaliado: não informado (commits com autor "Claude")
Onda/Branch: agente/00-ci-ai-openrouter → main
Hash/Commit Auditado: 7c12e3bc4279ce81d96a3a13ccd497257e549c36 (merge-base 4983af359 = main atual; 3 commits, 14 arquivos, +680/−12). Head conferido por `git fetch origin pull/790/head` no início e no fim da auditoria: o mesmo.
Parecer: APROVADO (condições: gate do CI e decisões do Marcelo abaixo)

## Arquivos auditados (sha256, 16 primeiros hex)
- `.env.example` — 9b50af909da81c38
- `.github/workflows/ci.yml` — bbc395b3c632c037
- `src/lib/ai/gateway/chat-model.ts` — 85cf279ccd5ebcfb
- `src/lib/ai/gateway/model-routing.ts` — 5db5916543d23298
- `src/lib/ai/gateway/providers/cloudflare.provider.ts` (novo) — b6891dd8734b4f07
- `src/lib/ai/gateway/providers/openrouter.provider.ts` — 546a6ef425ebe06b
- `src/lib/ai/gateway/streaming-fallback.ts` — 7577d261eb93b704
- `src/lib/ai/gateway/types.ts` — 21bd80740750fa62
- `src/lib/ai/gateway/__tests__/cloudflare-fallback.test.ts` (novo) — ad5b968f4739773f
- `src/lib/ai/gateway/__tests__/openrouter-fallback.test.ts` (novo) — 137b5b97855f4c8b
- `src/lib/ai/gateway/__tests__/streaming-fallback.test.ts` — fd5b09f5579437e5
- `src/lib/ai/__tests__/gateway.test.ts` — d6543c6145c64e81
- `src/lib/ai/__tests__/gatewayToolCalling.test.ts` — 7c4705868bc94aab
- `tests/unit/lib/ai/gateway/chat-model-unavailable.test.ts` — cebe3c7e049f79a8

## Verificações de Gate
- [x] Escopo: workflow (env do job `application gate`, condição do Golden Dataset e comentário do Verify AI), roteamento de modelo, um adapter novo, inclusão na cadeia síncrona e na de streaming, tipo `ProviderName` e testes. Nenhuma rota, schema, migração ou contrato de API tocado.
- [x] Ordem dos provedores: `PROVIDER_CHAIN` (`chat-model.ts:48`, `streaming-fallback.ts:49`) fica vLLM → Groq → OpenAI → OpenRouter → **Cloudflare** → LiteLLM. Os existentes mantêm a ordem; a Cloudflare entra entre OpenRouter e LiteLLM. A cadeia curta de pedidos `openrouter/*` (`chat-model.ts:117`) não muda. No routing dinâmico (`dynamic-routing.ts`), o custo é por modelo (igual para todos os provedores) e a latência sem amostra é neutra; com o sort estável, empate respeita a ordem da cadeia, então a Cloudflare só é escolhida antes se os anteriores estiverem com circuito aberto ou latência pior que a neutra — o mesmo critério que já valia para o OpenRouter.
- [x] Ativação: `cloudflareProvider.isConfigured()` exige `CLOUDFLARE_API_TOKEN` **e** `CLOUDFLARE_ACCOUNT_ID` (`cloudflare.provider.ts:23-34`). Sem as duas variáveis, nada muda em produção.
- [x] Chaves fora de log/erro: o token só vai no header `Authorization` (via `requestChatCompletion` e no `fetch` do streaming). Os erros HTTP são montados por `readProviderError` → `sanitizeProviderMessage` (sem URL, sem header) e o erro agregado (`chat-model.ts:86-91`) passa a mensagem da Cloudflare pelo mesmo `sanitizeProviderMessage`. `agentContext` não é enviado (`includeMetadata=false`). `verify-ai-studio.ts` imprime só `error.message` do erro agregado. No workflow, as chaves entram por `secrets.*` (mascaradas pelo Actions); o modelo por `vars.*`. Não achei chave, token ou id de conta em literal no diff.
- [x] Ids de modelo padrão: OpenRouter `openai/gpt-oss-120b` / `openai/gpt-oss-20b` (mesmos modelos que o Groq serve para os aliases lógicos, já com preço em `pricing.ts`); Cloudflare `@cf/meta/llama-3.3-70b-instruct-fp8-fast` / `@cf/meta/llama-3.1-8b-instruct`, no endpoint compatível com OpenAI `/accounts/<id>/ai/v1/chat/completions`. Fazem sentido. Os aliases de código (`qwen-coder`, `deepseek-coder`) mantêm o mapeamento anterior do OpenRouter. O motivo dado para não usar os gpt-oss da Workers AI (só na Responses API) não foi conferido por mim; não afeta a correção.
- [x] Testes sem rede: os dois arquivos novos mockam `fetch` e usam timers falsos para as esperas de 429. Cobrem: mapeamento e override de `resolveOpenRouterModelName`/`resolveCloudflareModelName`; `isConfigured`; URL, Bearer, id `@cf` e `max_tokens` da chamada; cadeia Groq 429 → OpenRouter (id mapeado); cadeia Groq 429 → OpenRouter 402 → Cloudflare; erro agregado com todos falhando. Os testes antigos ganharam `CLOUDFLARE_*` na lista de env limpa.
- [x] Nada de teste pulado (`.skip`/`.only`/`.todo` ausentes no diff) e nenhum arquivo de configuração de cobertura ou limite tocado.
- [x] Checagens locais: `npx tsc --noEmit` — 12 erros, todos em `DataTable.tsx`/`ContactList.tsx` (node_modules local desatualizado, pré-existente; nenhum em arquivo do PR). `biome format` nos 11 arquivos TS do diff: exit 0, sem mudanças. `biome lint`: exit 0, 3 avisos `noNonNullAssertion` em `streaming-fallback.ts:100/105/119` (as linhas `process.env.X_API_KEY!` de Groq/OpenAI/OpenRouter, pré-existentes). `npx vitest run -c vitest.unit.config.ts src/lib/ai tests/unit/lib/ai`: 29 arquivos, 221/221.

## CI do SHA (check-runs, lido às 05:08 UTC de 12/12)
- Verdes: dependency review (2), secret scan, trivy scan, Trivy (2), CodeQL (3), Semgrep, RLS, SBOM, Frontend bundle budget, `validate-agent-rules`, Detectar escopo visual.
- Em andamento: `application gate` (job 150503709481, 1ª tentativa, iniciado 05:05Z; Lint, Prettier, Type Check, governança, arquitetura, OpenAPI e RLS já verdes; estava em "Run Unit Tests"; o passo **Verify AI ainda não rodou**), SonarQube e Visual Regression.
- Os segredos `OPENROUTER_API_KEY`/`CLOUDFLARE_*` não puderam ser conferidos daqui (a API de secrets é bloqueada pelo proxy). Se não existirem no repositório, o passo cai só no Groq como antes.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1 (gasto no CI)** O `Golden Dataset live regression gate` (`ci.yml:307`, `continue-on-error`, com juiz LLM) agora também roda só com OpenRouter ou Cloudflare, e o `Verify AI` passa a cair neles quando o Groq dá 429. Com a cota diária do Groq estourada, essas chamadas (vários casos + juiz) vão para provedores que **cobram**: OpenRouter por token e Workers AI acima da franquia diária gratuita. Como as chaves estão no `env` do job inteiro (`ci.yml:178-185`), qualquer outro passo do job que chame o gateway de verdade também pode cair neles. Sugestão: limite de gasto/crédito nas contas, e restringir as chaves aos passos que precisam (mesmo padrão já usado para `GROQ_API_KEY`/`OPENAI_API_KEY`, então não é regressão deste PR).
- **O-2 (escopo do token)** O nome `CLOUDFLARE_API_TOKEN` é o genérico usado por wrangler/DNS/Pages. Se um dia ele for definido em produção para outro fim, junto com `CLOUDFLARE_ACCOUNT_ID`, a Workers AI entra sozinha na cadeia de IA. E o token fica no `env` de todos os passos do job, inclusive `npm ci`. Sugestão: token só com permissão Workers AI e, se possível, um nome próprio (ex.: `CLOUDFLARE_AI_API_TOKEN`) ou flag explícita de ativação.
- **O-3 (custo subestimado)** `pricing.ts` não tem os ids `@cf/...`; `estimateCostUsd` cai no preço de `local-llama3-fast` (com aviso e métrica). O orçamento mensal (`AI_MONTHLY_BUDGET_USD`) subconta o que passar pela Cloudflare.
- **O-4 (cobertura de streaming)** O caminho de streaming da Cloudflare (`streaming-fallback.ts:122-127`, URL, token, modelo e `max_tokens`) e o novo mapeamento do OpenRouter no streaming (`:117-120`) não têm teste; o teste de streaming só mocka a Cloudflare como não configurada.
- **O-5 (teste de vazamento fraco)** O teste "sem vazar o token" (`cloudflare-fallback.test.ts:232`) passa trivialmente: o mock nunca ecoa o token. A garantia real é estrutural (token só no header), conferida acima.

### DECISÃO HUMANA
- **D-1 (produção, comportamento)** Fora do CI, o OpenRouter muda em produção: antes recebia o nome interno cru (`local-llama3` etc.), que ele recusaria; agora recebe `openai/gpt-oss-120b`. Ou seja, em produção com `OPENROUTER_API_KEY` definida, o fallback para OpenRouter passa a **funcionar e cobrar** quando Groq/OpenAI falharem. É o objetivo do PR, mas é mudança de gasto em produção.
- **D-2 (LGPD/subprocessador)** Ativar a Workers AI em produção (definir `CLOUDFLARE_*` no ambiente) adiciona um novo operador externo que recebe prompts; o consentimento (`AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS`, `aiPiiConsent.service.ts`) é genérico e cobre "IA externa", mas a documentação cita só Groq/OpenAI/LiteLLM. Decidir se/quando ativar e atualizar o registro de operadores.

## Decisão
**APROVADO** (commit 7c12e3bc4279ce81d96a3a13ccd497257e549c36), com as condições:
1. O `application gate` deste SHA terminar verde, ou falhar apenas por cota/crédito externo de IA no Verify AI (Groq 429 **e** OpenRouter/Cloudflare sem crédito ou sem segredo). Qualquer outra falha (unit, cobertura, integração, e2e, build) invalida este parecer.
2. O Marcelo ciente de O-1 e de D-1/D-2 antes do merge: o CI passa a poder gastar crédito de OpenRouter/Cloudflare, e o fallback do OpenRouter passa a cobrar também em produção.

- Integração/e2e com Postgres não rodados localmente (CI). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
