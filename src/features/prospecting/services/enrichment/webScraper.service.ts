/**
 * Web Scraper & Signals Service (Crawlee + Cheerio + Playwright fallback)
 *
 * Executa rastreamento controlado de websites corporativos:
 * 1. Crawler leve HTTP para extrair metadados, links e contatos corporativos.
 * 2. Playwright sob demanda quando a página exigir renderização JS/SPA avançada.
 * 3. Proteção estrita contra SSRF, rate limiting e sanitização anti-prompt injection.
 */

import { logger } from '../../../../lib/logger.js';
import { assertSafeExternalUrl, safeFetch } from '../../../../shared/security/urlGuard.js';
import { DomainRateLimiter } from './domainRateLimiter.js';

const sharedDomainRateLimiter = new DomainRateLimiter();

/**
 * Reduz uma URL ao host para uso em logs: sem credenciais, path/query (podem conter PII/tokens) e
 * sem caracteres de controle (log injection, CWE-117). URL inválida vira marcador fixo.
 */
function hostForLog(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/[^\w.-]/g, '_');
  } catch {
    return 'invalid-url';
  }
}

/**
 * Confere se um href aponta para um dos hosts dados, com path sob um dos prefixos.
 * Resolve URLs sem esquema (`linkedin.com/...`, `//linkedin.com/...`) e rejeita
 * esquemas não-http(s). Comparação por host exato/subdomínio + prefixo de path
 * sobre a URL já parseada — nunca substring do href cru (CodeQL
 * js/incomplete-url-substring-sanitization: `includes('linkedin.com/company')`
 * aceitaria `https://evil.com/?linkedin.com/company` ou `https://linkedin.com.evil.com/`).
 */
export function isSocialLink(href: string, hosts: string[], pathPrefixes: string[]): boolean {
  const trimmed = href.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  let candidate = trimmed;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate.replace(/^\/+/, '')}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const host = url.hostname.toLowerCase();
  if (!hosts.some((h) => host === h || host.endsWith(`.${h}`))) return false;
  const path = url.pathname.toLowerCase();
  return pathPrefixes.some((p) => path.startsWith(p));
}

/**
 * Normaliza link social para a forma canônica comparável/deduplicável:
 * https, host sem www./m., path em caixa baixa sem barra final, sem query
 * de tracking nem fragmento. Exceção: facebook.com/profile.php mantém o
 * `id`, que é a identidade do perfil. Retorna undefined para href inválido
 * ou não-http(s). Nunca busca o destino.
 */
export function normalizeSocialLink(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const trimmed = href.trim();
  if (!trimmed || /\s/.test(trimmed)) return undefined;
  let candidate = trimmed;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate.replace(/^\/+/, '')}`;
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const path = url.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const keepId =
    host === 'facebook.com' && path === '/profile.php' ? url.searchParams.get('id') : null;
  return `https://${host}${path}${keepId ? `?id=${encodeURIComponent(keepId)}` : ''}`;
}


/**
 * Links sociais da página: hrefs têm precedência, sameAs do JSON-LD
 * preenche o canal que falta. Compartilhado pelos caminhos HTTP e
 * Playwright para os dois devolverem o mesmo sinal.
 */
export function extractSocialLinks(
  html: string,
  sameAs: string[] = [],
): ScrapedWebSignals['socialLinks'] {
  const links: string[] = [];
  for (const match of html.matchAll(/<a[^>]*href=["']([^"']+)["']/gi)) {
    if (match[1]) links.push(match[1]);
  }
  const pick = (hosts: string[], prefixes: string[]) =>
    normalizeSocialLink(
      links.find((l) => isSocialLink(l, hosts, prefixes)) ??
        sameAs.find((u) => isSocialLink(u, hosts, prefixes)),
    );
  return {
    linkedin: pick(['linkedin.com'], ['/company/', '/in/']),
    instagram: pick(['instagram.com'], ['/']),
    facebook: pick(['facebook.com'], ['/']),
    twitter: pick(['twitter.com', 'x.com'], ['/']),
  };
}

/**
 * Descobre a página de contato do próprio site a partir dos links da
 * página atual — próximo passo quando a home não publica contato. Só
 * aceita mesmo host, http(s), path de contato conhecido; nunca segue para
 * terceiro nem busca a página aqui (a busca passa pelo guard/robots/rate
 * limit do scrapeWebsite na fiação).
 */
export function findContactPageUrl(html: string, baseUrl: string): string | null {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return null;
  }
  const contactPath =
    /\/(contato|fale-conosco|fale_conosco|contact|contact-us|atendimento|suporte)(\/|$)/i;
  for (const match of html.matchAll(/<a[^>]*href=["']([^"']+)["']/gi)) {
    let url: URL;
    try {
      url = new URL(match[1], base);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    if (url.hostname.toLowerCase() !== base.hostname.toLowerCase()) continue;
    if (!contactPath.test(url.pathname)) continue;
    if (url.pathname === base.pathname) continue;
    url.hash = '';
    return url.toString();
  }
  return null;
}

/**
 * Extrai e-mails de hrefs `mailto:` do HTML. O snippet sanitizado perde os
 * hrefs (tags removidas), então e-mail publicado só como link de contato —
 * padrão comum em página corporativa — era invisível para extractContacts
 * (achado F02 da matriz do piloto Crawl4AI, missão 51). Valida formato e
 * descarta parâmetros (`?subject=`), sem buscar destino nenhum.
 */
export function extractMailtoEmails(html: string): string[] {
  const emails: string[] = [];
  for (const match of html.matchAll(/href=["']mailto:([^"'?]+)(?:\?[^"']*)?["']/gi)) {
    let candidate = match[1].trim();
    try {
      candidate = decodeURIComponent(candidate);
    } catch {
      continue;
    }
    if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(candidate)) {
      emails.push(candidate.toLowerCase());
    }
  }
  return [...new Set(emails)];
}

/**
 * Extrai telefones de hrefs `tel:` do HTML — mesmo buraco do mailto: o
 * snippet sanitizado perde o href e o número publicado só como link
 * "Ligar agora" some. Normaliza para o formato brasileiro com DDD;
 * descarta o que não tiver 10/11 dígitos válidos.
 */
function formatBrPhone(rawDigits: string): string | null {
  let digits = rawDigits.replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length > 11) digits = digits.slice(2);
  if (digits.length !== 10 && digits.length !== 11) return null;
  const ddd = digits.slice(0, 2);
  const rest = digits.slice(2);
  return rest.length === 9
    ? `(${ddd}) ${rest.slice(0, 5)}-${rest.slice(5)}`
    : `(${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
}

export function extractTelPhones(html: string): string[] {
  const phones: string[] = [];
  for (const match of html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    const formatted = formatBrPhone(match[1]);
    if (formatted) phones.push(formatted);
  }
  return [...new Set(phones)];
}

/**
 * Extrai telefones de links de WhatsApp (`wa.me/<numero>` e
 * `api.whatsapp.com/send?phone=<numero>`) — canal de contato dominante em
 * página corporativa brasileira e invisível no snippet sanitizado.
 * Só lê o número do href; nunca abre o link nem envia mensagem.
 */
export function extractWhatsAppPhones(html: string): string[] {
  const phones: string[] = [];
  const patterns = [
    /href=["']https?:\/\/(?:www\.)?wa\.me\/(\+?[\d\s()-]+)(?:\?[^"']*)?["']/gi,
    /href=["']https?:\/\/api\.whatsapp\.com\/send\?[^"']*phone=(\+?[\d\s()-]+)/gi,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) {
      const formatted = formatBrPhone(match[1]);
      if (formatted) phones.push(formatted);
    }
  }
  return [...new Set(phones)];
}

/**
 * Extrai e-mail/telefone de JSON-LD (schema.org LocalBusiness/Organization)
 * embutido na página — dado estruturado que o próprio site publica para
 * buscadores e que o snippet sanitizado descarta junto com os scripts.
 * Parse defensivo: JSON inválido é ignorado, profundidade e itens limitados,
 * conteúdo tratado só como dado.
 */
export function extractJsonLdContacts(html: string): {
  emails: string[];
  phones: string[];
  /** CNPJs válidos (DV conferido) publicados na página, só dígitos. */
  cnpjs?: string[];
  sameAs: string[];
} {
  const emails: string[] = [];
  const phones: string[] = [];
  const sameAs: string[] = [];
  const visit = (node: unknown, depth: number): void => {
    if (depth > 6 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 50)) visit(item, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    for (const [key, value] of Object.entries(record)) {
      const lower = key.toLowerCase();
      if (lower === 'email' && typeof value === 'string') {
        const candidate = value.replace(/^mailto:/i, '').trim().toLowerCase();
        if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(candidate)) emails.push(candidate);
      } else if (lower === 'telephone' && typeof value === 'string') {
        const formatted = formatBrPhone(value);
        if (formatted) phones.push(formatted);
      } else if (lower === 'sameas') {
        const urls = Array.isArray(value) ? value : [value];
        for (const url of urls.slice(0, 20)) {
          if (typeof url === 'string') sameAs.push(url.trim());
        }
      } else {
        visit(value, depth + 1);
      }
    }
  };
  for (const match of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      visit(JSON.parse(match[1].trim()), 0);
    } catch {
      // JSON-LD malformado é comum; ignora o bloco.
    }
  }
  return {
    emails: [...new Set(emails)],
    phones: [...new Set(phones)],
    sameAs: [...new Set(sameAs)],
  };
}

/**
 * Extrai e-mails ofuscados no texto visível — "contato [at] empresa [dot]
 * com [dot] br", "contato(at)empresa.com.br", "contato arroba empresa ponto
 * com ponto br" — padrão anti-spam comum em página corporativa brasileira
 * que o regex de e-mail comum não enxerga. Conservador: exige marcador de
 * arroba explícito e domínio com ponto/TLD, para não inventar contato a
 * partir de prosa.
 */
export function extractObfuscatedEmails(text: string): string[] {
  const normalized = text
    .replace(/\s*[\[(]\s*(?:at|arroba)\s*[\])]\s*/gi, '@')
    .replace(/\s+arroba\s+/gi, '@')
    .replace(/\s*[\[(]\s*(?:dot|ponto)\s*[\])]\s*/gi, '.')
    .replace(/\s+ponto\s+(?=[a-z]{2,}\b)/gi, '.');
  const emails: string[] = [];
  for (const match of normalized.matchAll(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/g)) {
    const candidate = match[0].toLowerCase().replace(/\.+$/, '');
    if (/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(candidate)) {
      emails.push(candidate);
    }
  }
  return [...new Set(emails)];
}

/**
 * Extrai CNPJs publicados no texto (rodapé corporativo brasileiro) com
 * dígito verificador conferido — número de 14 dígitos qualquer não vira
 * sinal. Retorna só dígitos, deduplicado. CNPJ é dado cadastral público da
 * empresa e chave de dedupe/enriquecimento; exibição como contato segue a
 * revisão de privacidade própria.
 */
export function extractCnpjs(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{14}\b/g)) {
    const digits = match[0].replace(/\D/g, '');
    if (/^(\d)\1{13}$/.test(digits)) continue;
    const dv = (base: string, weights: number[]) => {
      const sum = weights.reduce((acc, w, i) => acc + Number(base[i]) * w, 0);
      const rest = sum % 11;
      return rest < 2 ? 0 : 11 - rest;
    };
    const first = dv(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const second = dv(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    if (first === Number(digits[12]) && second === Number(digits[13])) found.push(digits);
  }
  return [...new Set(found)].slice(0, 5);
}

/**
 * Mescla e-mails de todas as fontes (texto, mailto, JSON-LD) com
 * normalização e dedupe: caixa baixa, sem espaços, duplicado por caixa
 * removido. Descarta placeholders óbvios de template (example.*, teste@,
 * seuemail@) e caixas sem leitura humana (noreply/no-reply) — sinal de
 * prospecção precisa ser contato acionável, precisão acima de volume.
 * Não remove pontos nem +tag: isso é regra de provedor específico e
 * fundiria caixas distintas em domínio corporativo.
 */
export function mergeEmails(...sources: string[][]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const source of sources) {
    for (const raw of source) {
      const email = raw.trim().toLowerCase();
      if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) continue;
      const [local, domain] = email.split('@');
      if (/^(example|exemplo|teste|test|seuemail|seu-email|email|nome|usuario|user)$/.test(local)) continue;
      if (/^(example\.(com|org|net)|exemplo\.com(\.br)?|dominio\.com(\.br)?|domain\.com|seusite\.com(\.br)?)$/.test(domain)) continue;
      if (/^(noreply|no-reply|naoresponda|nao-responda)$/.test(local)) continue;
      if (seen.has(email)) continue;
      seen.add(email);
      merged.push(email);
    }
  }
  return merged.slice(0, 5);
}

/** Mescla telefones do texto e de hrefs tel:, deduplicando por dígitos. */
export function mergePhones(textPhones: string[], telPhones: string[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const phone of [...textPhones, ...telPhones]) {
    const key = phone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(phone);
  }
  return merged.slice(0, 5);
}

/**
 * Decide, a partir do robots.txt, se o path pode ser buscado pelo nosso UA.
 * Regras simplificadas do RFC 9309: grupo específico do UA vence o `*`;
 * entre Allow/Disallow que casam, vence o padrão mais longo (empate: Allow).
 * Sem grupo aplicável ou sem regra que case, permitido. `*` no padrão casa
 * qualquer sequência e `$` ancora o fim.
 */
interface RobotsGroup {
  agents: string[];
  rules: Array<{ allow: boolean; pattern: string }>;
  crawlDelaySeconds: number | null;
}

function parseRobotsGroup(robotsTxt: string, userAgent: string): RobotsGroup | null {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    const sep = line.indexOf(':');
    if (sep === -1) continue;
    const field = line.slice(0, sep).trim().toLowerCase();
    const value = line.slice(sep + 1).trim();
    if (field === 'user-agent') {
      if (!current || current.rules.length > 0 || current.crawlDelaySeconds !== null) {
        current = { agents: [], rules: [], crawlDelaySeconds: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if ((field === 'disallow' || field === 'allow') && current && value) {
      current.rules.push({ allow: field === 'allow', pattern: value });
    } else if (field === 'crawl-delay' && current) {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) current.crawlDelaySeconds = seconds;
    }
  }
  const ua = userAgent.toLowerCase();
  return (
    groups.find((g) => g.agents.some((a) => a !== '*' && ua.includes(a))) ??
    groups.find((g) => g.agents.includes('*')) ??
    null
  );
}

export function isRobotsAllowed(robotsTxt: string, userAgent: string, path: string): boolean {
  const group = parseRobotsGroup(robotsTxt, userAgent);
  if (!group) return true;
  let best: { allow: boolean; length: number } | null = null;
  for (const rule of group.rules) {
    const anchored = rule.pattern.endsWith('$');
    const pattern = anchored ? rule.pattern.slice(0, -1) : rule.pattern;
    const regex = new RegExp(
      `^${pattern.split('*').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}${anchored ? '$' : ''}`,
    );
    if (regex.test(path) && (!best || pattern.length > best.length || (pattern.length === best.length && rule.allow))) {
      best = { allow: rule.allow, length: pattern.length };
    }
  }
  return best ? best.allow : true;
}

/**
 * Crawl-delay (segundos) do grupo aplicável do robots.txt, ou null.
 * O rate limiter usa como piso maior de espaçamento entre requisições.
 */
export function parseRobotsCrawlDelay(robotsTxt: string, userAgent: string): number | null {
  return parseRobotsGroup(robotsTxt, userAgent)?.crawlDelaySeconds ?? null;
}

/**
 * Heurística SPA (achado F03 da missão 51): o HTTP "sucede" mas o conteúdo
 * só existe depois do JavaScript — sem e-mails, sem redes, texto visível
 * curto e marcadores de app (root/app/__next ou muitos scripts). Nesse caso
 * vale tentar o renderizador; página estática vazia de verdade (texto longo
 * sem sinais, F12) não dispara browser à toa.
 */
export function shouldTryBrowserRender(
  html: string,
  extracted: { emails: string[]; socialCount: number; snippet: string },
): boolean {
  if (extracted.emails.length > 0) return false;
  if (extracted.snippet.trim().length >= 200) return false;
  const scriptCount = (html.match(/<script[\s>]/gi) ?? []).length;
  const hasAppRoot = /id=["'](root|app|__next|__nuxt)["']/i.test(html);
  // Raiz de app é sinal forte mesmo se um link social vazou do HTML cru;
  // só scripts, sem raiz, exige também ausência de redes para não gastar
  // browser em página estática curta.
  return hasAppRoot || (scriptCount >= 3 && extracted.socialCount === 0);
}

/**
 * Remove blocos <script>/<style>/<iframe>/<svg>/<nav>/<footer> (com conteúdo) e
 * todas as demais tags, devolvendo só texto — sem regex sobre HTML (CodeQL
 * js/bad-html-filtering-regexp: regex não é parser — um `>` dentro de atributo ou
 * uma tag malformada furava o filtro). Scanner com estado: dentro de tag, aspas
 * protegem `>`; blocos perigosos são pulados até a tag de fechamento correspondente
 * (sem fechamento, o resto é descartado — fail-closed).
 */
export function stripHtmlToText(rawHtml: string): string {
  const BLOCK_TAGS = new Set(['script', 'style', 'iframe', 'svg', 'nav', 'footer']);
  const out: string[] = [];
  const n = rawHtml.length;
  const isTagChar = (ch: string): boolean =>
    (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9');
  // Avança `i` até depois do '>' que fecha a tag que começa em `start` (aspas protegem '>').
  const skipTag = (start: number): number => {
    let j = start + 1;
    let quote: string | null = null;
    while (j < n) {
      const ch = rawHtml[j];
      if (quote !== null) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        return j + 1;
      }
      j++;
    }
    return n;
  };
  // Nome da tag que começa em `start` ('<' já localizado), em minúsculas, sem '/' inicial.
  const tagNameAt = (start: number): string => {
    let j = start + 1;
    if (rawHtml[j] === '/') j++;
    const nameStart = j;
    while (j < n && isTagChar(rawHtml[j])) j++;
    return rawHtml.slice(nameStart, j).toLowerCase();
  };
  let i = 0;
  while (i < n) {
    const lt = rawHtml.indexOf('<', i);
    if (lt === -1) {
      out.push(rawHtml.slice(i));
      break;
    }
    out.push(rawHtml.slice(i, lt));
    // Comentários e declarações (<!-- ... -->, <!DOCTYPE>, <?xml ?>) NÃO têm sintaxe de
    // atributo: uma aspa solta ("it's") não pode abrir "string" e engolir o resto da página.
    if (rawHtml[lt + 1] === '!' || rawHtml[lt + 1] === '?') {
      const isComment = rawHtml.startsWith('<!--', lt);
      const endMarker = isComment ? '-->' : '>';
      const end = rawHtml.indexOf(endMarker, isComment ? lt + 4 : lt + 1);
      out.push(' ');
      i = end === -1 ? n : end + endMarker.length; // sem fechamento: descarta o resto (fail-closed)
      continue;
    }
    const name = tagNameAt(lt);
    const isClose = rawHtml[lt + 1] === '/';
    if (!isClose && BLOCK_TAGS.has(name)) {
      // Pula o bloco inteiro até a tag de fechamento correspondente.
      const closeTag = `</${name}`;
      let k = skipTag(lt);
      while (k < n) {
        const next = rawHtml.indexOf('<', k);
        if (next === -1) {
          k = n;
          break;
        }
        if (rawHtml.slice(next, next + closeTag.length).toLowerCase() === closeTag) {
          k = skipTag(next);
          break;
        }
        k = next + 1;
      }
      out.push(' ');
      i = k;
    } else {
      out.push(' ');
      i = skipTag(lt);
    }
  }
  return out.join('');
}
const SCRAPE_HTTP_TIMEOUT_MS = 8_000;
/** Timeout de navegação do fallback Playwright (ms) — já existia inline em page.goto. */
const SCRAPE_BROWSER_TIMEOUT_MS = 12_000;
/**
 * Teto de corpo da resposta HTML aceita pelo crawler. Páginas corporativas raramente passam de
 * ~1 MB; acima disso é sinal de endpoint hostil/stream infinito. Aplicado sobre o corpo já
 * materializado por `safeFetch` (ver limitação documentada no handoff de resolução — cap ideal
 * seria streaming dentro do urlGuard, propriedade do Agente 01).
 */
const MAX_SCRAPE_BODY_BYTES = 2 * 1024 * 1024;

/** Esquemas que não fazem sentido bloquear na interceptação do Playwright (não abrem rede). */
const PLAYWRIGHT_PASSIVE_SCHEMES = new Set(['data:', 'blob:', 'about:']);

export interface ScrapedWebSignals {
  url: string;
  title: string;
  description?: string;
  emails: string[];
  phones: string[];
  socialLinks: {
    linkedin?: string;
    instagram?: string;
    facebook?: string;
    twitter?: string;
  };
  openGraph: Record<string, string>;
  sanitizedTextSnippet: string;
  source: 'cheerio_http' | 'playwright_browser';
  /** true quando o robots.txt do site proibiu o path e nada foi buscado. */
  blockedByRobots?: boolean;
}

export class WebScraperService {
  private static instance: WebScraperService;

  public static getInstance(): WebScraperService {
    if (!WebScraperService.instance) {
      WebScraperService.instance = new WebScraperService();
    }
    return WebScraperService.instance;
  }

  /**
   * Valida URL contra SSRF (bloqueia IPs privados, localhost, link-local e schemes não http/https).
   */
  public isSafeUrl(targetUrl: string): boolean {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false;
      }
      const hostname = parsed.hostname.toLowerCase();
      if (
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname === '::1' ||
        hostname.startsWith('192.168.') ||
        hostname.startsWith('10.') ||
        hostname.endsWith('.local') ||
        hostname.endsWith('.internal')
      ) {
        return false;
      }
      // Bloqueia faixa privada 172.16.0.0 - 172.31.255.255
      const parts = hostname.split('.').map(Number);
      if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Sanitiza conteúdo HTML para prevenir Prompt Injection e ruídos em LLMs.
   */
  public sanitizeAndTruncateHtml(rawHtml: string, maxLength = 4000): string {
    // stripHtmlToText (scanner, sem regex sobre HTML) remove blocos perigosos e tags;
    // os regex abaixo operam só sobre TEXTO já sem tags (colapso de whitespace).
    const sanitized = stripHtmlToText(rawHtml)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return sanitized.slice(0, maxLength);
  }

  /**
   * Extrai e-mails e telefones corporativos via expressões regulares seguras.
   */
  private extractContacts(text: string): { emails: string[]; phones: string[] } {
    const emailMatches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    // Filtra e-mails de extensões de arquivos ou templates. Domínio exato (CodeQL
    // js/incomplete-url-substring-sanitization): `includes('example.com')` aceitaria
    // `foo@example.com.evil.com` e rejeitaria `foo@example.com.br` (domínio real).
    const cleanEmails = [...new Set(emailMatches)].filter((e) => {
      if (e.endsWith('.png') || e.endsWith('.jpg') || e.endsWith('.webp')) return false;
      const domain = e.split('@')[1]?.toLowerCase() ?? '';
      return domain !== 'example.com' && !domain.endsWith('.example.com');
    });

    const phoneMatches =
      text.match(/(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?(?:9?\d{4}[-\s]?\d{4})/g) || [];
    const cleanPhones = [...new Set(phoneMatches.map((p) => p.trim()))].filter(
      (p) => p.replace(/\D/g, '').length >= 10,
    );

    return { emails: cleanEmails.slice(0, 5), phones: cleanPhones.slice(0, 5) };
  }

  /**
   * Rastreia e extrai sinais web do site corporativo.
   */
  public async scrapeWebsite(
    targetUrl: string,
    options: {
      forcePlaywright?: boolean;
      rateLimiter?: DomainRateLimiter;
      /** Segue 1 página de contato do mesmo host quando não há contato (padrão: sim). */
      followContactPage?: boolean;
    } = {},
  ): Promise<ScrapedWebSignals> {
    if (!this.isSafeUrl(targetUrl)) {
      throw new Error(`URL rejeitada por política de segurança SSRF: ${targetUrl}`);
    }

    // Guard real (auditoria-20261115 / handoff 05→15): `isSafeUrl` só olha o hostname literal.
    // Aqui resolvemos DNS e bloqueamos IP privado/reservado/link-local — inclusive metadata
    // (169.254.169.254), CGNAT e faixas de transição — e exigimos HTTPS (exceção aprovada:
    // http:// loopback fora de produção, ver urlGuard.isLoopbackHttpAllowed). Fica FORA dos
    // try/catch abaixo para o AppError(400) propagar à rota em vez de virar fallback silencioso.
    // Consequência documentada: sites que só respondem em http:// público passam a ser
    // rejeitados — trade-off aceito do guard (não há como validar http sem TLS).
    await assertSafeExternalUrl(targetUrl);

    // Rate limit por domínio: 1 início/s/host (fila FIFO), antes de qualquer
    // requisição ao site (inclusive robots.txt).
    await (options.rateLimiter ?? sharedDomainRateLimiter).acquire(new URL(targetUrl).hostname);

    // robots.txt (achado F07 da missão 51): a Base A não consultava e extraía
    // página proibida. Busca na mesma origem validada, via safeFetch; falha
    // ao obter o robots (404/rede) não bloqueia — padrão do RFC 9309 —, mas
    // proibição explícita devolve vazio sinalizado, sem buscar a página.
    const target = new URL(targetUrl);
    try {
      const robotsResponse = await safeFetch(`${target.origin}/robots.txt`, {
        signal: AbortSignal.timeout(SCRAPE_HTTP_TIMEOUT_MS),
        headers: { 'User-Agent': 'BirthHubBot/1.0 (+https://birthhub360.com)' },
      });
      if (robotsResponse.ok) {
        const robotsTxt = (await robotsResponse.text()).slice(0, 512 * 1024);
        if (!isRobotsAllowed(robotsTxt, 'BirthHubBot', `${target.pathname}${target.search}`)) {
          logger.warn({ host: hostForLog(targetUrl) }, '[WebScraperService] Path proibido por robots.txt');
          return {
            url: targetUrl,
            title: '',
            emails: [],
            phones: [],
            socialLinks: {},
            openGraph: {},
            sanitizedTextSnippet: '',
            source: 'cheerio_http',
            blockedByRobots: true,
          };
        }
        // Crawl-delay do site vira piso maior de espaçamento (teto de 60s
        // contra robots hostil que travaria a fila).
        const crawlDelay = parseRobotsCrawlDelay(robotsTxt, 'BirthHubBot');
        if (crawlDelay !== null && crawlDelay > 0) {
          await (options.rateLimiter ?? sharedDomainRateLimiter).acquire(
            target.hostname,
            Math.min(crawlDelay, 60) * 1000,
          );
        }
      }
    } catch (err) {
      logger.warn({ err, host: hostForLog(targetUrl) }, '[WebScraperService] robots.txt indisponível; seguindo');
    }

    // Tentativa 1: HTTP Leve — via `safeFetch` (DNS pinning: a conexão TCP fica fixada nos
    // MESMOS endereços validados por `resolveSafe`, fechando a janela de DNS rebinding; um
    // redirect 3xx para outro host falha fechado por mismatch de TLS/SNI em vez de abrir uma
    // conexão nova e não validada).
    let httpFallback: ScrapedWebSignals | null = null;
    if (!options.forcePlaywright) {
      try {
        const response = await safeFetch(targetUrl, {
          signal: AbortSignal.timeout(SCRAPE_HTTP_TIMEOUT_MS),
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; BirthHubBot/1.0; +https://birthhub360.com)',
            Accept: 'text/html,application/xhtml+xml',
          },
        });

        if (response.ok) {
          // Cap de corpo ANTES de materializar: content-length mentiroso ainda é pego pelo
          // byteLength abaixo; o buffer interno do safeFetch já foi alocado — limitação
          // registrada no handoff (cap streaming pertence ao urlGuard/Agente 01).
          const declaredLength = Number(response.headers.get('content-length') ?? '0');
          if (declaredLength > MAX_SCRAPE_BODY_BYTES) {
            throw new Error(`Resposta excede o limite de ${MAX_SCRAPE_BODY_BYTES} bytes`);
          }
          const bodyBuffer = await response.arrayBuffer();
          if (bodyBuffer.byteLength > MAX_SCRAPE_BODY_BYTES) {
            throw new Error(`Resposta excede o limite de ${MAX_SCRAPE_BODY_BYTES} bytes`);
          }
          const html = new TextDecoder().decode(bodyBuffer);
          let title = '';
          const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
          if (titleMatch) title = titleMatch[1].trim();

          let description = '';
          const descMatch =
            html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i) ||
            html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']description["']/i);
          if (descMatch) description = descMatch[1].trim();

          const openGraph: Record<string, string> = {};
          const ogMatches = html.matchAll(
            /<meta[^>]*property=["'](og:[^"']+)["'][^>]*content=["']([^"']+)["']/gi,
          );
          for (const match of ogMatches) {
            if (match[1] && match[2]) openGraph[match[1]] = match[2];
          }

          const socialLinks = extractSocialLinks(html);

          const sanitizedTextSnippet = this.sanitizeAndTruncateHtml(html);
          const contacts = this.extractContacts(sanitizedTextSnippet);
          const jsonLd = extractJsonLdContacts(html);
          const emails = mergeEmails(contacts.emails, extractMailtoEmails(html), jsonLd.emails, extractObfuscatedEmails(sanitizedTextSnippet));
          Object.assign(socialLinks, extractSocialLinks(html, jsonLd.sameAs));

          const httpResult: ScrapedWebSignals = {
            url: targetUrl,
            title,
            description,
            emails,
            phones: mergePhones(contacts.phones, [...extractTelPhones(html), ...extractWhatsAppPhones(html), ...jsonLd.phones]),
            cnpjs: extractCnpjs(html),
            socialLinks,
            openGraph,
            sanitizedTextSnippet,
            source: 'cheerio_http',
          };
          const socialCount = Object.values(socialLinks).filter(Boolean).length;
          if (
            shouldTryBrowserRender(html, { emails, socialCount, snippet: sanitizedTextSnippet })
          ) {
            // SPA provável: guarda o resultado HTTP e tenta renderizar; se o
            // browser não estiver disponível/falhar, devolve este fallback.
            httpFallback = httpResult;
            logger.warn(
              { host: hostForLog(targetUrl) },
              '[WebScraperService] Página provável SPA sem sinais; tentando renderização',
            );
          } else if (
            options.followContactPage !== false &&
            httpResult.emails.length === 0 &&
            httpResult.phones.length === 0
          ) {
            // Home sem contato: segue UMA página de contato do mesmo host,
            // pelo mesmo caminho completo (guard/robots/rate limit), sem
            // recursão além disso. Falha lá não derruba o resultado daqui.
            const contactUrl = findContactPageUrl(html, targetUrl);
            if (contactUrl) {
              try {
                const contact = await this.scrapeWebsite(contactUrl, {
                  rateLimiter: options.rateLimiter,
                  followContactPage: false,
                });
                return {
                  ...httpResult,
                  emails: mergeEmails(httpResult.emails, contact.emails),
                  phones: mergePhones(httpResult.phones, contact.phones),
                  socialLinks: {
                    linkedin: httpResult.socialLinks.linkedin ?? contact.socialLinks.linkedin,
                    instagram: httpResult.socialLinks.instagram ?? contact.socialLinks.instagram,
                    facebook: httpResult.socialLinks.facebook ?? contact.socialLinks.facebook,
                    twitter: httpResult.socialLinks.twitter ?? contact.socialLinks.twitter,
                  },
                };
              } catch (err) {
                logger.warn(
                  { err, host: hostForLog(targetUrl) },
                  '[WebScraperService] Página de contato indisponível; mantendo resultado atual',
                );
                return httpResult;
              }
            }
            return httpResult;
          } else {
            return httpResult;
          }
        }
      } catch (err) {
        logger.warn(
          { err, host: hostForLog(targetUrl) },
          '[WebScraperService] Erro no crawler leve HTTP',
        );
      }
    }

    // Se falhar ou exigir Playwright, recorre defensivamente ao Playwright se instalado
    try {
      const moduleName = 'playwright';
      const pw = await (Function('m', 'return import(m)')(moduleName) as Promise<any>).catch(
        () => null,
      );
      if (pw?.chromium) {
        const browser = await pw.chromium.launch({ headless: true });
        const page = await browser.newPage();

        // O browser resolve DNS por conta própria — o pinning do safeFetch não se aplica.
        // Mitigação SSRF: intercepta TODA request (documento, redirect, subrecurso) e revalida
        // cada URL com assertSafeExternalUrl, com cache por hostname para não repetir DNS
        // lookup a cada imagem/css da página. Falha fechado: request insegura é abortada.
        // Ressalva documentada: entre a validação e a conexão do browser persiste uma janela
        // de DNS rebinding residual (o Chromium não aceita lookup customizado aqui) — menor
        // que a anterior porque CADA request é revalidada, não só a URL inicial.
        const validatedHosts = new Map<string, Promise<void>>();
        await page.route('**/*', async (route: any) => {
          const requestUrl = route.request().url() as string;
          try {
            const scheme = new URL(requestUrl).protocol;
            if (PLAYWRIGHT_PASSIVE_SCHEMES.has(scheme)) {
              await route.continue();
              return;
            }
            const host = new URL(requestUrl).hostname.toLowerCase();
            let validation = validatedHosts.get(host);
            if (!validation) {
              validation = assertSafeExternalUrl(requestUrl);
              validatedHosts.set(host, validation);
            }
            await validation;
            await route.continue();
          } catch {
            await route.abort();
          }
        });

        try {
          await page.goto(targetUrl, {
            timeout: SCRAPE_BROWSER_TIMEOUT_MS,
            waitUntil: 'domcontentloaded',
          });
          const title = await page.title();
          const content = (await page.content()).slice(0, MAX_SCRAPE_BODY_BYTES);
          const sanitizedTextSnippet = this.sanitizeAndTruncateHtml(content);
          const contacts = this.extractContacts(sanitizedTextSnippet);
          const jsonLd = extractJsonLdContacts(content);
          const emails = mergeEmails(contacts.emails, extractMailtoEmails(content), jsonLd.emails, extractObfuscatedEmails(sanitizedTextSnippet));
          return {
            url: targetUrl,
            title,
            emails,
            phones: mergePhones(contacts.phones, [...extractTelPhones(content), ...extractWhatsAppPhones(content), ...jsonLd.phones]),
            cnpjs: extractCnpjs(content),
            socialLinks: extractSocialLinks(content, jsonLd.sameAs),
            openGraph: {},
            sanitizedTextSnippet,
            source: 'playwright_browser',
          };
        } finally {
          // Garante o fechamento do browser mesmo se goto/content lançar — antes, uma exceção
          // no meio do bloco vazava o processo Chromium headless a cada request hostil.
          await browser.close().catch(() => undefined);
        }
      }
    } catch (browserErr) {
      logger.warn(
        { err: browserErr, host: hostForLog(targetUrl) },
        '[WebScraperService] Playwright fallback falhou ou indisponível',
      );
    }

    if (httpFallback) return httpFallback;
    return {
      url: targetUrl,
      title: '',
      emails: [],
      phones: [],
      socialLinks: {},
      openGraph: {},
      sanitizedTextSnippet: '',
      source: 'cheerio_http',
    };
  }
}

export const webScraperService = WebScraperService.getInstance();
