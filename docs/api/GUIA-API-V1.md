# Guia de integração — API v1 por API key

Superfície máquina-a-máquina do Birth Hub 360º sob `/api/v1/*`, autenticada
por API key de tenant com escopos explícitos. A especificação executável é
[`../openapi.yaml`](../openapi.yaml) (paths `/v1/*`); este guia explica o
contrato de uso. Todos os exemplos são sintéticos — nunca use chave real em
documentação, log ou repositório.

## Pré-requisito: ativação controlada (desligada por padrão)

Montar as rotas não ativa nada. O acesso por API key só funciona com as
**duas** travas ligadas, e ambas nascem desligadas:

1. **Kill switch global do operador** — variável de ambiente
   `API_KEY_ACCESS_ENABLED=true` no servidor.
2. **Feature flag da organização** — `API_KEY_ACCESS_ENABLED` habilitada
   para a organização dona da chave (override por organização; o ADMIN
   administra a flag da própria org em `/api/feature-flags`).

Ligar as travas é decisão separada de ativação; este guia não promete
disponibilidade. O ADMIN consulta o estado das travas, o catálogo de
escopos e o resumo de chaves legadas em
`GET /api/api-keys/activation-status` (somente leitura) ou na tela
**Configurações → Chaves de API**. Com qualquer trava desligada, toda
chave é negada com `403` sem apagar nada.

## Autenticação

Envie a chave (`bhk_…`) em um dos headers:

```http
x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE
```

ou, equivalentemente:

```http
Authorization: Bearer bhk_SUBSTITUA_PELA_SUA_CHAVE
```

A organização é resolvida **só da chave**. Não envie `organizationId` em
query nem em corpo — é rejeitado com `400`. Recurso de outra organização
responde `404`, sem vazar existência.

## Escopos

Cada chave carrega escopos explícitos; lista vazia e curinga `*` não dão
acesso (chaves legadas assim estão inertes e aparecem sinalizadas para o
ADMIN). Catálogo concedível hoje:

| Escopo | Permite |
|---|---|
| `leads:read` | Listar e detalhar leads |
| `leads:write` | Criar e atualizar leads |
| `contacts:read` | Listar e detalhar contatos |
| `deals:read` | Listar negócios e itens de um negócio |
| `deals:write` | Adicionar item e mover etapa de negócio |
| `reports:read` | Relatórios agregados da organização |

`webhooks:manage` é **reservado**: nome conhecido, ainda não concedível a
nenhuma chave (não existe superfície de webhooks na v1). Pedir escopo fora
do catálogo na criação é rejeitado. Conceda o mínimo necessário — uma
chave só de leitura não deve carregar escopo de escrita.

## Rotas por escopo

| Método e rota | Escopo |
|---|---|
| `GET /api/v1/leads` | `leads:read` |
| `GET /api/v1/leads/{id}` | `leads:read` |
| `POST /api/v1/leads` | `leads:write` |
| `PUT /api/v1/leads/{id}` | `leads:write` |
| `GET /api/v1/contacts` | `contacts:read` |
| `GET /api/v1/contacts/{id}` | `contacts:read` |
| `GET /api/v1/deals` | `deals:read` |
| `GET /api/v1/deals/{leadId}/items` | `deals:read` |
| `POST /api/v1/deals/{leadId}/items` | `deals:write` |
| `PUT /api/v1/deals/records/{id}/stage` | `deals:write` |
| `GET /api/v1/reports/overview` | `reports:read` |
| `GET /api/v1/reports/dashboard` | `reports:read` |
| `GET /api/v1/reports/sales-summary` | `reports:read` |
| `GET /api/v1/reports/cohort` | `reports:read` |

Método não listado numa rota (ex.: `DELETE`) não está montado e responde
`404`. Fora da superfície v1: exportação, exclusão, importação,
enriquecimento, atualização em lote, conversão lead→negócio, escrita de
contatos e relatórios de heatmap/timeline/export.

Limites de escrita que valem sempre:

- `owner` no corpo de lead é `400` — a atribuição é da organização
  (round-robin), não do integrador.
- **Fechar negócio por chave é recusado** (`403`): status
  `"Negócios Ganhos"` em lead ou mover para a etapa de fechamento exige
  confirmação humana no CRM.

## Paginação

Listas (`leads`, `contacts`, `deals`) aceitam `page` e `limit`:
`page` padrão 1, `limit` padrão 50 e **máximo 200** (acima disso é
limitado a 200, não é erro; valor inválido cai no padrão). Leads e
negócios também aceitam os filtros `q` e `status`.

```bash
curl -s "https://SEU-DOMINIO/api/v1/leads?page=1&limit=50" \
  -H "x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE"
```

## Escritas e idempotência

Toda escrita (`POST`/`PUT`) exige o header `X-Idempotency-Key`
(string não vazia, até 255 caracteres) — sem ele, `400`. Gere uma chave
nova por intenção de mutação (ex.: UUID) e reuse a mesma em retry da
mesma intenção:

- Mesma `X-Idempotency-Key` + mesmo payload → repete a resposta 2xx
  original com header `X-Idempotent-Replay: true`, sem novo efeito.
- Mesma chave + payload diferente → `409`
  (`IDEMPOTENCY_KEY_CONFLICT`); gere outra chave para a nova mutação.
- Tentativa que falhou (4xx/5xx) não consome a chave: corrija e repita
  com a mesma.
- A chave é isolada por organização e expira em 24h (armazenamento em
  memória por processo nesta iteração).

```bash
curl -s -X POST "https://SEU-DOMINIO/api/v1/leads" \
  -H "x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE" \
  -H "X-Idempotency-Key: 3f6b2c1e-0000-4000-8000-000000000001" \
  -H "Content-Type: application/json" \
  -d '{"title":"Lead sintético de integração","source":"api-v1"}'
```

```bash
curl -s -X POST "https://SEU-DOMINIO/api/v1/deals/LEAD_ID/items" \
  -H "x-api-key: bhk_SUBSTITUA_PELA_SUA_CHAVE" \
  -H "X-Idempotency-Key: 3f6b2c1e-0000-4000-8000-000000000002" \
  -H "Content-Type: application/json" \
  -d '{"name":"Item sintético","quantity":1,"unitPrice":100}'
```

## Rate limit

Janela fixa de 1 minuto, dois tetos simultâneos: **300 requisições por
chave** e **1.000 por organização** (soma das chaves). Exceder qualquer
um responde `429` com header `Retry-After` (segundos) e
`details.retryAfterSeconds` no corpo. Respeite o `Retry-After` com
backoff; não retente em laço apertado.

## Erros

Erros seguem o envelope padrão da API com campos RFC 7807
(`type`/`title`/`status`/`detail`/`instance`, `instance` sem query
string). Decida pelo `code` estável, não pelo texto:

```json
{
  "success": false,
  "error": "API key inválida, revogada ou expirada.",
  "code": "UNAUTHORIZED",
  "retryable": false,
  "requestId": "req_sintetico",
  "type": "https://api.birthhub360.com/errors/unauthorized",
  "title": "API key inválida, revogada ou expirada.",
  "status": 401,
  "detail": "API key inválida, revogada ou expirada.",
  "instance": "/api/v1/leads"
}
```

| Status | Quando | `code` |
|---|---|---|
| `400` | Corpo/query inválidos, `organizationId`/`owner` enviados, escrita sem `X-Idempotency-Key` | `VALIDATION_ERROR` |
| `401` | Chave ausente, inválida, revogada ou expirada — **genérico de propósito**: a resposta não distingue o motivo | `UNAUTHORIZED` |
| `403` | Trava desligada, organização não habilitada, escopo insuficiente ou fechamento de negócio por chave | `FORBIDDEN` |
| `404` | Recurso inexistente ou de outra organização; método não montado | `NOT_FOUND` |
| `409` | `X-Idempotency-Key` reutilizada com payload diferente | `IDEMPOTENCY_KEY_CONFLICT` |
| `429` | Rate limit por chave/organização (ver `Retry-After`) | `RATE_LIMITED` |

Guarde o `requestId` ao reportar um problema — é o identificador que o
operador usa para rastrear a requisição.

## Ciclo de vida da chave (ADMIN)

- Criação, listagem e revogação são do ADMIN da organização, na tela
  **Configurações → Chaves de API** (ou `POST/GET/DELETE /api/api-keys`
  com sessão de ADMIN). Na criação, escolha escopos do catálogo e,
  opcionalmente, expiração em dias (1 a 3.650).
- A chave bruta é exibida **uma única vez** na criação; no servidor fica
  só o hash. Perdeu, revogue e crie outra — não há recuperação.
- **Rotação**: crie a chave nova, atualize o integrador, revogue a
  antiga. Revogação é imediata.
- Prefira expiração definida e escopo mínimo; uma chave por integrador
  facilita revogar sem derrubar os demais.
- Negações e escritas por chave ficam na trilha de auditoria da
  organização, consultável pelo ADMIN na mesma tela.
