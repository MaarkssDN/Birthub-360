Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 97 Rocco — `ModuleAccessGrant` aplicado no backend de `/api/social-selling` (DEM-20261211-009 a) — PR #782 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/97-module-access-backend → main
Hash/Commit Auditado: cf4f878e9bc091faefd6138f83f7cc6df3df87fd (1 commit; merge-base 00d0a6cf8; 5 arquivos, +360/−1). Head lido pela API no início e no fim da auditoria: o mesmo (último commit às 23:33 UTC de 11/12). A `main` atual é 7f34e45d4.
Parecer: APROVADO (com ressalva de CI: dois checks vermelhos, nenhum causado pelo PR — ver abaixo)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/module-access/middlewares/requireModuleAccess.ts` (novo) — 230a5ae598137b8d
- `src/features/module-access/middlewares/__tests__/requireModuleAccess.unit.test.ts` (novo) — d46a2e44304c29dd
- `src/bootstrap/routes.ts` — 490064f5bee55ff5
- `tests/unit/security/module-access-backend.contract.test.ts` (novo) — a18890a1e220dbd9
- `.agents/handoffs/dem-20261211-009/97-para-02-22-module-access-mount-social-selling.md` (novo) — 473dbe20e2919157

## Verificações de Gate
- [x] Escopo: um middleware novo em `module-access`, uma linha de mount em `routes.ts` e testes. Nenhum schema, migration ou contrato de resposta de sucesso alterado.
- [x] Mérito: `requireModuleAccess('social-selling')` entra depois de `authenticateToken` e `requireTenant`. Usa a mesma regra do frontend (`listGrantedModulesForUser`: ADMIN vê todo o catálogo; demais papéis só com `ModuleAccessGrant` na própria organização). Sem usuário → 401; sem `organizationId` ou sem concessão → 403 `{ success:false, code:'FORBIDDEN', moduleKey }`; erro na consulta → `next(err)` (500), nunca libera; `moduleKey` fora do catálogo falha no boot.
- [x] Contexto de tenant: `authenticateToken` chama `next()` dentro de `requestContext.run({ tenantId: user.organizationId, … })`, então a leitura de `ModuleAccessGrant` roda sob o tenant do usuário, como em `GET /module-access/me` usado pela UI. O `where` também filtra `organizationId` e `userId`.
- [x] Testes: `vitest.unit.config.ts src/features/module-access tests/unit/security/module-access-backend.contract.test.ts` — 35 passam. O teste de contrato monta o app real (`mountFeatureRoutes`) e só simula sessão, repositório e controller: GESTOR/CLOSER/SDR/VISUALIZADOR sem concessão → 403 sem executar o handler; com concessão → 200; ADMIN → 200; concessão de outro módulo → 403; sem sessão → 401.
- [x] Propriedade: `routes.ts` é de outro dono (02/22); o autor abriu handoff e o `verify-file-ownership` do CI passou.

## CI do SHA (check-runs `filter=latest`)
- `Central Birth Hub 360 / application gate`: failure **só no passo 28 "Verify AI"**: `Groq: HTTP 429 … tokens per day` (cota externa). No mesmo job passaram lint, format, type check, arquitetura, OpenAPI drift, RLS, **unit (1134 arquivos, 9827 testes)**, **integração (123 arquivos)**, build, smoke e E2E.
- `build`: failure só por consolidar o `application gate`.
- **`Schemathesis`: failure** — o bloqueante é `ST108 Response violates schema` em **`GET /analytics/unified-timeline`**: com `page=20469273878953327591424` a resposta devolve `meta.page = 2.0469e+22`, que não é `integer`. A causa está em `AnalyticsController.ts:185` (`Number.parseInt` sem limite), código que **este PR não toca**. O fuzz é aleatório: outros PRs da mesma janela passaram (#779, #781, #784) ou caíram em outro bloqueante (ST301 em `agente/33-…` e `agente/96-must-change-password-server`). As operações de `/social-selling` aparecem só com 400 de validação, não bloqueantes, e a sessão de fuzz é ADMIN, então o 403 novo não é exercitado ali.
- Demais checks (SonarQube, Trivy, CodeQL, Semgrep, secret scan, dependency review, SBOM, Visual Regression, bundle budget, governança): verdes.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO neste PR.

### OPCIONAL
- **O-1** Não há teste de integração (Postgres real, RLS ativa) para um usuário não-ADMIN com e sem concessão em `/api/social-selling`. O contrato unitário cobre a regra; um caso de integração provaria a leitura de `ModuleAccessGrant` sob RLS.
- **O-2** Conferi `docs/openapi.yaml`: as duas operações de `/social-selling` já documentam 403 (`components/responses/Forbidden`); o corpo do 403 novo traz o campo extra `moduleKey`, que vale confirmar contra esse schema.
- **O-3 (fora do escopo, registrar como demanda)** O bug de `GET /analytics/unified-timeline` (`page`/`limit` sem limite e sem validação de inteiro) é real e pode derrubar o Schemathesis de qualquer PR ao acaso. Dono do módulo de analytics.
- **O-4** O achado sobre `POST /prospect` (servidor legado de outbound, hoje não montado) está registrado no corpo do PR; confere com o que li (`/api/outbound` montado como módulo indisponível). Não é deste PR.

### DECISÃO HUMANA
- **D-1 (Marcelo)** Mudança de comportamento: usuário não-ADMIN sem concessão de Social Selling que chamava a API direto passa a receber 403 (inclui `POST /api/social-selling/approach/generate`, que usa IA). Pela UI nada muda.

## Decisão
**APROVADO** (commit cf4f878e9bc091faefd6138f83f7cc6df3df87fd): o controle por módulo passa a valer no servidor, fail-closed, com a mesma regra da UI e teste de contrato sobre o mount real. Os dois vermelhos do CI não vêm do PR: Groq 429 no "Verify AI" e um ST108 aleatório em `/analytics/unified-timeline`, rota que o PR não toca.

- Ressalva: dois checks formalmente vermelhos (Verify AI por cota; Schemathesis por bug preexistente fora do escopo). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
