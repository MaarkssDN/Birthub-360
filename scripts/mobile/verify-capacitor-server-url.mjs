// FIX-CAPACITOR-2-20261215 — server.url resolvível de verdade, não só bem-formada.
//
// capacitor.config.ts (FIX-CAPACITOR-20261215) já é fail-closed quanto a
// presença/formato/https da CAPACITOR_SERVER_URL. Este script fecha o resíduo:
// uma URL https bem-formada cujo host não resolve DNS (caso registrado de
// app.birthhub360.com.br, NXDOMAIN) ou não responde HTTPS geraria um app que
// abre direto na tela offline. Rodar antes do `cap sync` nos workflows mobile
// faz o build falhar com causa explícita em vez de produzir artefato morto.
//
// Uso: CAPACITOR_SERVER_URL=https://<host> node scripts/mobile/verify-capacitor-server-url.mjs
// Debug local (CAPACITOR_LOCAL_DEBUG=1 + host privado) pula a verificação de
// DNS público, mas ainda exige a URL presente e válida.

import { lookup } from 'node:dns/promises';
import { pathToFileURL } from 'node:url';

export function parseServerUrl(raw) {
  if (!raw || !raw.trim()) {
    throw new Error('CAPACITOR_SERVER_URL ausente: defina a origem https real do backend.');
  }
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error(`CAPACITOR_SERVER_URL inválida: "${raw}" não é uma URL válida.`);
  }
  if (url.username || url.password) {
    throw new Error('CAPACITOR_SERVER_URL não pode conter credenciais embutidas.');
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error(
      'CAPACITOR_SERVER_URL deve ser só a origem (https://host[:porta]), sem path, query ou fragmento.',
    );
  }
  return url;
}

export function isLocalOrPrivateHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * Verifica DNS + resposta HTTPS da origem. `deps` permite injetar
 * lookup/fetch em teste sem rede real.
 */
export async function verifyCapacitorServerUrl(raw, env = {}, deps = {}) {
  const url = parseServerUrl(raw);
  const localDebug = env.CAPACITOR_LOCAL_DEBUG === '1';

  if (url.protocol === 'http:') {
    if (localDebug && isLocalOrPrivateHost(url.hostname)) {
      return { url: url.toString(), skipped: 'debug-local' };
    }
    throw new Error(
      `CAPACITOR_SERVER_URL recusada: "${raw}" é http. Fora de debug local a origem precisa ser https.`,
    );
  }
  if (url.protocol !== 'https:') {
    throw new Error(`CAPACITOR_SERVER_URL recusada: protocolo "${url.protocol}" não é https.`);
  }

  const lookupFn = deps.lookup ?? ((host) => lookup(host));
  try {
    await lookupFn(url.hostname);
  } catch (err) {
    throw new Error(
      `CAPACITOR_SERVER_URL não resolve DNS: host "${url.hostname}" (${err?.code ?? err?.message ?? 'erro de DNS'}). ` +
        'Publique o DNS/HTTPS da origem ou corrija a variável antes de buildar o app mobile.',
    );
  }

  const fetchFn = deps.fetch ?? globalThis.fetch;
  let response;
  try {
    response = await fetchFn(url.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Error(
      `CAPACITOR_SERVER_URL não responde HTTPS: "${url.toString()}" (${err?.cause?.code ?? err?.message ?? 'erro de rede'}).`,
    );
  }
  // Redirect precisa continuar https no MESMO host: allowNavigation do app só
  // libera o host da server.url, então 3xx para outro host (www->app, por
  // exemplo) ou downgrade para http passaria aqui e quebraria no aparelho.
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers?.get?.('location');
    if (location) {
      const target = new URL(location, url);
      if (target.protocol !== 'https:' || target.hostname !== url.hostname) {
        throw new Error(
          `CAPACITOR_SERVER_URL redireciona para fora da origem permitida: "${location}" ` +
            `(HTTP ${response.status}). Aponte a variável direto para o host final https.`,
        );
      }
    }
  }
  // 4xx prova TLS + servidor de pé; 5xx indica origem quebrada e reprova.
  if (response.status >= 500) {
    throw new Error(
      `CAPACITOR_SERVER_URL respondeu HTTP ${response.status}: origem indisponível para o app mobile.`,
    );
  }
  return { url: url.toString(), status: response.status };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  verifyCapacitorServerUrl(process.env.CAPACITOR_SERVER_URL, process.env)
    .then((result) => {
      console.log(
        result.skipped
          ? `CAPACITOR_SERVER_URL ok (debug local, verificação pública pulada): ${result.url}`
          : `CAPACITOR_SERVER_URL ok: ${result.url} (DNS resolve, HTTPS respondeu ${result.status})`,
      );
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
