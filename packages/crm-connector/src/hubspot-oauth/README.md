# OAuth HubSpot do conector de CRMs

Fluxo seguro de conexão HubSpot (50 Atlas; desenho das frentes 01 e 05),
sem nenhuma credencial real neste pacote.

## Fluxo

1. Servidor chama `buildAuthorizationUrl({ tenantId, actorId })` e redireciona
   o navegador do cliente para a URL retornada
   (`https://app.hubspot.com/oauth/authorize`, escopos somente leitura).
2. HubSpot redireciona para o `redirectUri` com `code` + `state`.
3. Servidor chama `handleCallback({ tenantId, code, state })`: o `state`
   (256 bits, guardado só como SHA-256, TTL 10 min, uso único, amarrado ao
   tenant) é validado e consumido antes de qualquer chamada ao provedor;
   o código é trocado em `POST https://api.hubapi.com/oauth/v1/token`
   (form-urlencoded, `client_secret` resolvido do cofre via função injetável).
4. O retorno é um `CrmAuthConfig` `oauth2` (access + refresh + `expiresAt`)
   para a camada de credenciais cifrar e persistir (frente 05) — este módulo
   não persiste nem loga segredo.
5. Access token dura ~30 min: `isHubSpotAccessTokenExpiring` indica a hora e
   `refreshAccessToken` renova com single-flight por refresh token; refresh
   inválido vira erro tipado `CREDENTIAL_EXPIRED` (reconexão visível, B-11).
6. Desligamento/kill switch: `revokeRefreshToken` (DELETE no provedor) +
   apagar a credencial cifrada.

## Decisões de segurança

- **Sem PKCE**: o HubSpot é cliente confidencial (authorization code +
  client_secret no servidor) e não oferece PKCE neste fluxo; enviar
  `code_challenge` não é suportado. A defesa é `state` forte de uso único +
  troca server-side + redirect_uri https exato.
- **Leitura primeiro**: escopos padrão `oauth`, `crm.objects.deals.read`,
  `crm.schemas.deals.read`; `.write` só com `allowWriteScopes: true`.
- **State store injetável**: produção exige store atômico compartilhado
  (Postgres `DELETE ... RETURNING` ou Redis `GETDEL`); o
  `InMemoryHubSpotOAuthStateStore` é só para teste/dev de instância única.
- **Erros tipados sem segredo**: código + status HTTP, nunca código de
  autorização, token, client_secret ou corpo bruto do provedor.
  `redactHubSpotOAuthSecrets` é defesa em profundidade para logs.
- **Sem retry na troca de código** (código de uso único; retry mascararia
  replay). Timeout de 10s em toda chamada.

## Integração pendente (handoffs)

- Exportar de `packages/crm-connector/src/index.ts` (dono daquele arquivo).
- Rotas servidor de início/callback + tela de conexão (frente 11/onboarding),
  persistência cifrada (frente 05), app HubSpot real com client_id/secret no
  cofre e redirect_uri registrado (decisão/credencial do Marks — nada real
  foi usado aqui).
- Validar contra portal HubSpot real/sandbox antes de produção, inclusive
  escopos exigidos pelo app e a rota de revogação.
