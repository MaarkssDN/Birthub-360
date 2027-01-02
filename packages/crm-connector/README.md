# @birthub/crm-connector

Interface genérica de CRM (adapter pattern) para o Birth Hub 360 deixar de
depender de um único provedor (Bitrix24) e suportar múltiplos (Pipedrive,
HubSpot, RD Station, Salesforce, ...) sem reescrever o CRM interno,
automações ou Mesa de Tratamento a cada novo provedor integrado.

## Auditoria: onde o Bitrix está acoplado hoje

Levantamento direto no código do Birthub-360 (não existe um documento de
auditoria prévio nos repositórios acessíveis neste processo — este README
cumpre esse papel).

**Schema (`prisma/schema.prisma`, 129 ocorrências de "bitrix"):**
- `Lead.bitrixLeadId`, `Lead.bitrixDealId` — IDs do Bitrix **direto no
  modelo de domínio**, não numa tabela de mapeamento separada.
- `Company.bitrixCompanyId`, `Contact.bitrixContactId` — mesmo padrão.
- `bitrixUserId` — mapeamento usuário Cliente ↔ usuário Bitrix.
- `BitrixConnection` — modelo de conexão por organização (já suporta
  **múltiplas conexões por org**: o caso real documentado no schema é
  "Cliente e Cliente2 são marcas distintas, cada uma com seu próprio
  Bitrix" — ou seja, a MESMA necessidade de multi-conexão que motiva agora
  suportar múltiplos PROVEDORES já existia para múltiplos PORTAIS do mesmo
  provedor).
- `BitrixSyncRule`, `BitrixSyncLog`, `BitrixExtractionRun` — regras de
  sincronização, trilha de auditoria e histórico de extração, todos com FK
  para `BitrixConnection`.

**Código (~80 arquivos fora de `integrations/bitrix/` referenciam Bitrix):**
CRM (`crm/components/KanbanCard.tsx`, casos de teste de `LeadUseCases`),
`crm360/infra/PrismaCrm360Repository.ts`, toda a feature `mesa-tratamento`
(rotas, API, componentes), boa parte de `commercial-intelligence`,
`copiloto-ia`, um agente de IA dedicado (`bitrixGuardian.agent.ts`), um
worker de fila (`lib/queue/bitrixSync.worker.ts`), contratos
(`bitrixWriteback.contract.ts`), e configuração/DI (`shared/di/setup.ts`,
`config/env.ts`).

**O que já é maduro e não pode regredir** (`integrations/bitrix/service/client.ts`):
circuit breaker por conexão, retry com backoff exponencial + jitter,
correlationId por chamada, classificação de erro recuperável (rede/timeout/
429/5xx) vs. definitivo (401/403/payload inválido), revalidação de SSRF a
cada tentativa. Isto é lógica de **resiliência HTTP genérica**, não
específica do Bitrix — foi extraída para `resilient-fetch.ts` deste pacote.

## O desenho

- **`types.ts`** — `CrmRecord` (lead/negócio/contato genérico), `CrmConnectionConfig`
  (com `CrmAuthConfig` como union discriminada — webhook-url para Bitrix,
  api-key ou oauth2 para a maioria dos SaaS modernos), `CrmFieldMapping`
  (substitui o `BITRIX_FIELD_MAP` hardcoded por configuração por conexão),
  `CrmWebhookEvent` (evento já normalizado, nunca o formato nativo do
  provedor tipo `ONCRMLEADUPDATE`).
- **`adapter.ts`** — a interface `CrmAdapter`: `testConnection`,
  `listRecords`, `getRecord`, `upsertRecord`, `updateStage`,
  `listPipelineStages`, `parseWebhookEvent`, `getFieldMappings`. Todo
  provedor implementa isto; nada mais do app deveria conhecer o formato
  nativo de um provedor específico.
- **`resilient-fetch.ts`** — retry+backoff+jitter+circuit-breaker
  generalizado a partir do `client.ts` do Bitrix, reutilizável por
  QUALQUER adapter (a próxima integração não reimplementa isso do zero).

## Plano de migração (em ondas, sem quebrar o Bitrix)

**Fase 1 — agora: interface + adapter Bitrix por cima do código existente.**
Implementar `BitrixCrmAdapter implements CrmAdapter` que **envolve** (não
reescreve) `callBitrix`/`listBitrixLeads`/`getDealStages`/etc. já existentes,
traduzindo o resultado para `CrmRecord`. O schema NÃO muda nesta fase —
`bitrixLeadId` continua existindo; o adapter é só uma nova porta de entrada
para código NOVO que já deveria depender da interface genérica em vez de
importar o serviço Bitrix direto.

**Fase 2 — migrar consumidores, um de cada vez.** Mesa de Tratamento,
`commercial-intelligence`, `bitrixGuardian.agent.ts` etc. passam a chamar
`CrmAdapter` em vez do serviço Bitrix diretamente. Cada módulo migrado é um
PR isolado e revisável — não uma reescrita em massa.

**Fase 3 — só quando um segundo provedor real for integrado.** Generalizar
o schema: `bitrixLeadId`/`bitrixCompanyId`/`bitrixContactId` viram um
`ExternalCrmRecord` (externalId + provider + connectionId) em tabela própria,
e `BitrixConnection`/`BitrixSyncRule`/`BitrixSyncLog` viram `CrmConnection`/
`CrmSyncRule`/`CrmSyncLog` genéricos com `provider` como discriminador. Isto
é uma migration de banco real, não um refactor só de código — deliberadamente
adiada até haver um segundo provedor de verdade para validar o formato
genérico contra um caso real (evita generalizar demais em cima de um único
exemplo).

## Dois adapters implementados — e o que eles corrigiram na interface

Implementar `BitrixCrmAdapter` e `HubSpotCrmAdapter` contra a MESMA
interface, de propósito, antes de considerar o desenho fechado — uma
abstração provada por um único caso concreto tende a ficar enviesada pro
formato desse caso sem ninguém perceber. Três furos reais apareceram só ao
tentar implementar de verdade:

1. **Faltava um parâmetro de tipo de objeto.** O Bitrix trata Lead (lista
   plana de status) e Deal (pipeline/etapa reais) como objetos totalmente
   diferentes; a primeira versão da interface não tinha como expressar isso.
   Adicionado `kind: CrmEntityKind` em `listRecords`/`getRecord`/
   `upsertRecord`/`updateStage`/`listPipelineStages`, mais
   `CrmAdapter.supportedKinds` para uma UI saber se deve oferecer a escolha.
2. **`CrmAuthConfig` sozinho não bastava.** O adapter precisa do `id` da
   conexão (pra popular `CrmRecord.connectionId`) e, para verificar
   assinatura de webhook, de um segredo que não é a mesma credencial usada
   pra CHAMAR a API. Os métodos passaram a receber `CrmConnectionConfig`
   inteiro; só `testConnection` continua recebendo `CrmAuthConfig` puro
   (faz sentido — testar uma conexão acontece ANTES dela ter `id`).
3. **Modelos de auth/paginação realmente divergem.** Bitrix = URL de webhook
   + paginação por offset numérico; HubSpot = OAuth2 Bearer + cursor opaco
   (`after`) + um endpoint de busca separado (`/search`) quando há filtro. A
   interface já suportava os dois sem mudança adicional — sinal de que o
   desenho de `CrmAuthConfig`/`CrmPagination` como union/cursor opaco desde
   o início foi a escolha certa.

**`BitrixCrmAdapter`** (`src/adapters/bitrix.adapter.ts`) — reimplementação
própria via `crm.lead.*`/`crm.deal.*`, **não** um wrapper do código do
Birthub-360 (repositório separado, sem como importar daqui hoje). Suporta
`lead` e `deal`. `listPipelineStages('deal')` usa o pipeline "0" como
aproximação — o Bitrix real exige escolher um `categoryId` primeiro
(`crm.dealcategory.list`), documentado como limitação no próprio arquivo.

**`HubSpotCrmAdapter`** (`src/adapters/hubspot.adapter.ts`) — API v3 via
OAuth2, só `deal` (HubSpot não tem um objeto "Lead" separado no núcleo do
CRM). Verificação de assinatura HMAC do webhook **não está implementada** —
exige o corpo bruto da requisição (não o JSON já parseado) e o client
secret do app HubSpot, nenhum dos dois disponível na forma atual de
`parseWebhookEvent`; documentado como bloqueador explícito no código.

## O que NÃO foi feito nesta rodada

- **Nenhum dos dois adapters foi testado contra a API real** — sem
  credenciais disponíveis neste processo. A forma das chamadas segue a
  documentação pública de cada provedor.
- **Verificação de assinatura de webhook do HubSpot** — ver bloqueador
  acima.
- **Pipedrive, RD Station, Salesforce** — não implementados; a interface
  está desenhada para eles, mas nenhum foi escrito ainda.
- **Nenhuma migration de schema** — de propósito (ver Fase 3 acima).
- **Nenhum código do Birthub-360 foi alterado** — a mudança de direção foi
  recebida nesta sessão como uma decisão de arquitetura a documentar antes
  de tocar em código que já está em produção.
