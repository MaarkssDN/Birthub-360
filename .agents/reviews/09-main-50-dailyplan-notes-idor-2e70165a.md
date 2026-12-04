# Parecer de Auditoria Independente — Agente 09 (Silas)

- **Missão**: `AUDIT-MAIN-50-NOTES-IDOR`
- **Entrega auditada**: `agente/50-dailyplan-idor-notes-main` @ `2e70165aa7b1ba5d20ff7e89a25e4bdf94bbe1eb` (base `origin/main` `45b8e16e`)
- **Worktree verificado**: `C:\Github\Birthub-360-worktrees\squads\squad-50\wt-50-dailyplan-main`
- **Data**: 2026-11-26
- **Veredito**: **APROVADO** (com 2 ressalvas registradas abaixo — nenhuma bloqueante)

---

## 1. Escopo e ownership — OK

`git diff --stat 45b8e16e..2e70165aa` mostra exatamente 6 arquivos, todos dentro de `src/features/integrations/bitrix/**` + `.agents/runs/`:

- `dailyPlanRoutes.ts`, `service/dailyPlan.service.ts`, `service/dailyPlanNotes.service.ts`, `service/dailyPlanAuthz.ts` (novo), `service/__tests__/dailyPlanNotes.test.ts` (novo), `.agents/runs/main-50-dailyplan-notes-idor.md`.

Conforme `.agents/MATRIZ_PROPRIEDADE.md` (linha 78), rotas `dailyPlan*` e `service/dailyPlan*` são propriedade do Agente 50. Nenhum arquivo fora do domínio foi tocado. **Sem violação de ownership.**

## 2. `dailyPlanAuthz.ts` — lógica correta, fail-closed real

Verificado linha a linha (`service/dailyPlanAuthz.ts`, 214 linhas):

- `isDailyPlanManager` usa `hasRequiredRole` com `['ADMIN','GESTOR']` — resolve via `ROLE_HIERARCHY` (nível ≥ GESTOR=75); papel desconhecido → nível 0 → negado. Correto.
- `resolveDailyPlanBitrixUserId`: `prisma.user.findFirst({id, organizationId})` — usuário fora da org → 403 (fail-closed, não autoriza por omissão). Sem `bitrixUserId` nem resolução por e-mail/nome → 400 antes de qualquer mutação.
- `assertBitrixItemOwnership`: para os 3 tipos Bitrix, busca a entidade no portal **da conexão da org** (`tasks.task.get`/`crm.activity.get`/`crm.lead.get`) e nega com **404 antes de 403** quando não existe — não vira oráculo de existência. `itemType` desconhecido → 400 (fail-closed explícito, comentário no código confirma que antes caía sem checagem — endurecimento real vs. o porte original `a08e841a0c`).
- `assertDailyPlanItemAccess`: `LOCAL_ACTIVITY` → no-op proposital (camada Prisma checa `owner`); ADMIN/GESTOR → bypass direto **sem nem resolver bitrixUserId** — bypass intencional e documentado no cabeçalho do arquivo ("gestor enxerga o time inteiro", mesma premissa de `resolveScopedAssignedById`).
- `assertTimelineEntityType`: allowlist `{lead, deal, contact, company}` — entityType ausente passa (default `lead` downstream); presente e fora da lista → 400.

## 3. `dailyPlan.service.ts` — correções confirmadas

- `addDailyPlanItemNote`: assinatura `_userId: string` → `user: DailyPlanUserContext`. `LOCAL_ACTIVITY` agora `prisma.activity.findFirst({id, organizationId, owner: user.id})` → cross-user/cross-org retorna 404 **sem vazar existência** (mesmo padrão do POS4 em `completeDailyPlanItem`, linha ~770). `BITRIX_*` chama `assertDailyPlanItemAccess` **antes** da mutação, após `getConnectionWebhookUrl`.
- `normalizeDailyPlanItemId` exportada e endurecida: prefixo de **outro** itemType (`bitrix_lead_9` como `BITRIX_TASK`) → 400 — fecha IDOR entre tipos de entidade (antes o regex removia qualquer prefixo conhecido).
- `BITRIX_LEAD` força `ENTITY_TYPE:'lead'`/`ENTITY_ID:rawId` no write path — `entityType`/`entityId` do cliente são ignorados nesse caso; comentário não pode ser desviado para outra entidade do portal. Confirmado em teste (linhas 167–193 do teste).
- `createDailyPlanActivity`: `prisma.lead.findFirst({id: input.leadId, organizationId, deletedAt: null})` → 404 antes de `activity.create`. Fecha o vazamento de PII de lead cross-tenant via `act.lead.contact/company` no plano.

## 4. `dailyPlanNotes.service.ts` — authz fora do try/catch

`fetchDailyPlanItemNotes` recebe `user: DailyPlanUserContext`; `assertTimelineEntityType` + `assertDailyPlanItemAccess` executam **antes** do `try` que envolve as chamadas `crm.timeline.comment.list` — 403/404 propagam de verdade em vez de virar `[]` silencioso. `LOCAL_ACTIVITY` retorna `[]` sem tocar no Bitrix (observações já vêm escopadas por `owner` no `fetchUserDailyPlan`) — sem vazamento.

## 5. `dailyPlanRoutes.ts` — contexto e allowlist OK

- `POST /daily-plan/note` e `GET /daily-plan/notes` extraem `{organizationId, id, email, role}` de `AuthRequest.user` e passam `{id, email, role}` aos services.
- `DAILY_PLAN_ITEM_TYPES` (Set com os 4 tipos válidos) rejeita `itemType` inválido com 400 nas **duas** rotas — fecha a borda do bypass de gestor com tipo bogus (cast de string não chega mais aos services).

## 6. Regressão POS4 — preservada

`completeDailyPlanItem` (linhas 755–835) **não foi alterada** pelo diff — assinatura `(organizationId, userId, itemType, itemId, options?)` intacta, `assertBitrixItemBelongsToPlanUser` e `resolvePlanBitrixUser`/`overrideBitrixUserId` inalterados. `dailyPlanComplete.test.ts` (10 testes POS4) passa — verificado na execução abaixo.

## 7. Execução própria dos testes — CONFIRMADO

Rodei no worktree:

```
npx vitest run -c vitest.unit.config.ts src/features/integrations/bitrix/
→ Test Files 21 passed (21) | Tests 242 passed (242) | Duration 97s
```

Confere exatamente com o claim do agente: **242 verdes**, incluindo `dailyPlanNotes.test.ts` (16 testes) e `dailyPlanComplete.test.ts` (10 testes POS4 intactos).

- `npx tsc --noEmit` no worktree: **1 único erro** — `src/lib/auth/cookie-security.ts(20,3) TS2739`, pré-existente/ambiental (introduzido por `40b64db23e`, fora do diff). Zero erros nos arquivos alterados. Claim do agente confirmado.
- Nota ambiental: `npx vitest run` **sem** `-c vitest.unit.config.ts` falha no startup por binding nativo ausente do `oxc-resolver` (storybook) — problema de ambiente do junction node_modules, não da entrega. A config unitária é a correta para este escopo.

## 8. Qualidade dos testes — asserts reais

Os 16 casos verificam comportamento, não cosmética: `expectStatus` checa `statusCode` do `AppError`; asserts de `not.toHaveBeenCalled()` em `task.commentitem.add`/`crm.timeline.comment.add`/`activity.update`/`activity.create` provam que a mutação **não** ocorre em negação; asserts de payload (`ENTITY_ID:'12', ENTITY_TYPE:'lead'`) provam o hardening do BITRIX_LEAD; teste de ADMIN verifica que `prisma.user.findFirst` nem é chamado (bypass real). Cobertura: cross-user (task/lead), cross-owner local, entityType inválido (write+read), prefixo cruzado, sem vínculo Bitrix, cross-org leadId, caminhos legítimos.

## 9. Ressalvas (não bloqueantes — registradas para handoff)

**(a) `BITRIX_ACTIVITY`: `entityId`/`entityType` do cliente não são conferidos contra o `OWNER_*` da atividade.** Um usuário que possua **qualquer** atividade Bitrix ainda pode ler/postar comentário na timeline de uma entidade arbitrária do portal (dentro da allowlist `lead|deal|contact|company`) passando `entityId` alheio. O residual foi **estreitado** (antes não havia checagem nenhuma; agora exige possuir ao menos uma atividade e o portal é o da org), mas **não está fechado** — `assertDailyPlanItemAccess` não devolve a entidade dona para correlacionar. O agente documentou honestamente em `.agents/runs/main-50-dailyplan-notes-idor.md` §5 como handoff. **Aceitável como débito documentado**, mas recomendo abrir handoff formal — é a mesma classe de IDOR, apenas com pré-requisito maior.

**(b) Divergência de regra vs. POS4 `fe55e14b2`.** `completeDailyPlanItem` exige item pertencer ao plano do dono resolvido (responsável apenas, e honra `overrideBitrixUserId` de ADMIN/GESTOR operando plano de colega); `dailyPlanAuthz` aceita responsável **ou criador** e valida contra o bitrixUserId **do próprio chamador** — e a rota `/daily-plan/note` **não** tem `overrideBitrixUserId` (gestor não consegue anotar item do plano de outro membro — direção fail-closed, segura). A diferença responsável-vs-criador é permissiva na direção "quem criou pode anotar", limitada ao próprio portal/usuário — risco baixo e documentado. **Não explorável para acesso indevido relevante**; convergência das duas regras fica como decisão de coordenação, como o próprio agente propôs.

## 10. Conclusão

A entrega corrige de fato os três vetores confirmados (nota write IDOR, notes read IDOR, leadId cross-tenant), com fail-closed consistente, testes reais e verdes na minha própria execução, escopo/ownership limpos e regressão POS4 intacta. As ressalvas são débito residual **documentado e limitado**, não regressão nem omissão.

**Veredito: APROVADO** — recomendada abertura de handoff para o residual (a) de `BITRIX_ACTIVITY`/`entityId` e, se desejado, convergência das regras POS4 vs. `dailyPlanAuthz` (item b).
