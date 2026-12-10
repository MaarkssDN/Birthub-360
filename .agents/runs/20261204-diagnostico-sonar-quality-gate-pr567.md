# Diagnóstico e plano de saneamento — Quality Gate SonarQube Cloud (PR #567)

Agente: 00 — Astra (coordenação) · Auditoria independente prevista: 09 — Silas · Integração/publicação prevista: 94 — Tess (somente mediante autorização)
Data: 2026-12-04 · Base analisada: head `6a2789c4ba` do PR #567 (`integracao/consolidacao-final`)
Fonte: API do SonarQube Cloud (`MaarkssDN_Birthub-360`, `pullRequest=567`), leitura apenas.
Status: **NO-GO** mantido. Nada foi corrigido, suprimido, excluído da análise, mergeado ou publicado. O Quality Gate não foi alterado.

## 1. Indicadores atuais × metas

| Condição (código novo) | Atual | Exigido | Folga necessária |
|---|---|---|---|
| Cobertura | 68,6% (623 linhas sem cobertura de 2353 a cobrir) | ≥ 80% | no máximo 470 linhas sem cobertura → **cobrir pelo menos 153 linhas a mais** |
| Duplicação | 4,48% (687 de 15 328 linhas novas) | ≤ 3% | no máximo 459 linhas duplicadas → **eliminar pelo menos 228 linhas duplicadas** |
| Reliability | D (1 bug HIGH + 1 issue de confiabilidade MEDIUM) | A | **0 issues com impacto de confiabilidade** (corrigir as duas) |
| Segurança / Manutenibilidade / Hotspots | A / A / 100% | A | já cumprem |

Cobertura global do projeto: 57,5% · duplicação global: 3,0% · ncloc analisado: 31 183. "Código novo" = diff do PR contra `main` (153 arquivos com linhas novas, 11 945 linhas novas em arquivos com métrica).

## 2. Reliability D — todas as issues (são apenas 2)

| # | Severidade | Arquivo:linha | Regra | Causa | Impacto / risco | Correção proposta |
|---|---|---|---|---|---|---|
| 1 | CRITICAL (bug, RELIABILITY HIGH) | `src/features/prospecting/outbound/server/routes/prospect.routes.ts:349` | `typescript:S2871` | `[...decisionMakerTitles].sort()` sem função de comparação | Ordem depende da comparação padrão por UTF-16; usada para compor `apolloCacheKey`. Risco baixo (chave de cache), mas é a causa direta da nota D | `.sort((a, b) => a.localeCompare(b))` (ou comparador explícito determinístico). Atenção: muda a chave de cache apenas para títulos com acentos/maiúsculas; avaliar sem invalidar cache em produção (TTL curto) |
| 2 | MAJOR (code smell, RELIABILITY MEDIUM) | `src/features/landing/components/landing360/LeadCaptureSection.tsx:274` | `typescript:S6853` | `<label>` sem controle associado (acessibilidade) | Leitor de tela não associa o rótulo ao campo; também derruba a nota (MEDIUM → C) mesmo depois de corrigir o bug | Associar com `htmlFor`/`id` ou envolver o controle; confirmar com `jsx-a11y/label-has-associated-control` |

Observação importante: corrigir só o item 1 leva a nota para C, não A. É preciso corrigir os dois.

Origem: ambas as issues foram criadas em 2026-11-29 (commits anteriores, autor `marcelinhomarkss`). São **"código novo" só porque o PR de consolidação traz esses arquivos para a `main`**; não são histórico da `main` nem regressão das correções de hoje. Ambas são verdadeiros positivos (nenhum falso positivo).

## 3. Cobertura — onde faltam 623 linhas

Não há teste de unidade para `prospect.routes.ts` (nenhum arquivo em `tests/` o referencia; `tests/unit/features/prospecting/outbound` tem só `tasksAuthz` e `tenantScope`).

| Arquivo (código novo) | Linhas a cobrir | Sem cobertura | Dono (MATRIZ) |
|---|---|---|---|
| `src/features/prospecting/outbound/server/routes/prospect.routes.ts` | 209 | **155** | 43 (Amon) |
| `src/lib/voice-hub/services/workflowRuntimeNodes.ts` | 178 | 63 | 60 (Aurora) |
| `src/features/intelligence/routes/report.routes.ts` | 52 | 45 | a confirmar na matriz (não consta) |
| `src/features/intelligence/components/AIPendingActions.tsx` | 26 | 26 | a confirmar (provável 70/74) |
| `src/features/crm/components/LeadDetailDrawerBantSection.tsx` | 22 | 22 | 40 (Ravi) |
| `src/features/integrations/whatsapp/whatsapp.routes.ts` | 21 | 20 | 56 (Luna) |
| `src/features/crm/components/LeadDetailDrawerProfileSections.tsx` | 19 | 19 | 40 |
| `src/features/integrations/bitrix/service/dailyPlanGuidance.ts` | 18 | 18 | 50 (Atlas) |
| `src/features/intelligence/routes/intelligence.routes.ts` | 21 | 18 | a confirmar |
| `src/features/crm/components/LeadDetailDrawerHeader.tsx` | 17 | 17 | 40 |
| `src/features/integrations/bitrix/service/extractionSpool.ts` | 125 | 15 | 52 (Lino) |
| `src/features/voice-hub/components/design-system/table.tsx` | 15 | 15 | 65 (Lena) |
| `src/features/integrations/bitrix/jobs/bitrixDriftScan.worker.ts` | 14 | 13 | 52/59 |
| `src/features/landing/components/landing360/LoginSection.tsx` | 90 | 13 | 36 (Léo) |
| `src/features/intelligence/services/swarmAudit.service.ts` | 13 | 13 | a confirmar |
| `src/features/integrations/bitrix/service/dailyPlanAuthz.ts` | 46 | 12 | 50 |
| `src/features/prospecting/services/cnpj.util.ts` | 14 | 8 | 43/58 |
| `src/features/integrations/bitrix/dailyPlanRoutes.ts` | 9 | 8 | 50 |
| `src/features/voice-hub/components/design-system/tabs.tsx` | 33 | 8 | 65 |
| `src/lib/zodSanitizer.ts` | 44 | 6 | 21 (Zara) — são ramos do meu `stripHtmlTags` linear de hoje; dívida introduzida pela correção do CodeQL |

Contas: cobrir só `prospect.routes.ts` (155) deixa 468 sem cobertura → 80,1% (margem mínima). Cobrir também `workflowRuntimeNodes` (63) e `report.routes` (45) → 360 → 84,7%.

Cobertura global ≠ cobertura de código novo: o gate exige a de código novo (68,6%); a global (57,5%) não bloqueia, mas mostra que o histórico também é pouco coberto (fora do escopo desta missão).

## 4. Duplicação — 687 linhas, 3 arquivos concentram 614

| Arquivo | Linhas duplicadas | Origem da duplicação | Oportunidade |
|---|---|---|---|
| `src/features/market-intelligence/server/marketIntelligenceSampleData.ts` | 309 | blocos de ~30 linhas repetidos 10× no mesmo arquivo (dados de amostra) | gerar os registros por função/fábrica a partir de uma lista de parâmetros. **Atenção B-06:** dado de demonstração deve continuar identificado e isolado |
| `src/features/landing/components/landing360/data.tsx` | 305 | 3 blocos repetidos no mesmo arquivo: 150 linhas (@20 e @35), 56 (@189 e @196), 70 (@350 e @357) | extrair constante/mapa compartilhado; os offsets 15/7/7 indicam variações mínimas entre as cópias |
| `src/features/landing/components/landing360/FooterSection.tsx` | 56 | 2 blocos de 29 linhas (@155 e @182) | extrair subcomponente de coluna de links |
| `src/features/integrations/bitrix/service/extractionSpool.ts` | 15 | 15 linhas iguais às de `extractionFiles.ts@164` | extrair helper compartilhado |
| `src/features/prospecting/services/cnpj.ts` | 2 | trivial | ignorar ou ajustar de passagem |

Contas: eliminar as duplicações de `data.tsx` (305) → 382 → **2,49%**, já aprova. Só o `marketIntelligenceSampleData.ts` (309) → 378 → 2,47%. Os dois juntos → 73 → 0,5%.

## 5. Correções já existentes em outras branches, worktrees, PRs

- Pesquisei as 478 refs remotas e os commits locais: **não existe** correção de `localeCompare`/`S2871` em `prospect.routes.ts`.
- **Não existe** teste de unidade de `prospect.routes.ts`.
- PRs abertos (#558, #559, #561, #562, #566, #569 e os Dependabot) não tocam esses arquivos. O PR #569 (`agente/94-fix-ci-actions-dependabot`) mexe em CI/dependências, não nesse escopo.
- Nenhuma correção de `S6853` em `LeadCaptureSection.tsx` encontrada.
- Não verifiquei worktrees fora de `C:\Users\Marcelo\birthub-wt` e `C:\Github\Birthub-360-worktrees`; a checagem nelas fica NÃO EXECUTADA.

## 6. Classificação

| Tipo | Itens |
|---|---|
| Histórico da `main` | nenhum nas 2 issues e nas métricas de código novo; o histórico só aparece na cobertura global (57,5%) |
| Regressão das correções de hoje | 6 linhas sem cobertura em `zodSanitizer.ts` (ramos do varredor linear) |
| Introduzido pelas implementações carregadas pela consolidação | as 2 issues de Reliability; as 155 linhas de `prospect.routes.ts`; as duplicações de `data.tsx`, `FooterSection.tsx`, `marketIntelligenceSampleData.ts` |
| Falso positivo | nenhum identificado nesta análise |

## 7. Plano de saneamento em ondas de 8 agentes

Regras: cada agente em branch e worktree próprios, só nos arquivos que a MATRIZ lhe atribui; pareceres de 09 por SHA; 94 só integra com autorização; nenhuma exclusão de arquivo da análise, nenhuma supressão de issue, gate inalterado.

### Onda S1 — fecha o gate (prioridade máxima)

| Agente | Missão | Resultado esperado |
|---|---|---|
| 43 Amon | `prospect.routes.ts`: corrigir S2871 e criar testes unitários cobrindo ≥ 155 linhas | Reliability HIGH resolvida; ~−155 linhas descobertas |
| 36 Léo | `LeadCaptureSection.tsx` (S6853) + dedupe de `data.tsx` e `FooterSection.tsx` | Reliability → A; duplicação −361 linhas |
| 60 Aurora | testes de `workflowRuntimeNodes.ts` (+ `workflowRuntimeShared.ts`) | −63 a −69 linhas descobertas |
| 40 Ravi | testes dos 3 `LeadDetailDrawer*` | −58 |
| a confirmar na matriz (candidatos 70/74 + 00) | testes de `report.routes`, `intelligence.routes`, `AIPendingActions`, `swarmAudit` | −102 |
| 56 Luna | testes de `whatsapp.routes.ts` | −20 |
| 52 Lino | `extractionSpool` (dedupe com `extractionFiles`) e `bitrixDriftScan.worker` (testes) | −13 descobertas, −15 duplicadas |
| 50 Atlas | testes de `dailyPlanGuidance`, `dailyPlanAuthz`, `dailyPlanRoutes` | −38 |

Projeção da S1: cobertura 68,6% → ~87%; duplicação 4,48% → ~1,8%; Reliability D → A.

### Onda S2 — margem e dívida opcional
- 49 ou dono a confirmar: `marketIntelligenceSampleData.ts` (−309 duplicadas, preservando B-06).
- 65 Lena: testes de `table.tsx` e `tabs.tsx`.
- 43/58: `cnpj.util.ts`, `cnpj.ts`.
- 21 Zara: cobrir os 6 ramos de `zodSanitizer.ts`.
- 33/34: contraste e a11y, se solicitado.

### Governança
- 00 Astra coordena; 09 Silas audita por SHA exato cada entrega e o consolidado; 94 Tess integra e publica somente após APROVADO de 09 e autorização humana.
- Dependências: nenhuma onda depende de schema/migração; S1 e S2 não colidem em arquivos.
- Ordem de integração (AGENTS.md §19): testes e correções de domínio em levas de 2–3 merges, com gate após cada leva.

## 8. Riscos e pontos que precisam de decisão humana

1. **Donos não identificados** para `src/features/intelligence/**` e `src/features/market-intelligence/**` — a MATRIZ não os lista; preciso de decisão sobre o dono antes da S1/S2.
2. A correção do S2871 altera a ordenação da chave de cache apenas em casos de acentuação/caixa; confirmar com Amon se isso invalida cache indevidamente.
3. Dedupe de `marketIntelligenceSampleData.ts` deve preservar a identificação explícita de dado de demonstração (B-06).
4. Meta de cobertura com margem baixa (80,1% só com `prospect.routes.ts`): recomendo a S1 completa, com folga ≥ 4 pontos.
5. O Sonar mede o diff contra a `main`; novos commits do PR (inclusive as correções acima) entram no cálculo e podem criar nova dívida; cada onda deve checar o gate no seu próprio head.

## 9. Evidências e limitações

- Dados: `/api/measures/component`, `/api/issues/search`, `/api/measures/component_tree`, `/api/duplications/show`, `/api/sources/lines` (sessão logada no SonarQube Cloud, somente leitura).
- NÃO EXECUTADO: auditoria dos worktrees fora dos diretórios citados; confirmação de donos para os caminhos marcados "a confirmar"; qualquer correção.
- Este relatório não autoriza merge, push ou deploy. NO-GO permanece.
