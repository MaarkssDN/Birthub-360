De: Agente 97 (Rocco — RBAC e Autorização Centralizada)
Para: Agente 02 e Agente 22 (donos de `src/bootstrap/routes.ts` — mapa do verify-file-ownership e MATRIZ_PROPRIEDADE.md, respectivamente)
Onda: DEM-20261211-009 (a)
Status: aberto
Prioridade: alto
Bloqueador-ref: B-01/B-02

## Problema
`/api/social-selling` (módulo controlado por concessão individual, `ModuleAccessGrant`) era montado
só com `authenticateToken` + `requireTenant`. O controle de acesso por módulo existia apenas no
frontend (`RequireModuleAccess` em `App.tsx`), então qualquer usuário autenticado do tenant chamava
a API direto. Confirmado por leitura: `socialSelling.routes.ts` e `SocialSellingController.ts` não
fazem nenhuma checagem interna de concessão nem de papel.

## Arquivos Envolvidos
- `src/bootstrap/routes.ts` — mount de `/api/social-selling` (1 middleware a mais, mesma ordem dos demais).
- `src/features/module-access/middlewares/requireModuleAccess.ts` — middleware novo (domínio 97).

## Alteração Necessária
Nenhuma ação obrigatória do dono: a edição em `routes.ts` é mínima (insere
`requireModuleAccess('social-selling')` depois de `requireTenant` no mount existente). Pedido ao
dono do arquivo: revisar o diff e manter o middleware em qualquer reorganização futura do mount.
Regra para módulos controlados novos (entradas novas em `MODULE_CATALOG`): o mount da rota de API
precisa de `requireModuleAccess('<moduleKey>')`. O middleware não pode ser aplicado dentro do router
da feature porque a regra `no-cross-feature-imports` do dependency-cruiser proíbe
`social-selling → module-access`; o ponto de composição é o bootstrap.

## Teste Esperado
`tests/unit/security/module-access-backend.contract.test.ts` verde: sem concessão → 403
(`code: FORBIDDEN`, `moduleKey`), com concessão → handler roda (200), ADMIN → 200 sem concessão,
sem sessão → 401. Removendo o middleware do mount, os casos de 403 falham (verificado localmente).
