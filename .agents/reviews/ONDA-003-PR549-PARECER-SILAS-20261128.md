# PARECER DE AUDITORIA INDEPENDENTE — PR #549 (ONDA-003, pós-correções)

Auditor (Agente 09): Silas — auditoria independente / gate final
Runtime da auditoria: Devin (subagente ONDA-003-T07 — não participou de nenhum commit deste PR)
Agente avaliado: Agente 00 (Astra) + squads executores da onda (T01–T06)
MISSÃO_ID: B360-ONDA003-CI-20261128
PR: #549 (draft → main)
Branch: `agente/00-recuperacao-onda-consolidacao-20261124`
HEAD auditado: `19b7794febde8b07fe86a04fead0923653cc3ba0`
Merge-base: `9dbb4445c96c4f2a338180ac75942f8e2f0c5e58`
Delta: **134 arquivos, +14.513 / −8.176** (confirmado via `git diff --stat origin/main...19b7794f`; 14 PNGs de baseline visual; 0 arquivos deletados)
Data: 2026-11-28
Complementa (não substitui) o parecer anterior `09-onda003-pr549-pos-correcao-19b7794f.md` — este parecer foca no **delta pós-correções** e na avaliação das falhas de CI remanescentes.

---

## 1. Veredito

**APROVADO_COM_RESSALVAS** para o commit `19b7794f`, condicionado às condições objetivas do §5.

O delta é predominantemente refatoração de hotspots SonarQube (extrações fiéis com testes de
cobertura adicionados), correções de segurança reais (ReDoS, SSRF, log-injection, vazamento de
`config/env` no bundle cliente), alinhamento de CI ao design documentado e documentação de
contrato OpenAPI. Não foram encontrados segredos, PII, quebra de tenancy/LGPD, supressões
injustificadas, código morto ou arquivos fora de propriedade sem justificativa.

As duas falhas de CI remanescentes **não são regressões do PR**, mas uma delas
(`format:check`) é uma pendência mecânica trivial cuja correção já existe e foi verificada
neste parecer — ela deve entrar na branch antes do merge.

## 2. Escopo vs. título declarado

Título: `recuperacao(onda): consolidacao — hotspots, testes e exceções`.

Conferência do diff contra o título:

- **Hotspots**: extrações confirmadas por amostragem — `report.routes.ts` (+175),
  `marketIntelligenceSampleData.ts` (+258), `workflowRuntime{Nodes,Shared}.ts`
  (+574/+413 vs −979 no service), `extraction{Checkpoint,Pagination}.ts`,
  `leads.shared.ts`, seções do `LeadDetailDrawer` (602→~700 linhas modulares),
  viewers do `PillarRegistry` (1368→registry enxuto + 8 viewers), `landing360/*`
  (componentes novos). Padrão consistente: exports/imports atualizados + testes de
  cobertura (`*.coverage.test.ts`, `*.deterministic.test.ts`, +4.989 linhas de teste).
- **Testes**: novos specs de cobertura e `tests/mocks/setup.ts` (neutralização de
  `REDIS_URL` com justificativa técnica documentada).
- **Exceções**: `docs/architecture/HOTSPOT_EXCEPTIONS.md` atualizado; commit
  `19b7794f` (supressão cirúrgica `filter_too_much` do Schemathesis + `example:` no
  OpenAPI) verificado via `git show` — `--checks not_a_server_error` permanece ativo.
- **Fora do título, mas justificado**: correções de segurança (`f79ba3f054`,
  `d2512da39c`), fix de bug real de bundle (`c07f4d7376` — `AppError` →
  `src/shared/errors.ts`), baselines visuais (`a411089d5a`), refatoração da landing
  (`LoginSection.tsx` +669, `Landing360.tsx` 2870→componente enxuto). Todos dentro do
  espírito "consolidação" e auditados individualmente — nenhum é scope creep indevido.

## 3. Verificação independente das evidências T01–T06 (amostragem)

| Tarefa | Alegação | Verificação do auditor (Silas) | Resultado |
|---|---|---|---|
| T01 Schemathesis | Fix `19b7794f` cirúrgico; checks verdes | `git show 19b7794f` confere: +comentário, `--suppress-health-check=filter_too_much`, `docs/openapi.yaml` +1 linha `example:` apenas | CONFIRMADO |
| T02 SonarQube | 0 supressões novas; QG PASSED | Grep no diff completo por `NOSONAR\|eslint-disable\|ts-ignore\|ts-nocheck\|sonar.` em linhas `+`: **0 ocorrências**; apenas 2 `biome-ignore lint/performance/noDelete` em `workflowRuntimeService.ts`, ambos justificados inline | CONFIRMADO |
| T03 CI | format:check falha em 2 arquivos; fix `aba2377ed7` existe local | **Verificado independentemente**: `biome format` (v2.5.14, repo principal) sobre o conteúdo de `19b7794f` dos 2 arquivos → ambos NEEDS-FORMAT; sobre `aba2377ed7` → ambos FORMATTED. Diff do fix = reflow + vírgulas trailing apenas (conteúdo de tokens idêntico) | CONFIRMADO |
| T04 CodeQL | 0 alerts novos | `gh pr checks 549` → CodeQL ×3 `pass`; relatório detalhado de T04 consistente com o estado de checks observado | CONFIRMADO (por checks) |
| T05 command-palette | Bug determinístico corrigido por `c07f4d7376` | `src/shared/errors.ts` (+19) e `errorHandler.ts` (re-export) presentes no diff; spec `tests/e2e/` inalterado pelo PR; teste passou nos 4 runs pós-fix (incl. HEAD `19b7794f`) | CONFIRMADO |
| T06 Baselines | 14 PNGs; 8 login JUSTIFICADAS, 6 automations SUSPEITAS | Diff confirma exatamente 14 PNGs `*-linux.png` (`M`); `LoginSection.tsx` novo +669 e `Landing360.tsx` refatorado sustentam a justificativa do login; automations sem mudança em `src/features/automations/**` — classificação SUSPEITA de T06 é correta e honesta | CONFIRMADO |

Verificações próprias adicionais:

- **Segredos/PII**: grep no diff por `sk_live|AKIA…|-----BEGIN|password=|api_key=` → **0 ocorrências** em código adicionado.
- **Checks do PR** (`gh pr checks 549`, HEAD `19b7794f`): 24 checks verdes; únicos
  vermelhos: `Central Birth Hub 360 / application gate` (44m15s, run 46168783366) e
  `build` (5s — agregador dependente do application gate, output vazio).
- **Tenancy/LGPD**: checks `RLS — cobertura de Row Level Security (bloqueante)` = pass;
  amostragem das refatorações (`leads.shared.ts`, `prospect.routes.ts`,
  `report.routes.ts`, `workflowRuntimeNodes.ts`) não revelou alteração de cláusulas de
  tenant — conforme parecer anterior e T02/T04.
- **Workflows (propriedade Agente 94)**: 3 arquivos tocados, mudanças justificadas e
  documentadas inline (pin Schemathesis, `--suppress-health-check`, smoke não-bloqueante
  em PR alinhado ao cabeçalho do workflow, `NODE_ENV: production` no build).
- **Supressões**: 2 `biome-ignore` (justificados) + 1 flag de health-check de API externa
  (não é supressão SonarQube/CodeQL). Nenhuma supressão de segurança introduzida.

## 4. Avaliação das falhas de CI remanescentes

### 4.1 `format:check` — biome format em 2 arquivos de teste

- **Causa confirmada**: `src/features/voice-hub/components/design-system/index.primitives2.test.tsx`
  e `src/lib/voice-hub/services/workflowRuntimeService.deterministic.test.ts` não estão
  no formato biome no HEAD `19b7794f` (verificado por execução local do biome 2.5.14).
- **Correção existe e é válida**: commit `aba2377ed71620755a9182d2d5320d7d70dbd0d3`
  (branch `onda003/t03-ci-fix`, worktree `wt-ONDA-003-t03`, autor 111-Valentina) —
  **somente formatação** (reflow + trailing commas; conteúdo de tokens idêntico ao HEAD).
  Verificado: ambos os arquivos em `aba2377ed7` passam `biome format`.
- **Status**: correção **não está no PR** — o commit não foi pushado. Enquanto não
  entrar na branch, o check `application gate`/`build` permanecerá vermelho.
- **Classificação**: falha mecânica, trivialmente resolvível, **bloqueante na prática**
  enquanto o check for exigido — mas não é defeito de produto nem risco de merge.

### 4.2 `test:e2e` — `commercial-v3-api-smoke.spec.ts` "evaluate-redteam" (timeout 60s)

- Evidência de T03 (revisada e considerada plausível pelo parecer anterior): spec e toda
  a cadeia `commercial-v3` são idênticos à `origin/main`; falha intermitente em ~50% dos
  runs do PR; nos runs falhos, specs que usam `dispatchMission` ficaram ~10× mais lentos
  (SDR 30,8s vs 3,2s) → lentidão sistêmica do caminho LLM/stub, não do endpoint.
- Hipótese mais provável: `COMMERCIAL_V3_LLM_STUB=true` não chega ao processo
  `e2e-server.ts` em alguns runs → `dispatchMission` cai em gateway real lento
  (env tem `GROQ_API_KEY`/`OPENAI_API_KEY` no job). Não comprovada — o Playwright não
  repassa stdout do `webServer` ao log do job.
- **Classificação**: flake pré-existente/não-regressão. O delta do PR não toca
  `src/features/intelligence/commercial-v3/**` nem `tests/e2e/**`. Aceitável como
  **risco documentado**, desde que o handoff de diagnóstico seja formalizado
  (recomendação T03 §6.1 ainda pendente — nenhum handoff específico para
  evaluate-redteam foi encontrado nos handoffs do PR).

## 5. Condições objetivas para merge

1. **[OBRIGATÓRIA]** Integrar à branch do PR #549 a correção de formatação
   (`aba2377ed7` ou equivalente via `biome format --write` nos 2 arquivos) e obter
   `format:check` verde — resolve a causa determinística do vermelho.
2. **[OBRIGATÓRIA]** Aprovação visual humana dos baselines antes do merge:
   - 8 PNGs de `login-*` (redesign `LoginSection`/`Landing360` — justificativa técnica
     confirmada, mas a regra do repo exige sign-off humano);
   - 6 PNGs de `automations-*` classificados SUSPEITOS por T06 (drift pré-existente
     absorvido no commit `a411089d5a`; página não alterada pelo PR). O revisor humano
     deve confirmar via artefato de diff do CI que o delta é cosmético (topbar/texto)
     e não defeito. Se for defeito, reverter apenas esses 6 baselines.
3. **[OBRIGATÓRIA]** Decisão humana explícita sobre o flake `evaluate-redteam`: aceitar
   como risco documentado (com handoff aberto para Luma/Orion/Tess diagnosticar a
   propagação de `COMMERCIAL_V3_LLM_STUB`) ou re-executar o check até verde. O auditor
   considera o flake **não-bloqueante para o conteúdo do PR**, mas o check vermelho
   impede merge técnico enquanto o branch protection exigir `build` verde.
4. **[RECOMENDADA]** Abrir handoff formal para triagem dos findings Schemathesis ST*
   (~639 warnings acumulados; alguns 500s como "lead not found" podem ser bugs reais —
   sugestão de T01 ao Squad 20/40).
5. **[RECOMENDADA]** Manter o PR em draft até a condição 1 estar verde; as condições
   2–3 podem ser satisfeitas em paralelo.

## 6. Ressalvas não bloqueantes

- R1: smoke Schemathesis não-bloqueante em PR é decisão documentada e legítima; o gate
  real de contrato (`verify:openapi-drift`) permanece. Recomenda-se acompanhamento dos
  artifacts `schemathesis-report`.
- R2: `BIRTHUB360_PR549_RELATORIO_FINAL_HOMOLOGACAO.md` na raiz do repo é artefato de
  relatório fora do padrão de localização — cosmético, não bloqueia.
- R3: `report.routes.ts` mudou a ordem de registro de middlewares no router; coberto
  por `report.routes.coverage.test.ts` adicionado — recomenda-se confirmação funcional
  rápida pós-merge.
- R4: 138 alerts CodeQL pré-existentes na `main` (T04) e 4 `// @ts-nocheck` pré-existentes
  (T02) — débito fora do escopo; sugiro missões de saneamento dedicadas.

## 7. Conclusão

O conteúdo do PR é aprovável: refatorações fiéis, correções de segurança reais, gates de
qualidade verdes (SonarQube, CodeQL, Semgrep, Trivy, RLS, Schemathesis, k6, bundle budget,
Visual Regression), zero supressões indevidas e zero achados de tenancy/LGPD/segredos.
O que impede o merge hoje é **processual/mecânico**, não de qualidade: (a) formatação
pendente com correção pronta e verificada; (b) aprovação visual humana pendente;
(c) flake de e2e pré-existente que exige decisão de risco documentada.

**Veredito: APROVADO_COM_RESSALVAS** — condições do §5.

---
*Parecer emitido por 09-Silas (auditoria independente). Escopo respeitado: leitura sobre
o diff do PR; única escrita: este arquivo em `.agents/reviews/` e o relatório de missão
em `D:\AUDITORIA_GLOBAL_WORKTREES\EVIDENCIAS\ONDA-003\RELATORIO-ONDA-003-T07.md`.*
