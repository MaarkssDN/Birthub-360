/**
 * Validação fail-closed das origens confiáveis (FIX-AUTH-16).
 *
 * `ALLOWED_ORIGINS` alimenta três consumidores sensíveis: `trustedOrigins` do
 * Better Auth (src/lib/auth.ts), o CORS com `credentials: true`
 * (src/bootstrap/security.ts) e o csrfGuard (src/shared/security/csrfGuard.ts).
 * Antes, cada um fazia o próprio split sem validar formato: wildcard `*`,
 * path, query, credencial embutida (`https://user:pass@host`) ou `http://`
 * público em produção entravam como origem confiável sem nenhum aviso —
 * superfície CSRF/origin-spoofing por erro de configuração.
 *
 * Origem válida = scheme + host + porta opcional, sem path (além de `/`),
 * query, fragment, credencial ou wildcard. Em produção só `https://` (mais a
 * origem exata da extensão Chrome do produto, `chrome-extension://<id>`, que o
 * .env.example e o chrome-extension/README.md documentam como entrada legítima
 * de produção). Fora de produção, `http://` só para loopback/LAN privada —
 * mesmo conjunto que `isLocalDevOrigin` já aceita no CORS/csrfGuard para o
 * dev real (Vite, Capacitor, dispositivo na mesma rede) — e
 * `capacitor://localhost` para o app mobile.
 *
 * Entrada inválida FALHA O BOOT (throw na carga do módulo), não é descartada
 * em silêncio: descartar quebraria login/CORS do frontend real em produção
 * como um mistério em runtime, enquanto falhar no boot torna o erro de
 * configuração óbvio no deploy. É a mesma filosofia fail-fast de
 * `assertAllowedOriginsConfigured` e das validações de produção em env.ts.
 * A mensagem de erro nunca ecoa o valor bruto da entrada (pode conter
 * credencial embutida) — só posição e motivo.
 */

export interface OriginValidationOptions {
  /** Default: `process.env.NODE_ENV === 'production'`. */
  production?: boolean;
}

export type OriginValidation = { ok: true; origin: string } | { ok: false; reason: string };

function isProduction(options?: OriginValidationOptions): boolean {
  return options?.production ?? process.env.NODE_ENV === 'production';
}

/** Loopback/LAN privada — mesmo conjunto de `isLocalDevOrigin` (CORS/csrfGuard). */
function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') {
    return true;
  }
  if (host.startsWith('127.')) return true;
  const parts = host.split('.').map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts as [number, number, number, number];
    return (
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    );
  }
  return false;
}

/**
 * Valida UMA origem configurada e devolve a forma normalizada
 * (scheme + host minúsculo + porta não-default), que é o formato exato do
 * cabeçalho `Origin` que os consumidores comparam.
 */
export function validateOrigin(raw: string, options?: OriginValidationOptions): OriginValidation {
  const value = raw.trim();
  if (!value) return { ok: false, reason: 'entrada vazia' };
  if (value.includes('*')) return { ok: false, reason: 'wildcard não é permitido' };
  // O parser de URL trata `\` como `/` em schemes especiais e ignora
  // espaços/tabs internos: a origem normalizada divergiria do que o operador
  // escreveu. Cabeçalho Origin nunca contém esses caracteres.
  if (/[\s\\]/.test(value)) {
    return { ok: false, reason: 'contém espaço ou barra invertida' };
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: 'não é uma URL válida (esperado scheme://host[:porta])' };
  }

  if (url.username || url.password) {
    return { ok: false, reason: 'credencial embutida na URL não é permitida' };
  }
  if (url.search) return { ok: false, reason: 'query string não é permitida em origem' };
  if (url.hash) return { ok: false, reason: 'fragment não é permitido em origem' };
  if (url.pathname !== '' && url.pathname !== '/') {
    return { ok: false, reason: 'path não é permitido em origem' };
  }
  if (!url.hostname) return { ok: false, reason: 'host ausente' };

  const production = isProduction(options);
  switch (url.protocol) {
    case 'https:':
      return { ok: true, origin: url.origin };
    case 'http:':
      if (production) {
        return { ok: false, reason: 'http:// não é permitido em produção (use https://)' }; // NOSONAR http só é citado na mensagem; produção exige https
      }
      if (!isLocalHostname(url.hostname)) {
        return {
          ok: false,
          reason: 'http:// fora de produção só para localhost/LAN privada (use https://)', // NOSONAR http restrito a localhost/LAN fora de produção
        };
      }
      return { ok: true, origin: url.origin };
    case 'chrome-extension:':
      // Origem exata da extensão do produto (documentada no .env.example).
      // `url.origin` é 'null' para schemes não-especiais: normalizar à mão.
      if (url.port) return { ok: false, reason: 'porta não é permitida em chrome-extension://' };
      if (!/^[a-z0-9]+$/.test(url.hostname)) {
        return { ok: false, reason: 'id de extensão inválido' };
      }
      return { ok: true, origin: `chrome-extension://${url.hostname}` };
    case 'capacitor:':
      if (url.port || url.hostname !== 'localhost') {
        return { ok: false, reason: 'só capacitor://localhost é permitido' };
      }
      return { ok: true, origin: 'capacitor://localhost' };
    default:
      return { ok: false, reason: `scheme ${url.protocol} não é permitido` };
  }
}

/**
 * Parse + validação da lista CSV de `ALLOWED_ORIGINS`. Entrada inválida lança
 * (falha o boot — ver cabeçalho do arquivo) sem ecoar o valor bruto.
 */
export function parseAllowedOrigins(value?: string, options?: OriginValidationOptions): string[] {
  const entries = (value || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const origins: string[] = [];
  const invalid: string[] = [];
  entries.forEach((entry, index) => {
    const result = validateOrigin(entry, options);
    if (result.ok) {
      origins.push(result.origin);
    } else {
      invalid.push(`entrada ${index + 1}: ${result.reason}`);
    }
  });

  if (invalid.length > 0) {
    throw new Error(
      `ALLOWED_ORIGINS inválida (${invalid.join('; ')}). ` +
        'Cada origem deve ser scheme://host[:porta], https:// em produção. ' +
        'Corrija a configuração e reinicie.',
    );
  }

  return Array.from(new Set(origins));
}

type AppUrlParse = { ok: true; url: URL } | { ok: false; reason: string };

/**
 * Parse de uma URL da própria aplicação (BETTER_AUTH_URL/PUBLIC_BASE_URL):
 * mesmo rigor de formato de `validateOrigin` (sem credencial, wildcard, query
 * ou fragment), mas path é aceito — a baseURL pode ter prefixo de path.
 */
function parseAppUrl(value: string): AppUrlParse {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('*') || /[\s\\]/.test(trimmed)) {
    return { ok: false, reason: 'formato inválido (esperado https://host[:porta])' };
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'não é uma URL válida (esperado https://host[:porta])' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, reason: `scheme ${url.protocol} não é permitido` };
  }
  if (url.username || url.password) {
    return { ok: false, reason: 'credencial embutida na URL não é permitida' };
  }
  if (url.search) return { ok: false, reason: 'query string não é permitida' };
  if (url.hash) return { ok: false, reason: 'fragment não é permitido' };
  if (!url.hostname) return { ok: false, reason: 'host ausente' };
  return { ok: true, url };
}

/**
 * FIX-AUTH-17: em produção, a URL da própria aplicação configurada
 * (BETTER_AUTH_URL/PUBLIC_BASE_URL) precisa ser https:// — sem exceção para
 * loopback/LAN: o .env.example só documenta http://localhost em
 * desenvolvimento e os docs de deploy (docs/deploy/producao.md, render.md,
 * AWS_HTTPS_SETUP.md) fixam https:// em produção. Uma origem http em produção
 * entraria em `trustedOrigins`/callbacks/webhooks sem TLS. Devolve a violação
 * nomeando a variável, sem ecoar o valor bruto, ou `null` quando válida,
 * ausente/vazia ou fora de produção (dev/test inalterados). Quem chama
 * (src/config/env.ts) falha o boot no padrão fail-fast existente.
 */
export function productionHttpsUrlViolation(
  variableName: 'BETTER_AUTH_URL' | 'PUBLIC_BASE_URL',
  value: string | undefined,
  options?: OriginValidationOptions,
): string | null {
  if (!isProduction(options) || !value?.trim()) return null;
  const parsed = parseAppUrl(value);
  if (!parsed.ok) return `${variableName} inválida em produção: ${parsed.reason}`;
  if (parsed.url.protocol !== 'https:') {
    return `${variableName} deve usar https:// em produção (http:// não é permitido)`;
  }
  return null;
}

/**
 * Origem confiável derivada de BETTER_AUTH_URL: só a origem entra em
 * `trustedOrigins` (path de prefixo descartado). FIX-AUTH-17: http em
 * produção é rejeitado também aqui (defesa em profundidade além da trava de
 * boot em env.ts). Valor inválido lança, sem ecoar o valor bruto.
 */
export function trustedOriginFromUrl(value: string, options?: OriginValidationOptions): string {
  const parsed = parseAppUrl(value);
  if (!parsed.ok) {
    throw new Error(
      `BETTER_AUTH_URL inválida: ${parsed.reason}. Corrija a configuração e reinicie.`,
    );
  }
  if (isProduction(options) && parsed.url.protocol !== 'https:') {
    throw new Error(
      'BETTER_AUTH_URL inválida: deve usar https:// em produção (http:// não é permitido). ' +
        'Corrija a configuração e reinicie.',
    );
  }
  return parsed.url.origin;
}

export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return true;
  return allowedOrigins.includes(origin.replace(/\/$/, ''));
}
