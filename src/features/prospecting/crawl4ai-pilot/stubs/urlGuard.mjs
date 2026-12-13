/**
 * Stub do urlGuard SÓ para o harness local do piloto Crawl4AI.
 *
 * Não é o guard de produção e nunca deve ser importado fora do runner:
 * - allowlist fechada: só `empresa.exemplo.test` (mapeado para o servidor
 *   loopback do harness via PILOT_FIXTURE_PORT);
 * - `rebinding.exemplo.test` simula hostname que resolve para IP privado:
 *   bloqueado antes de qualquer fetch, como o guard forte faria;
 * - redirect para host diferente do original falha fechado (mesma semântica
 *   documentada do safeFetch real: mismatch de host não abre conexão nova).
 */

const ALLOWED_HOST = 'empresa.exemplo.test';

export async function assertSafeExternalUrl(targetUrl) {
  const url = new URL(targetUrl);
  if (url.protocol !== 'https:' || url.hostname !== ALLOWED_HOST) {
    throw new Error(`[piloto] URL fora da allowlist sintética: ${url.hostname}`);
  }
}

function toLoopback(url) {
  const port = process.env.PILOT_FIXTURE_PORT;
  if (!port) throw new Error('[piloto] PILOT_FIXTURE_PORT não definido');
  return `http://127.0.0.1:${port}${url.pathname}${url.search}`;
}

export async function safeFetch(targetUrl, options = {}) {
  let current = new URL(targetUrl);
  for (let hop = 0; hop <= 3; hop++) {
    const response = await fetch(toLoopback(current), { ...options, redirect: 'manual' });
    if (response.status < 300 || response.status >= 400) return response;
    const location = response.headers.get('location');
    if (!location) return response;
    const next = new URL(location, current);
    if (next.hostname !== current.hostname) {
      throw new Error(`[piloto] redirect para host diferente bloqueado: ${next.hostname}`);
    }
    current = next;
  }
  throw new Error('[piloto] redirects demais');
}
