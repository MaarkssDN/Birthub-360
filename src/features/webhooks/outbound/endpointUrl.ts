/**
 * Validação do endpoint de destino (Lia 29, 4ª frente) — superconjunto estrito do
 * isPrivateOrReservedHost do voice-hub, para o núcleo outbound não depender de
 * arquivo de outro squad nem ficar mais fraco que ele. Além de loopback/privado/
 * link-local/metadata, recusa: credenciais embutidas na URL (vazam em log e são
 * vetor clássico de confusão de destino), fragmento, sufixos internos
 * (.local/.internal/.home.arpa/.invalid/.test), faixas de documentação/benchmark
 * e IPv6 unspecified/multicast/documentação/v4-mapped em hexadecimal.
 *
 * Continua sendo checagem de literal: hostname público que resolve para IP
 * privado (DNS rebinding) só fecha com egress proxy/allowlist — resíduo declarado.
 */

export interface OutboundEndpointUrlResult {
  ok: boolean;
  normalizedUrl?: string;
  reason?: string;
}

const INTERNAL_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.invalid', '.test'];

function isBlockedIpv4(octets: number[]): boolean {
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // link-local + metadata 169.254.169.254
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF special
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking 198.18.0.0/15
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast/reservado (inclui 240/4 e broadcast)
  return false;
}

function parseIpv4(host: string): number[] | null {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.some((o) => o > 255) ? [0, 0, 0, 0] : octets; // malformado => bloqueia
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (host.length === 0 || host === 'localhost') return true;
  if (INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;

  const ipv4 = parseIpv4(host);
  if (ipv4) return isBlockedIpv4(ipv4);

  if (host.includes(':')) {
    if (host === '::1' || host === '::') return true;
    // v4-mapped: ::ffff:127.0.0.1 (dotted) e ::ffff:7f00:1 (hex)
    const mappedDotted = host.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (mappedDotted) {
      const octets = parseIpv4(mappedDotted[1]);
      return octets ? isBlockedIpv4(octets) : true;
    }
    const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      return isBlockedIpv4([hi >> 8, hi & 0xff, lo >> 8, lo & 0xff]);
    }
    const firstHextet = Number.parseInt(host.split(':')[0] || '0', 16);
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
    if ((firstHextet & 0xff00) === 0xff00) return true; // multicast ff00::/8
    if (host.startsWith('2001:db8:') || host === '2001:db8::') return true; // documentação
    return false;
  }

  // Hostname sem ponto (intranet) não é destino público de webhook.
  return !host.includes('.');
}

export function validateOutboundEndpointUrl(
  value: string,
  options: { allowHttp?: boolean } = {},
): OutboundEndpointUrlResult {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, reason: 'invalid URL' };
  }
  if (parsed.protocol !== 'https:' && !(options.allowHttp && parsed.protocol === 'http:')) {
    return { ok: false, reason: 'only https endpoints are allowed' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'credentials embedded in URL are not allowed' };
  }
  if (parsed.hash) return { ok: false, reason: 'URL fragment is not allowed' };
  if (isBlockedHost(parsed.hostname)) {
    return { ok: false, reason: 'host is private/reserved/internal' };
  }
  return { ok: true, normalizedUrl: parsed.toString() };
}
