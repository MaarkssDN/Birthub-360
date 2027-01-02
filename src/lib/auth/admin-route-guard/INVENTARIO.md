# Inventário B-02 — rotas administrativas × autorização (97 Rocco, C07)

Base auditada: `main` @ `0aedee60b34bc2bf257af0e71dd434dff7127626`
(MaarkssDN/Birthub-360, leitura via conector GitHub em 2027-01-02).
Método: mapa de mounts de `src/bootstrap/routes.ts` (idêntico ao evidenciado
no C06) + leitura de cada router administrativo/integração + camada de
serviço onde o router delega. Continuação do C06 (RBAC fonte única, em G4);
nenhum terceiro sistema de permissão foi criado.

## Conclusão honesta

B-02 **não** era "rotas admin abertas": a auditoria de 2026-11-20
(`.agents/runs/00-auditoria-b02-rotas-admin-20261120.md`) e o contrato
`admin-routes-access-denied` (144 testes) já protegem o núcleo. O resíduo
real encontrado nesta leva é de **dois tipos**:

1. **Dois gaps de mutação por VISUALIZADOR** (papel somente-leitura):
   - `POST/DELETE /api/intelligence/tools/custom[/:id]` — criar/excluir
     ferramenta de IA customizada da organização sem `requireRole`
     (`intelligence.routes.ts:121,146`). Superfície de gestão, mesmo padrão
     de `/api/prompts` (ADMIN/GESTOR).
   - `POST/DELETE /api/prospecting/saved-searches[/:id]` — sem piso
     (decisão documentada ACH-05-01, `prospecting.routes.ts:500,536`);
     VISUALIZADOR cria/apaga registro da organização, enquanto
     `/saved-searches/:id/run` já exige piso SDR.
   Ambos fora da minha propriedade exclusiva (§14) → handoffs com patch
   pronto abaixo, usando o guard desta entrega.
2. **Ausência de registro único**: a guarda mora em mount/router/serviço e
   nada enumerava as superfícies — rota admin nova podia nascer sem guarda
   e sem teste. Entrega: `adminRouteSurfaces.ts` (24 superfícies, gaps
   declarados) + `adminRouteGuard.ts` (decisão fail-closed reusando
   `hasRequiredRole`, envelope idêntico ao `requireRole`) + testes.

Atualização vs. C06/H5: `POST /api/prospecting/enrich` **já tem** piso SDR
no código atual — H5 está resolvido para o enrich; restam os itens acima e
consultas gratuitas documentadas (`/enrich-cnpj`, `/providers`,
`/searches/:id`), que são decisão de produto, não defeito.

## Superfícies verificadas (resumo; fonte executável = adminRouteSurfaces.ts)

| Superfície | Piso | Guarda | Contrato 403 |
|---|---|---|---|
| team, module-access, organization-modules, job-roles/assignments, api-keys, settings/pillars PUT | ADMIN | router (api-keys: mount) | sim |
| feature-flags PUT/DELETE | ADMIN | router | **não** |
| usage, commercial-intelligence | GESTOR | mount | não (leitura) |
| copiloto-ia gestão, lgpd sensível, automations, prompts, external-crm, integrações conectar/desconectar, knowledge DELETE | GESTOR | router | parcial |
| automations/stagnation-scan | ADMIN | router | sim |
| access-requests, memory, agent-builder, agent-bus | serviço | capability/elegibilidade | testes de serviço |
| prospecting faturável (enrich/discover/…) | SDR | router | não |
| intelligence/tools/custom, prospecting/saved-searches escrita | — | **gap** | não |

Mounts públicos intencionais (sem sessão, com limitador/tenant resolvido no
servidor): `/api/public/*`, `/api/calendar/book`,
`/api/public/data-subject-requests`, webhook Evolution (segredo em header).
Legados desativados atrás de `unavailableLegacyModule`: voice-hub, outbound,
dialer-3cx. `/api/v1/*` é máquina-a-máquina por escopo de API key.
`/admin/queues` e `/metrics`: token de operador, falha fechada (auditoria
2026-11-20; não re-verificado nesta leva).

## Patch list (aplicar pelos donos — fora da propriedade 97 nesta leva)

```diff
# src/features/intelligence/routes/intelligence.routes.ts (dono: intelligence)
+import { adminRouteGuard } from '../../../lib/auth/admin-route-guard/index.js';
 router.post(
   '/tools/custom',
+  adminRouteGuard('intelligence-custom-tools'),
   async (req, res, next) => { … },
 );
 router.delete(
   '/tools/custom/:id',
+  adminRouteGuard('intelligence-custom-tools'),
   async (req, res, next) => { … },
 );

# src/features/prospecting/routes/prospecting.routes.ts (dono: prospecting)
+import { adminRouteGuard } from '../../../lib/auth/admin-route-guard/index.js';
 router.post(
   '/saved-searches',
+  adminRouteGuard('prospecting-saved-searches-write'),
   async (req, res, next) => { … },
 );
 router.delete(
   '/saved-searches/:id',
+  adminRouteGuard('prospecting-saved-searches-write'),
   async (req, res, next) => { … },
 );
```

Alternativa equivalente para os donos: `requireRole(['ADMIN','GESTOR'])` /
`requireRole(['ADMIN','GESTOR','CLOSER','SDR'])` direto — o guard só amarra
a rota ao registro para o gap não reabrir silenciosamente. Ao aplicar,
mudar `guardLocation` da superfície de `'gap'` para `'router'` no mesmo PR
e adicionar os probes ao contrato `admin-routes-access-denied`.

## Lacunas de teste restantes (não defeitos)

Probes sem cobertura no contrato B-02: feature-flags, external-crm,
prompts, lgpd, prospecting faturável — enumeráveis via
`listAdminSurfacesWithoutContractProbe()`. Recomendado estender o contrato
a partir do registro (dono do arquivo de contrato), em vez de lista manual
duplicada.
