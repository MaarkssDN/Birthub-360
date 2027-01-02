import { assertSafeOutboundUrl } from '../security/ssrfGuard.js';
import { isPrivateOrReservedHost } from '../voice-hub/validators/index.js';
import { logger } from '../logger.js';

/**
 * Generic outbound HTTP call for a Studio `tool` node (`node.data.config.method/endpoint/
 * headers/bodyPayload/timeoutMs/retryLimit` — see `docs/patterns/workflow-execution-contract.md`
 * §3). This is deliberately separate from `ToolEngine.ts` (`ToolExecutionEngine`), which scopes
 * *named, pre-registered* LLM function-calling tools to a tenant's `allowedTools`/
 * `grantedPermissions`. A Studio `tool` node instead calls an arbitrary tenant-configured HTTP
 * endpoint directly — the risk to defend against here is SSRF (a tenant pointing the call at
 * internal infrastructure), not tool-registry permission scope.
 *
 * Reuses `isPrivateOrReservedHost` from `src/validators/index.ts` (the same literal-IP allow/deny
 * logic already applied to `callbackUrl` there and, as defense-in-depth, to outbound webhook
 * delivery in `webhook.worker.ts`) instead of re-implementing SSRF defense a third time — see
 * `.agents/handoffs/onda-1/01-para-05-webhook-worker-ssrf-defense-in-depth.md` for the precedent.
 */

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

// A tool call happens synchronously inside a live phone turn (call setup today; see
// workflowRuntimeService.ts for why it cannot yet happen mid-conversation). These bounds keep the
// worst case (max timeout * max attempts) well under a typical telephony webhook response
// deadline instead of trusting whatever a tenant configured in the Studio inspector.
export const DEFAULT_TOOL_TIMEOUT_MS = 4000;
export const MAX_TOOL_TIMEOUT_MS = 6000;
export const DEFAULT_TOOL_RETRY_LIMIT = 0;
export const MAX_TOOL_RETRY_LIMIT = 1;
const MAX_RESPONSE_BODY_CHARS = 4000;
const MAX_REDIRECTS = 3;
const IDEMPOTENT_METHODS = new Set(['GET', 'PUT', 'DELETE']);
const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'x-api-key']);

export interface HttpToolRequest {
  method: string;
  endpoint: string;
  headers?: Record<string, string>;
  bodyPayload?: unknown;
  timeoutMs?: number;
  retryLimit?: number;
}

export type HttpToolFailureReason =
  | 'unsupported_method'
  | 'blocked_url'
  | 'invalid_url'
  | 'timeout'
  | 'network_error'
  | `http_${number}`;

export interface HttpToolResult {
  ok: boolean;
  status?: number;
  body?: string;
  error?: HttpToolFailureReason;
}

/**
 * Same allow/deny policy as `isSafeWebhookUrl` in `webhook.worker.ts`: HTTPS required in
 * production (plain HTTP tolerated outside production for local test receivers), and the host
 * must not resolve, as a literal, to loopback/private/link-local/cloud-metadata space.
 */
export function isSafeToolUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && process.env.NODE_ENV !== 'production')
  ) {
    return false;
  }
  return !isPrivateOrReservedHost(parsed.hostname);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

async function readBodyCapped(response: Response): Promise<string> {
  if (!response.body) {
    const text = await response.text().catch(() => '');
    return text.slice(0, MAX_RESPONSE_BODY_CHARS);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  try {
    while (out.length < MAX_RESPONSE_BODY_CHARS) {
      const { done, value } = await reader.read();
      if (done) break;
      out += decoder.decode(value, { stream: true });
    }
  } catch {
    // Corpo parcial é suficiente para o caminho recuperável do chamador.
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return out.slice(0, MAX_RESPONSE_BODY_CHARS);
}

function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !SENSITIVE_HEADERS.has(name.toLowerCase())),
  );
}

/**
 * Executes one Studio `tool` node's HTTP call. Never throws — every failure mode (blocked URL,
 * unsupported method, timeout, network error, non-2xx response) resolves to `{ ok: false, error }`
 * so a caller can always keep the phone call going on a recoverable path (see
 * `workflowRuntimeService.ts`'s `tool_ok`/`tool_error` variables), never propagate an unhandled
 * exception up into `telephonyService.ts`.
 */
export async function executeHttpTool(request: HttpToolRequest): Promise<HttpToolResult> {
  const method = (request.method || 'GET').trim().toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    return { ok: false, error: 'unsupported_method' };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(request.endpoint);
  } catch {
    return { ok: false, error: 'invalid_url' };
  }
  if (!isSafeToolUrl(parsedUrl.toString())) {
    logger.warn(
      {
        // Never log the full URL/query string here — a tenant-configured endpoint can carry
        // sensitive tokens or contact data in its query string.
        host: parsedUrl.hostname,
      },
      'Workflow tool node refused: target URL is not an allowed public endpoint',
    );
    return { ok: false, error: 'blocked_url' };
  }

  // Validação com DNS (não só host literal): hostname público que resolve para
  // IP privado/reservado é recusado antes de qualquer fetch.
  try {
    await assertSafeOutboundUrl(parsedUrl.toString());
  } catch {
    logger.warn(
      { host: parsedUrl.hostname },
      'Workflow tool node refused: target resolves to a non-public address',
    );
    return { ok: false, error: 'blocked_url' };
  }

  const timeoutMs = clamp(request.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS, 1000, MAX_TOOL_TIMEOUT_MS);
  const retryLimit = clamp(request.retryLimit ?? DEFAULT_TOOL_RETRY_LIMIT, 0, MAX_TOOL_RETRY_LIMIT);
  const idempotent = IDEMPOTENT_METHODS.has(method);

  let lastError: HttpToolFailureReason = 'network_error';
  for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
    // Retry só para método idempotente: repetir POST/PATCH pode duplicar efeito
    // externo (criar pedido, disparar cobrança) sem o tenant saber.
    if (attempt > 0 && !idempotent) break;
    try {
      let url = parsedUrl;
      let currentMethod = method;
      let headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(request.headers ?? {}),
      };
      let body: string | undefined;
      if (method !== 'GET' && method !== 'DELETE' && request.bodyPayload !== undefined) {
        body =
          typeof request.bodyPayload === 'string'
            ? request.bodyPayload
            : JSON.stringify(request.bodyPayload);
      }
      const signal = AbortSignal.timeout(timeoutMs);
      let response: Response | undefined;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        response = await fetch(url.toString(), {
          method: currentMethod,
          headers,
          body: currentMethod === 'GET' || currentMethod === 'DELETE' ? undefined : body,
          redirect: 'manual',
          signal,
        });
        const location = response.headers.get('location');
        if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
        if (hop === MAX_REDIRECTS) break;
        const next = new URL(location, url);
        // Cada salto é revalidado (literal + DNS): redirect não é atalho para SSRF.
        try {
          await assertSafeOutboundUrl(next.toString());
        } catch {
          return { ok: false, error: 'blocked_url' };
        }
        if (next.origin !== url.origin) headers = stripSensitiveHeaders(headers);
        if (
          response.status === 303 ||
          ((response.status === 301 || response.status === 302) && currentMethod === 'POST')
        ) {
          currentMethod = 'GET';
          body = undefined;
        }
        url = next;
        response = undefined;
      }
      if (!response) {
        lastError = 'network_error';
        continue;
      }
      const responseBody = await readBodyCapped(response);
      if (!response.ok) {
        lastError = `http_${response.status}`;
        // 4xx (exceto 429) é erro do pedido: repetir não muda o resultado.
        if (response.status !== 429 && response.status < 500) break;
        continue;
      }
      return { ok: true, status: response.status, body: responseBody };
    } catch (error: unknown) {
      lastError =
        error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'network_error';
    }
  }

  return { ok: false, error: lastError };
}
