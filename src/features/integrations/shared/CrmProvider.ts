/**
 * CrmProvider — Interface genérica para provedores de CRM externos.
 * Todos os conectores (HubSpot, Pipedrive, RD Station, Monday) implementam esta interface.
 * O factory getCrmProvider() resolve a instância correta com base no `provider` do ExternalCrmConnection.
 */

export interface NormalizedLead {
  externalId: string;
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  title?: string;
  status?: string;
  amount?: number;
  stageLabel?: string;
  source?: string;
  metadata?: Record<string, unknown>;
}

export interface PushLeadResult {
  externalId: string;
  url?: string;
}

export interface CrmConnectionConfig {
  // OAuth providers
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
  // API Key providers
  apiKey?: string;
  // Portal / domain
  domain?: string;
  // Monday.com board ID or similar provider-specific context
  boardId?: string;
  // Bitrix24: URL do webhook de entrada (credencial; criptografada em repouso)
  webhookUrl?: string;
  pipelineId?: string;
}

export interface CrmProvider {
  readonly providerKey: string;
  readonly displayName: string;
  readonly authType: 'oauth2' | 'api_key';

  /**
   * Pulls a page of leads/deals from the external CRM.
   * @param config Decrypted connection config
   * @param lastImportedAt Checkpoint for incremental sync (null = full import)
   * @param cursor Pagination cursor (provider-specific)
   */
  listLeads(
    config: CrmConnectionConfig,
    lastImportedAt: Date | null,
    cursor?: string,
  ): Promise<{ leads: NormalizedLead[]; nextCursor?: string }>;

  /**
   * Pushes a single lead to the external CRM. Creates or updates.
   * @param config Decrypted connection config
   * @param lead Normalized lead payload
   * @param externalId If provided, attempts an update; otherwise, creates.
   */
  pushLead(
    config: CrmConnectionConfig,
    lead: NormalizedLead,
    externalId?: string,
  ): Promise<PushLeadResult>;

  /**
   * Validates the credentials are still valid (e.g. token not expired).
   */
  /**
   * `false` só quando o provider recusa a credencial (401/403 ou erro de
   * autenticação equivalente). Falha de rede/transporte, timeout, 429 ou
   * 5xx NÃO é credencial inválida: lança `CrmProviderUnavailableError`
   * (mensagem genérica, sem body/segredo/tenant) para o caller responder
   * indisponibilidade em vez de "credenciais inválidas".
   */
  validateConnection(config: CrmConnectionConfig): Promise<boolean>;
}

/** Provider externo indisponível (rede/timeout/429/5xx) durante a validação. */
export class CrmProviderUnavailableError extends Error {
  readonly code = 'CRM_PROVIDER_UNAVAILABLE' as const;
  constructor(
    readonly providerKey: string,
    readonly status?: number,
  ) {
    super(`CRM provider unavailable (${providerKey})`);
    this.name = 'CrmProviderUnavailableError';
  }
}

function providerHttpStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return status;
  // Providers lançam `[Nome] <status> <statusText>: <body>`; só o status é lido,
  // o body nunca é propagado (pode ecoar PII/segredo).
  const message = error instanceof Error ? error.message : '';
  const match = message.match(/\]\s(\d{3})\b/);
  return match ? Number(match[1]) : undefined;
}

/** Recusa de credencial comprovada: 401/403 ou auth equivalente (Monday GraphQL). */
export function isCrmCredentialRejection(error: unknown): boolean {
  const status = providerHttpStatus(error);
  if (status === 401 || status === 403) return true;
  const message = error instanceof Error ? error.message : '';
  return /GraphQL errors:.*(unauthori[sz]ed|authenticat|invalid token|not authenticated)/i.test(
    message,
  );
}

/**
 * Desfecho padrão do catch de `validateConnection`: credencial recusada vira
 * `false`; qualquer outra falha (rede/timeout/429/5xx/desconhecida) vira
 * `CrmProviderUnavailableError` genérico, sem vazar body/segredo/tenant.
 */
export function handleValidateConnectionError(error: unknown, providerKey: string): false {
  if (isCrmCredentialRejection(error)) return false;
  throw new CrmProviderUnavailableError(providerKey, providerHttpStatus(error));
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

const _registry: Map<string, CrmProvider> = new Map();

export function registerCrmProvider(provider: CrmProvider): void {
  _registry.set(provider.providerKey, provider);
}

export function getCrmProvider(providerKey: string): CrmProvider {
  const provider = _registry.get(providerKey);
  if (!provider) {
    throw new Error(
      `[CrmProvider] Provider "${providerKey}" not registered. ` +
        `Known providers: ${[..._registry.keys()].join(', ')}`,
    );
  }
  return provider;
}

export function listCrmProviders(): CrmProvider[] {
  return [..._registry.values()];
}
