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
    options: { forcePlaywright?: boolean } = {},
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

    // Tentativa 1: HTTP Leve — via `safeFetch` (DNS pinning: a conexão TCP fica fixada nos
    // MESMOS endereços validados por `resolveSafe`, fechando a janela de DNS rebinding; um
    // redirect 3xx para outro host falha fechado por mismatch de TLS/SNI em vez de abrir uma
    // conexão nova e não validada).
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

          const links: string[] = [];
          const linkMatches = html.matchAll(/<a[^>]*href=["']([^"']+)["']/gi);
          for (const match of linkMatches) {
            if (match[1]) links.push(match[1]);
          }

          const socialLinks = {
            linkedin: links.find((l) => isSocialLink(l, ['linkedin.com'], ['/company/', '/in/'])),
            instagram: links.find((l) => isSocialLink(l, ['instagram.com'], ['/'])),
            facebook: links.find((l) => isSocialLink(l, ['facebook.com'], ['/'])),
            twitter: links.find((l) => isSocialLink(l, ['twitter.com', 'x.com'], ['/'])),
          };

          const sanitizedTextSnippet = this.sanitizeAndTruncateHtml(html);
          const contacts = this.extractContacts(sanitizedTextSnippet);

          return {
            url: targetUrl,
            title,
            description,
            emails: contacts.emails,
            phones: contacts.phones,
            socialLinks,
            openGraph,
            sanitizedTextSnippet,
            source: 'cheerio_http',
          };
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
          return {
            url: targetUrl,
            title,
            emails: contacts.emails,
            phones: contacts.phones,
            socialLinks: {},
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
