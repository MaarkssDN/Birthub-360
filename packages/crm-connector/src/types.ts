// Tipos centrais do conector de CRM — nenhum tipo aqui é específico de um
// provedor (Bitrix, Pipedrive, HubSpot, RD Station, Salesforce, ...). Um
// adapter (adapter.ts) traduz entre estes formatos genéricos e o formato
// nativo de cada provedor; a aplicação nunca deveria importar um tipo
// específico de provedor fora do próprio adapter dele.

/** Identificador de provedor — string aberta de propósito: adicionar um novo
 * provedor não exige mudar este pacote, só escrever um novo `CrmAdapter`. */
export type CrmProviderId = string;

export type CrmEntityKind = 'lead' | 'deal' | 'contact' | 'company';

/**
 * Autenticação varia por provedor — Bitrix usa URL de webhook de entrada
 * (token embutido na própria URL), a maioria dos SaaS modernos usa OAuth2 ou
 * API key. `CrmAdapter` recebe sempre a variante certa para o seu `provider`.
 */
export type CrmAuthConfig =
  | { type: 'webhook-url'; url: string }
  | { type: 'api-key'; apiKey: string }
  | { type: 'oauth2'; accessToken: string; refreshToken?: string; expiresAt?: string };

/**
 * Configuração de UMA conexão de CRM de uma organização. Uma organização pode
 * ter mais de uma conexão do MESMO provedor (ex.: duas marcas, cada uma com
 * seu próprio portal Bitrix) — por isso `id` identifica a conexão, não o par
 * (organização, provedor).
 */
export interface CrmConnectionConfig {
  id: string;
  organizationId: string;
  provider: CrmProviderId;
  label: string;
  auth: CrmAuthConfig;
  /** Segredo para VERIFICAR webhooks recebidos deste CRM — separado de `auth` porque é uma
   * credencial diferente (Bitrix: token do webhook de saída, comparado em tempo constante contra
   * `auth.application_token` de cada evento; outros provedores costumam usar HMAC de um "signing
   * secret" sobre o corpo bruto). Ausente = este provedor/conexão não valida assinatura de webhook. */
  webhookSecret?: string;
  enabled: boolean;
}

/**
 * Lead/negócio/contato no formato genérico que o resto da aplicação consome.
 * `externalId` e `externalRaw` preservam a ponta com o provedor sem vazar o
 * formato nativo dele para fora do adapter — `externalRaw` existe só para
 * depuração/auditoria, nunca para a aplicação ler campos nativos diretamente
 * (isso reintroduziria o acoplamento que este pacote existe para remover).
 */
export interface CrmRecord {
  kind: CrmEntityKind;
  externalId: string;
  provider: CrmProviderId;
  connectionId: string;
  title: string;
  contactName?: string;
  companyName?: string;
  phone?: string;
  email?: string;
  /** Rótulo de etapa/status já resolvido para nome legível (ex.: "Proposta Enviada"), não o
   * código interno do provedor. */
  stageLabel?: string;
  stageId?: string;
  pipelineId?: string;
  sourceId?: string;
  assignedToExternalId?: string;
  createdAt?: string;
  updatedAt?: string;
  /** Campos customizados já traduzidos para um nome semântico (via `CrmFieldMapping`) —
   * nunca o código nativo do provedor (ex.: `UF_CRM_123456` do Bitrix). */
  customFields: Record<string, unknown>;
  /** Payload bruto do provedor — só para depuração/auditoria, ver comentário acima. */
  externalRaw?: unknown;
}

export interface CrmPipelineStage {
  id: string;
  name: string;
  pipelineId?: string;
}

/**
 * Traduz um campo semântico (o que a aplicação entende, ex.: "segmento",
 * "porte") para o código nativo de um provedor (ex.: `UF_CRM_1722000000` no
 * Bitrix, um ID de campo customizado no HubSpot/Pipedrive). Uma lista destas
 * por conexão substitui o antigo `BITRIX_FIELD_MAP` hardcoded — cada
 * provedor (e cada portal/instância dentro do mesmo provedor) tem a sua.
 */
export interface CrmFieldMapping {
  semanticField: string;
  providerField: string;
  direction: 'in' | 'out' | 'both';
}

export type CrmWebhookEventType =
  | 'record.created'
  | 'record.updated'
  | 'record.stage_changed'
  | 'record.deleted';

/**
 * Evento de webhook já normalizado — a aplicação nunca deveria fazer
 * `switch` em cima do formato de evento nativo de um provedor (ex.:
 * `ONCRMLEADUPDATE` do Bitrix); o adapter faz essa tradução em
 * `parseWebhookEvent`.
 */
export interface CrmWebhookEvent {
  provider: CrmProviderId;
  connectionId: string;
  type: CrmWebhookEventType;
  entityKind: CrmEntityKind;
  externalId: string;
  occurredAt: string;
  raw: unknown;
}
