/**
 * Cliente HTTP mínimo do svix-server self-hosted (sem SDK: nenhuma dependência
 * nova, nenhum §15 de package.json). O JWT admin nunca sai do servidor.
 * Agente 29 Lia — lotes A–D Svix, dados sintéticos, R$ 0.
 */

export interface SvixClientConfig {
  baseUrl: string;
  /** JWT admin gerado com `svix-server jwt generate`; vem do cofre/env. */
  authToken: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface SvixMessageSummary {
  id: string;
  eventType?: string;
  /** ISO 8601 (campo `timestamp` da API). */
  timestamp: string;
}

export interface SvixAttemptSummary {
  id: string;
  /** Enum da API: 0=Success, 1=Pending, 2=Fail, 3=Sending (provar na tag pinada). */
  status: number | string;
}

export class SvixHttpError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`Svix respondeu ${status} em ${path}`);
    this.name = 'SvixHttpError';
  }
}

export function applicationUid(organizationId: string): string {
  return `bh360-org-${organizationId}`;
}

export class SvixClient {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly config: SvixClientConfig) {
    if (!config.baseUrl || !config.authToken) {
      throw new Error('SvixClient exige baseUrl e authToken (fail-closed)');
    }
    this.fetchFn = config.fetchFn ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<T> {
    const res = await this.fetchFn(`${this.config.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.config.authToken}`,
        'content-type': 'application/json',
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new SvixHttpError(res.status, path);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  /** Cria a application da organização se não existir (uid determinístico). */
  async ensureApplication(organizationId: string): Promise<void> {
    const uid = applicationUid(organizationId);
    try {
      await this.request('POST', '/api/v1/app', { name: uid, uid });
    } catch (err) {
      // 409 = já existe; qualquer outro erro sobe para retry da outbox.
      if (!(err instanceof SvixHttpError && err.status === 409)) throw err;
    }
  }

  async createMessage(params: {
    organizationId: string;
    eventId: string;
    eventType: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
  }): Promise<{ id: string }> {
    const uid = applicationUid(params.organizationId);
    return this.request(
      'POST',
      `/api/v1/app/${encodeURIComponent(uid)}/msg`,
      {
        eventId: params.eventId,
        eventType: params.eventType,
        payload: params.payload,
        // Retenção 30/90: nasce com 90; entregues são expurgadas aos 30
        // pelo job de expurgo (ver expungeJob.ts).
        payloadRetentionPeriod: 90,
      },
      { 'idempotency-key': params.idempotencyKey },
    );
  }

  async listEndpoints(organizationId: string): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request('GET', `/api/v1/app/${encodeURIComponent(uid)}/endpoint`);
  }

  async createEndpoint(
    organizationId: string,
    input: { url: string; filterTypes: string[]; description?: string },
  ): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request('POST', `/api/v1/app/${encodeURIComponent(uid)}/endpoint`, {
      url: input.url,
      filterTypes: input.filterTypes,
      description: input.description ?? '',
    });
  }

  async updateEndpoint(
    organizationId: string,
    endpointId: string,
    input: { url?: string; filterTypes?: string[]; description?: string },
  ): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'PATCH',
      `/api/v1/app/${encodeURIComponent(uid)}/endpoint/${encodeURIComponent(endpointId)}`,
      input,
    );
  }

  async deleteEndpoint(organizationId: string, endpointId: string): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'DELETE',
      `/api/v1/app/${encodeURIComponent(uid)}/endpoint/${encodeURIComponent(endpointId)}`,
    );
  }

  async getEndpoint(organizationId: string, endpointId: string): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'GET',
      `/api/v1/app/${encodeURIComponent(uid)}/endpoint/${encodeURIComponent(endpointId)}`,
    );
  }

  async getMessage(organizationId: string, messageId: string): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'GET',
      `/api/v1/app/${encodeURIComponent(uid)}/msg/${encodeURIComponent(messageId)}`,
    );
  }

  async enableEndpoint(organizationId: string, endpointId: string): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'PATCH',
      `/api/v1/app/${encodeURIComponent(uid)}/endpoint/${encodeURIComponent(endpointId)}`,
      { disabled: false },
    );
  }

  async disableEndpoint(organizationId: string, endpointId: string): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'PATCH',
      `/api/v1/app/${encodeURIComponent(uid)}/endpoint/${encodeURIComponent(endpointId)}`,
      { disabled: true },
    );
  }

  /** Rotaciona o segredo de assinatura do endpoint (o antigo segue válido na janela do Svix). */
  async rotateEndpointSecret(
    organizationId: string,
    endpointId: string,
  ): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'POST',
      `/api/v1/app/${encodeURIComponent(uid)}/endpoint/${encodeURIComponent(endpointId)}/secret/rotate`,
      {},
    );
  }

  async listMessages(
    organizationId: string,
    iterator?: string,
  ): Promise<{ data: SvixMessageSummary[]; iterator?: string | null; done?: boolean }> {
    const uid = applicationUid(organizationId);
    const query = iterator
      ? `?limit=250&iterator=${encodeURIComponent(iterator)}`
      : '?limit=250';
    return this.request('GET', `/api/v1/app/${encodeURIComponent(uid)}/msg${query}`);
  }

  /** Percorre todas as páginas de mensagens (teto de segurança de páginas). */
  async listAllMessages(
    organizationId: string,
    maxPages = 40,
  ): Promise<SvixMessageSummary[]> {
    const all: SvixMessageSummary[] = [];
    let iterator: string | undefined;
    for (let page = 0; page < maxPages; page += 1) {
      const result = await this.listMessages(organizationId, iterator);
      all.push(...result.data);
      if (result.done || !result.iterator) break;
      iterator = result.iterator;
    }
    return all;
  }

  async listAttempts(
    organizationId: string,
    messageId: string,
  ): Promise<{ data: SvixAttemptSummary[] }> {
    const uid = applicationUid(organizationId);
    return this.request(
      'GET',
      `/api/v1/app/${encodeURIComponent(uid)}/msg/${encodeURIComponent(messageId)}/attempt`,
    );
  }

  async resendMessage(organizationId: string, messageId: string): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request(
      'POST',
      `/api/v1/app/${encodeURIComponent(uid)}/msg/${encodeURIComponent(messageId)}/resend`,
      {},
    );
  }

  /** Expurga payloads em lote. Presença no OSS pinado é gate do Lote A. */
  async bulkExpunge(organizationId: string, messageIds: string[]): Promise<unknown> {
    const uid = applicationUid(organizationId);
    return this.request('POST', `/api/v1/app/${encodeURIComponent(uid)}/msg/bulk-expunge`, {
      messageIds,
    });
  }
}

/** Config a partir do ambiente; null = Svix desligado (feature dormente). */
export function svixClientFromEnv(env: NodeJS.ProcessEnv = process.env): SvixClient | null {
  const baseUrl = env.SVIX_SERVER_URL?.trim();
  const authToken = env.SVIX_ADMIN_JWT?.trim();
  if (!baseUrl && !authToken) return null;
  if (!baseUrl || !authToken) {
    throw new Error('SVIX_SERVER_URL e SVIX_ADMIN_JWT devem vir juntos (fail-closed)');
  }
  return new SvixClient({ baseUrl: baseUrl.replace(/\/$/, ''), authToken });
}
