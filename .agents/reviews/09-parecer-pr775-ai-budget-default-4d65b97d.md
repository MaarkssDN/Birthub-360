Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores) — reauditoria
Agente Avaliado (ID): 70 — teto de custo de IA padrão por organização e global (DEM-20261211-002) — PR #775 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/70-ai-budget-default → main
Hash/Commit Auditado: 4d65b97d47031b67d198ec1636239cd658dfacbf (2 commits: f0a86c3de + correção 4d65b97d4; merge-base 0eb02568b; 7 arquivos, +222/−41). `main` atual 7f34e45d4: `git merge-tree` com a main é limpo.
Parecer anterior: 09-parecer-pr775-ai-budget-default-f0a86c3d.md (REPROVADO por O-1/O-2).
Parecer: APROVADO COM CONDIÇÃO (D-1, decisão do Marcelo)

## Arquivos auditados (sha256, 16 primeiros hex)
- `.env.example` — 856be13b8dd9fde6
- `src/config/env.ts` — cfceaa538153bf6c
- `src/lib/ai/__tests__/budget.test.ts` — a1cf36ffdfb64e45
- `src/lib/ai/budget.ts` — 893325fe16fbb47e
- `tests/integration/ai-budget.test.ts` — a0848a14def72a50
- `tests/integration/ai-org-budget.test.ts` — 7e9bc3b8ede95018
- `tests/unit/lib/ai/budget.test.ts` — 034f8464dc0c3584

## Verificações de Gate
- [x] Escopo: o commit novo só mexe em comentários/mensagem (`env.ts`, `budget.ts`) e testes do mesmo contrato; lógica do teto inalterada desde f0a86c3d (já auditada como correta).
- [x] **O-1 resolvido:** `tests/unit/lib/ai/budget.test.ts` segue o novo contrato — sem `AI_MONTHLY_BUDGET_USD` aplica `FALLBACK_GLOBAL_MONTHLY_BUDGET_USD` e consulta o custo (1 `aggregate`), não bloqueia abaixo do padrão, `AI_DEFAULT_MONTHLY_BUDGET_USD` configura o padrão, teto explícito prevalece. `tests/integration/ai-budget.test.ts` troca "nunca bloqueia" por "aplica o padrão e bloqueia ao atingi-lo" (prova de bloqueio em `baseline + 5`) e "não bloqueia abaixo do padrão"; restaura `AI_DEFAULT_MONTHLY_BUDGET_USD` em before/afterEach.
- [x] **O-2 resolvido:** os três comentários que descreviam o "sem teto" (env.ts; cabeçalho da seção por org e JSDoc de `assertOrgAiBudgetNotExceeded`/`assertAiBudgetNotExceeded` em budget.ts) agora descrevem o teto padrão.
- [x] **O-4 atendido:** a mensagem do 429 global não cita mais nomes de variáveis de ambiente.
- [x] **O-5 atendido:** comentário das constantes `FALLBACK_*` diz que só valem com `env` simulado.
- [ ] O-3 (métrica `ai_usage_budget_usd_total` só com teto explícito) segue em aberto — opcional, não bloqueia.

## Evidências reproduzidas (auditor, worktree detached no SHA)
- `npx tsc --noEmit`: exit 0.
- `npx biome format` e `npx biome lint` nos 3 `.ts` de produção/teste unit tocados: sem erro, nenhuma correção.
- `npx vitest run -c vitest.unit.config.ts tests/unit/lib/ai tests/unit/ai src/lib/ai src/config`: **43 arquivos, 335 testes, todos passam** (inclui o `tests/unit/lib/ai/budget.test.ts` que falhava no SHA anterior).
- **CI (tentativa anterior do `application gate`, job 150437427521, mesmo SHA):** passos "Run Unit Tests", "Run Migrations", "Run Integration Tests (auth, RBAC and tenant isolation)", deriva de schema ("No difference detected"), integrações e smoke do build **verdes**; única falha no passo "Verify AI (Hub de IA — geração real)" com "Too Many Requests" do Groq (cota externa, não do PR). Re-execução do gate em andamento (job 150478989794); não atesto o resultado dela. Demais 20 checks concluídos verdes.
- **NÃO EXECUTADO por mim:** testes de integração locais (sem Postgres) — a evidência deles é a do CI acima.

## Achados e Pendências
### OBRIGATÓRIO
- Nenhum.

### OPCIONAL
- **O-3** (herdado) publicar o teto efetivo em `ai_usage_budget_usd_total` para o alerta `AIBudgetOverrun` ter série quando só o padrão está em vigor.
- **O-6** O cabeçalho de `tests/unit/lib/ai/budget.test.ts` (linha 6) ficou numa linha de comentário longa; cosmético.

### DECISÃO HUMANA (condição do aprovado)
- **D-1 (Marcelo)** Confirmar os padrões **US$ 100/mês por organização sem teto** e **US$ 1000/mês global** quando `AI_MONTHLY_BUDGET_USD` não está definida, e conferir o env de produção antes do deploy: se produção não define `AI_MONTHLY_BUDGET_USD`, ao somar US$ 1000 no mês toda a IA da plataforma passa a responder 429, e cada org sem teto explícito para em US$ 100. NÃO VERIFICÁVEL por mim (sem acesso ao env de produção).

## Decisão
**APROVADO COM CONDIÇÃO** (commit 4d65b97d47031b67d198ec1636239cd658dfacbf): O-1 e O-2 corrigidos e reproduzidos (unit verde localmente e no CI; integração verde no CI). A condição é a D-1: o merge só cabe depois de o Marcelo confirmar os valores padrão e o env de produção. Se ele mudar os valores, o SHA muda e exige novo parecer.

- O vermelho atual do gate é só o "Verify AI" por cota do Groq (HTTP 429), externo ao PR; reconfirmar o gate verde na re-execução antes do merge.
- Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
