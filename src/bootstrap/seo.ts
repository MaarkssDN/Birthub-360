import type { Express, RequestHandler } from 'express';
import { env } from '../config/env.js';

/**
 * Rotas públicas canônicas expostas para indexação. Variantes da landing
 * (`/welcome`, `/landing-new`) e fluxos transacionais ficam fora do sitemap
 * para não competir com a raiz nem publicar superfícies autenticadas.
 */
export const SITEMAP_PATHS = ['/', '/privacy', '/terms'] as const;

const ROBOTS_DISALLOW_PATHS = [
  '/api/',
  '/webhook/',
  '/app/',
  '/hub',
  '/setup',
  '/social-selling',
  '/design-lab/',
  '/tools/',
  '/login',
  '/reset-password',
  '/book/',
  '/privacidade/dsr/',
  '/select-brand',
  '/welcome',
  '/landing-new',
] as const;

function httpOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a origem pública sem inventar domínio: `PUBLIC_BASE_URL`, quando
 * configurada pelo operador, é a fonte canônica; sem ela, usa o protocolo e
 * o Host da própria requisição (o sitemap exige URLs absolutas).
 */
export function resolvePublicOrigin(input: {
  configuredBaseUrl?: string;
  protocol: string;
  host?: string;
}): string | null {
  if (input.configuredBaseUrl) {
    const configured = httpOrigin(input.configuredBaseUrl);
    if (configured) return configured;
  }

  if (!input.host || (input.protocol !== 'http' && input.protocol !== 'https')) return null;
  const origin = httpOrigin(`${input.protocol}://${input.host}`);
  // Rejeita Host com credenciais/caminho disfarçados: a origem reconstruída
  // precisa corresponder exatamente ao Host recebido.
  return origin && new URL(origin).host === input.host ? origin : null;
}

export function buildRobotsTxt(origin: string | null): string {
  const lines = [
    'User-agent: *',
    'Allow: /',
    ...ROBOTS_DISALLOW_PATHS.map((path) => `Disallow: ${path}`),
  ];
  if (origin) lines.push('', `Sitemap: ${origin}/sitemap.xml`);
  return `${lines.join('\n')}\n`;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildSitemapXml(origin: string): string {
  const urls = SITEMAP_PATHS.map(
    (path) => `  <url>\n    <loc>${escapeXml(`${origin}${path}`)}</loc>\n  </url>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/**
 * Monta `/robots.txt` e `/sitemap.xml` antes do static/Vite e do fallback da
 * SPA — sem isso, o crawler receberia `index.html` nos dois caminhos.
 */
export function mountSeoRoutes(app: Express, limiter: RequestHandler): void {
  const originFor = (req: Parameters<RequestHandler>[0]) =>
    resolvePublicOrigin({
      configuredBaseUrl: env.PUBLIC_BASE_URL,
      protocol: req.protocol,
      host: req.get('host'),
    });

  app.get('/robots.txt', limiter, (req, res) => {
    res
      .type('text/plain; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=3600')
      .send(buildRobotsTxt(originFor(req)));
  });

  app.get('/sitemap.xml', limiter, (req, res) => {
    const origin = originFor(req);
    if (!origin) {
      res.status(400).type('text/plain; charset=utf-8').send('Host inválido.');
      return;
    }
    res
      .type('application/xml; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=3600')
      .send(buildSitemapXml(origin));
  });
}
