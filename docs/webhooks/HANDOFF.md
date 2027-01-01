# Handoff Svix outbound — montagem no bootstrap

Agente 29 Lia → Agente 22 Hugo (rotas) e Agente 23 Pina (workers).
Estado: código local sintético auditado (G4 APROVADO COM RESSALVAS até
`da9e3771`, suíte outbound 29/29). Nada aqui ativa produção: sem
`SVIX_SERVER_URL` + `SVIX_ADMIN_JWT` no ambiente, tudo fica dormente.

## 1. Rotas (Hugo, `src/bootstrap/routes.ts`)

```ts
import { activateSvixOutbound } from '../features/webhooks/outbound/activation.js';
import { createOperationalWebhookRouter } from '../features/webhooks/outbound/operationalWebhook.js';

const svix = activateSvixOutbound({ mesh, flags: featureFlagsUseCases });
if (svix) {
  app.use('/api/webhooks/portal', authenticateToken, requireTenant, svix.portalRouter);
}
// Receptor operacional: sem authenticateToken (autentica por assinatura),
// corpo cru obrigatório para a verificação HMAC.
app.use(
  '/api/webhooks/operational',
  express.text({ type: '*/*' }),
  createOperationalWebhookRouter({
    secret: process.env.SVIX_OPERATIONAL_SECRET,
    handler: async (event) => { /* alerta/registro — Agente 95 */ },
  }),
);
```

Pré-requisitos: `mesh` é o `DomainEventMesh` já montado no bootstrap de
workers; `featureFlagsUseCases` expõe `isEnabled(key, organizationId)`.
O registro do consumidor acontece dentro de `activateSvixOutbound`
(3 tipos do catálogo, consumidor `svix-outbound`).

## 2. Expurgo diário (Pina, workers)

```ts
import { expungeDeliveredForOrganizations } from '../features/webhooks/outbound/expungeJob.js';

const summary = await expungeDeliveredForOrganizations(client, organizationIds);
// summary.failures → alerta (Agente 95); totalExpunged → métrica
```

Agendar 1x/dia; `organizationIds` = organizações com a flag ligada.
Falha numa organização não interrompe as demais.

## 3. Pré-condições de ativação (não pular)

1. Prova contra servidor Svix real (Lote A: digest pinado, health,
   expurgo, assinatura, retry, SSRF) — ressalva permanente do G4.
2. Segredos no cofre (Agente 98): `SVIX_JWT_SECRET`, `SVIX_MAIN_SECRET`
   (imutável), `SVIX_ADMIN_JWT`, `SVIX_OPERATIONAL_SECRET`.
3. Flags por organização desligadas por padrão; shadow antes de `on`;
   ligar não republica histórico.
4. OpenAPI das rotas do portal (Agente 21 Zara).
