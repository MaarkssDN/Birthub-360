Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 70 — teto de custo de IA padrão por organização e global (DEM-20261211-002) — PR #775 (draft) — **commit novo do dono do repo** com os enums de `AIPendingAction` (mesmo conteúdo do #794)
Runtime do Avaliado: commit novo feito pelo Marcelo (`MaarkssDN`) pela web do GitHub
Onda/Branch: agente/70-ai-budget-default → main
Hash/Commit Auditado: 8bc27e6f23cc8b5fd9b06139abdf6b3b1c2b6739 (pai único d9b7ab26f947fd4ce004c9676663ddc565b34eec = SHA aprovado antes; merge-base com a main: e87fff13). Head lido em `refs/pull/775/head` no início e no fim: o mesmo.
Parecer anterior: `09-parecer-pr775-ai-budget-default-d9b7ab26.md` (APROVADO, herdado de 4d65b97d; D-1 atendida)
Parecer: APROVADO (herdado + commit novo conferido; condições abaixo)

## Arquivos auditados (sha256, 16 primeiros hex)
- `docs/openapi.yaml` — d22174eefbfcee77

## O que foi verificado
- [x] Commit novo único: `git rev-list d9b7ab26..8bc27e6f` devolve só `8bc27e6f`, com pai único `d9b7ab26f947fd4ce004c9676663ddc565b34eec` (o SHA aprovado antes). Autor `MaarkssDN` (dono do repo), committer `GitHub` (edição pela web), 12/12 11:50 -0300, mensagem "fix(openapi): completa enums de AIPendingAction.action e execution.reason (ST108)".
- [x] Escopo: `git diff --stat d9b7ab26 8bc27e6f` = só `docs/openapi.yaml`, +2/−2. Nenhum arquivo TS, teste, Prisma, migração ou workflow mudou desde o SHA aprovado; o resto da árvore é idêntico.
- [x] As duas linhas: `target_not_found` entra no enum de `data.execution.reason` de `POST /intelligence/pending/{id}/retry` (`openapi.yaml:4319`) e o enum de `components.schemas.AIPendingAction.properties.action` passa de 3 para 11 valores (`openapi.yaml:14872`).
- [x] Igual ao #794 aprovado em 3822aabb, só muda a formatação: o #794 quebra os dois enums em várias linhas e este commit os deixa em uma (sequência YAML em fluxo). O diff textual difere, mas o patch-id deste commit (48ad76caf7eb) é o mesmo nos quatro PRs (#774, #775, #787, #789). Carreguei os YAML com `js-yaml` e comparei:
  - `AIPendingAction.action.enum` e `execution.reason.enum` deste SHA são idênticos, na mesma ordem, aos de 3822aabb: `send_email, swarm_recommendation, create_follow_up, send_whatsapp_reply, notify_team, send_whatsapp, send_sms, start_cadence, update_lead_qualification, save_prompt, universal_tasks_and_notes` e `not_configured, send_failed, unsupported_action, missing_owner, credentials_unreadable, target_not_found`.
  - Comparação recursiva do documento inteiro entre `d9b7ab26` e `8bc27e6f`: só esses dois caminhos diferem (`/paths/~1intelligence~1pending~1{id}~1retry/post/responses/200/.../execution/properties/reason/enum` e `/components/schemas/AIPendingAction/properties/action/enum`).
  - O arquivo `docs/openapi.yaml` deste SHA (blob b65f432dc) é o mesmo do #774 a7587465, igual ao de 3822aabb na comparação recursiva.
- [x] Nada mais novo: o diff do PR contra o merge-base (e87fff13) é o patch já auditado mais estas 2 linhas.
- [x] Checagens locais no SHA (worktree destacado):
  - `npm run -s verify:openapi-drift`: exit 0, "Nenhuma deriva estrutural encontrada".
  - `npx vitest run -c vitest.unit.config.ts tests/unit/contracts tests/unit/shared/openapiRouteInventory.test.ts tests/unit/shared/verifyOpenapiDriftSubRoutes.test.ts tests/unit/shared/contracts/lead-openapi-contract.test.ts`: 15 arquivos, 96/96.
  - `tsc` e `biome` não rodados de novo: não há arquivo TS novo desde o SHA aprovado (o biome do repo também ignora `.yaml`). Valem os resultados do parecer anterior.
- [x] A `main` andou para ef24896a (#759, só `src/lib/ai/guardrails/pii-recognizers-br*`). `git merge-tree --write-tree 8bc27e6f ef24896a`: sem conflito.

## CI do SHA (check-runs `filter=latest`, lido às 15:12 UTC de 12/12)
- Verdes (5): CodeQL / javascript-typescript, Detectar escopo visual, Frontend bundle budget, Trivy, Trivy — gate de PR. Neutro: CodeQL (agregado). Pulados: baselines visuais (manual), Trivy semanal.
- Rodando: SonarQube.
- Na fila: **Schemathesis**, validate-agent-rules, RLS, CodeQL / python, dependency review e Dependency Review, secret scan, trivy scan (Central), SBOM, Semgrep, Visual Regression. O `application gate` ainda não aparece.
- Nenhuma falha até agora.
- Referência: no #794 (3822aabb, mesmos enums), todos os checks terminaram verdes, inclusive **Schemathesis** e **application gate**. Não vale para este SHA, mas indica que o enum novo fecha o ST108 de `/intelligence/pending*`.
- Não esperei o `application gate` (~60 min).

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### DECISÃO HUMANA
- **D-A (conflito com o #794)** O mesmo conteúdo agora vai por dois caminhos com formatação diferente. Simulei com `git merge-tree`:
  - este SHA contra 3822aabb (#794): CONFLITO em `docs/openapi.yaml`. Se o #794 entrar na `main` antes, este PR passa a conflitar com a `main` e precisará de um merge com resolução, o que muda o SHA e pede nova auditoria;
  - main + #774 e depois #775/#787/#789: sem conflito (as linhas são idênticas, o git resolve sozinho), mas aí é o #794 que conflita com a `main`.
  O Marcelo precisa escolher: fechar o #794 como substituído (o caminho mais simples, já que o conteúdo é o mesmo) ou fazer o #794 entrar primeiro e aceitar a resolução nos quatro PRs.
- **D-1 do #794 (herdado, contrato de API)** Este commit traz o mesmo enum do #794, então traz o mesmo gap: os cinco tipos em maiúsculas que OPS/SDR gravam (`CADENCE_TOUCH`, `SEND_TEAMS_MESSAGE`, `SEND_TELEGRAM_MESSAGE`, `SEND_SMS_MESSAGE`, `SEND_WHATSAPP_MESSAGE`) continuam fora do enum. Detalhe e saídas (a)/(b)/(c) em `09-parecer-pr794-openapi-pending-action-enum-3822aabb.md`. Não é regressão deste PR.

## Decisão
**APROVADO** (commit 8bc27e6f23cc8b5fd9b06139abdf6b3b1c2b6739): o commit novo só toca `docs/openapi.yaml`, traz exatamente os enums aprovados no #794 (3822aabb), com outra formatação, e não há mais nada novo desde d9b7ab26. O resto do PR é o já auditado. Condições:
- Herdada: D-1 do parecer 4d65b97d (tetos US$ 100/mês por organização e US$ 1000/mês global), atendida pela confirmação do Marcelo em 12/12 04:12 UTC. Lembrete operacional: conferir `AI_MONTHLY_BUDGET_USD` em produção antes do deploy. O-3 e O-6 seguem opcionais.
- **Nova:** o `Central Birth Hub 360 / application gate` deste SHA tem de terminar verde. O Schemathesis deste SHA não pode ter ST108 em `/intelligence/pending*`. Se o "Verify AI" ou qualquer outro passo falhar, este parecer não vale até nova auditoria.
- **Nova:** D-A, o Marcelo decide o destino do #794 (fechar como substituído ou entrar primeiro e resolver o conflito aqui). Se este PR receber merge de resolução, o SHA muda e precisa de nova auditoria.
- **Nova:** Marcelo ciente da D-1 do #794 (cinco tipos em maiúsculas fora do enum), com demanda separada.
- Integração/e2e não rodados localmente (sem Postgres; ficam para o CI). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
