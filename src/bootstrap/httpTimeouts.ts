import type { Server } from 'node:http';

/**
 * Timeouts HTTP do servidor (resíduo AUDIT-PERF-RESILIENCIA-20261215:
 * nenhum requestTimeout/headersTimeout/keepAliveTimeout era configurado —
 * valiam os defaults implícitos do Node, sem orçamento explícito nem
 * ajuste por ambiente).
 *
 * Semântica (Node >= 18): headersTimeout limita o recebimento dos headers,
 * requestTimeout limita o recebimento da requisição inteira do cliente
 * (não corta resposta em streaming/SSE já iniciada) e keepAliveTimeout é a
 * ociosidade da conexão persistente entre requisições.
 */
export interface HttpTimeouts {
  headersTimeoutMs: number;
  requestTimeoutMs: number;
  keepAliveTimeoutMs: number;
}

function parseClampedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function resolveHttpTimeouts(env: NodeJS.ProcessEnv = process.env): HttpTimeouts {
  const requestTimeoutMs = parseClampedInt(env.HTTP_REQUEST_TIMEOUT_MS, 180_000, 30_000, 600_000);
  return {
    // Headers nunca podem ter orçamento maior que a requisição inteira.
    headersTimeoutMs: Math.min(
      parseClampedInt(env.HTTP_HEADERS_TIMEOUT_MS, 60_000, 5_000, 120_000),
      requestTimeoutMs,
    ),
    requestTimeoutMs,
    keepAliveTimeoutMs: parseClampedInt(env.HTTP_KEEP_ALIVE_TIMEOUT_MS, 5_000, 1_000, 120_000),
  };
}

export function applyHttpTimeouts(
  server: Server,
  env: NodeJS.ProcessEnv = process.env,
): HttpTimeouts {
  const timeouts = resolveHttpTimeouts(env);
  server.headersTimeout = timeouts.headersTimeoutMs;
  server.requestTimeout = timeouts.requestTimeoutMs;
  server.keepAliveTimeout = timeouts.keepAliveTimeoutMs;
  return timeouts;
}
