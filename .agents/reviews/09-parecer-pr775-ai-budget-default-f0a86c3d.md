Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 70 — teto de custo de IA padrão por organização e global (DEM-20261211-002) — PR #775 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/70-ai-budget-default → main
Hash/Commit Auditado: f0a86c3ded3571c2cb87dbfe37d1dfbf6c99a1a5 (1 commit; merge-base 0eb02568b; 5 arquivos, +148/−18). A `main` atual é 00d0a6cf8.
Parecer: REPROVADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `.env.example` — 856be13b8dd9fde6
- `src/config/env.ts` — 37b79d55a3e47fd4
- `src/lib/ai/__tests__/budget.test.ts` — a1cf36ffdfb64e45
- `src/lib/ai/budget.ts` — f304b147e7dd52e9
- `tests/integration/ai-org-budget.test.ts` — 7e9bc3b8ede95018

## Verificações de Gate
- [x] Escopo: só `budget.ts`, `env.ts`, `.env.example` e testes do mesmo contrato; sem schema novo.
- [x] Propriedade: `verify:ownership` OK (5 arquivos, 0 handoffs); `npm run test:architecture` OK.
- [x] Mérito: o gateway deixa de operar "sem limite" — org com `monthlyAiBudgetUsd` nulo ou com leitura falhando aplica `AI_DEFAULT_ORG_MONTHLY_BUDGET_USD` (padrão 100); sem `AI_MONTHLY_BUDGET_USD` aplica `AI_DEFAULT_MONTHLY_BUDGET_USD` (padrão 1000); teto explícito prevalece; estouro global vira `AppError` 429 (antes `Error` → 500). Os 3 pontos de chamada (`chat-model.ts`, `streaming-fallback.ts`, `AgentExecutor`) e `turboSearch`/`transcribeConversation.worker` herdam sem alteração; `instanceof` dos chamadores continua válido.
- [ ] **Testes: a suíte unitária quebra (O-1).**
- [ ] **Documentação no código contradiz o novo comportamento (O-2).**

## Evidências reproduzidas (auditor, worktree em detached HEAD no SHA)
- `npx tsc --noEmit`: exit 0. `npm run format:check` (biome, 2745 arquivos): 0 erros. `biome lint` nos arquivos tocados: sem erro.
- `vitest.unit.config.ts src/lib/ai src/config src/features/intelligence/agents src/features/copiloto-ia`: 45 arquivos, 381 testes passam (é o que o PR relata).
- **`vitest.unit.config.ts tests/unit/lib/ai tests/unit/ai`: 1 FALHA** — `tests/unit/lib/ai/budget.test.ts > "sem AI_MONTHLY_BUDGET_USD configurado, nunca bloqueia — nem tenta calcular o custo"` rejeita com `AiBudgetExceededError (US$ 999999.00 de US$ 1000.00)`. Na `main` (00d0a6cf8) o mesmo arquivo passa 10/10. O `vitest.unit.config.ts` inclui `tests/unit/**`, e o passo `npm run test:unit -- --coverage` do `application gate` (ci.yml:250) roda esse arquivo: **o PR quebra o gate**. O autor só rodou `src/lib/ai src/config` e não viu o segundo arquivo de teste do mesmo módulo.
- **NÃO EXECUTADO por mim:** `tests/integration/ai-org-budget.test.ts` e `tests/integration/ai-budget.test.ts` (sem Postgres). Leitura: o teste novo do ai-org-budget é coerente (99 passa, +1 bloqueia; limpeza por prefixo em before/afterEach). Em `ai-budget.test.ts`, o caso "sem AI_MONTHLY_BUDGET_USD configurado, nunca bloqueia" só continua verde porque o custo do banco de teste fica abaixo de US$ 1000; o nome e a intenção ficaram falsos.
- **CI do SHA:** `application gate` na fila (queued); Sonar, Visual Regression e Schemathesis em andamento; 13 checks de segurança/escopo verdes. Não atesto CI; pela reprodução acima, o gate vai cair no passo de unit.

## Achados e Pendências
### OBRIGATÓRIO
- **O-1** Atualizar `tests/unit/lib/ai/budget.test.ts` para o novo contrato (sem `AI_MONTHLY_BUDGET_USD` aplica o padrão global e consulta o custo) e ajustar o caso equivalente de `tests/integration/ai-budget.test.ts` ("nunca bloqueia" → "aplica o padrão"), com prova de bloqueio no padrão. Rodar `npm run test:unit` inteiro (ou ao menos `tests/unit/lib/ai tests/unit/ai src/lib/ai`) antes do push.
- **O-2** Comentários que agora afirmam o contrário do código, em arquivos tocados pelo PR: `src/config/env.ts` (bloco de `AI_MONTHLY_BUDGET_USD`: "sem configurar … nem o circuit breaker de orçamento bloqueia nada — mesmo comportamento 'sem teto'"); `src/lib/ai/budget.ts` (cabeçalho da seção por organização: "Qualquer erro de leitura … é tratado como 'sem teto configurado' — fail-OPEN … nunca um teto implícito"; JSDoc de `assertOrgAiBudgetNotExceeded`: "nullable significa SEM LIMITE"). Num módulo de custo/segurança isso induz o próximo mantenedor a reverter o comportamento.

### OPCIONAL
- **O-3** A métrica `ai_usage_budget_usd_total` (metrics.ts:97) só é publicada com `AI_MONTHLY_BUDGET_USD` explícita; com o padrão em vigor o circuit breaker bloqueia, mas o alerta `AIBudgetOverrun` fica sem série. Avaliar publicar o teto efetivo.
- **O-4** A mensagem do 429 global passa a chegar ao cliente (antes era 500 genérico) e cita nomes de variáveis de ambiente; preferir texto sem detalhe de configuração.
- **O-5** As constantes `FALLBACK_*` só valem quando o env é simulado (o zod já tem `default`); manter, mas o comentário pode dizer isso de forma explícita.

### DECISÃO HUMANA
- **D-1 (Marcelo)** Os valores padrão (US$ 100 por organização sem teto e US$ 1000 global quando `AI_MONTHLY_BUDGET_USD` não está definida) mudam o comportamento em produção: se o ambiente hoje não define `AI_MONTHLY_BUDGET_USD`, ao atingir US$ 1000 no mês **toda a IA da plataforma passa a responder 429**, e toda organização sem teto explícito para em US$ 100. Não tenho acesso ao env de produção para saber o estado atual (NÃO VERIFICÁVEL). Confirmar os valores e, antes do deploy, o env de produção.

## Decisão
**REPROVADO** (commit f0a86c3ded3571c2cb87dbfe37d1dfbf6c99a1a5): o mérito está correto, mas o PR quebra `tests/unit/lib/ai/budget.test.ts` (passa na `main`, falha no SHA; o passo de unit do `application gate` vai cair) e deixa comentários que descrevem o comportamento antigo (O-1, O-2). Corrigir e pedir reauditoria no novo SHA.

- Não atesta testes de integração (NÃO EXECUTADO, sem Postgres) nem CI (gate na fila). Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
