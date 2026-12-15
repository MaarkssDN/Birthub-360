import { describe, expect, it } from 'vitest';
import {
  extractMailtoEmails,
  extractTelPhones,
  extractWhatsAppPhones,
  extractJsonLdContacts,
  mergePhones,
  mergeEmails,
  extractObfuscatedEmails,
  normalizeSocialLink,
  findContactPageUrl,
  extractCnpjs,
  isRobotsAllowed,
  parseRobotsCrawlDelay,
  shouldTryBrowserRender,
} from '../../services/enrichment/webScraper.service.js';

/** Correções da Base A a partir dos achados F02/F07 da missão 51. */
describe('Base A — mailto (F02)', () => {
  it('extrai e-mail de href mailto, com e sem parâmetros', () => {
    const html =
      '<a href="mailto:contato@exemplo.test">Fale conosco</a>' +
      "<a href='mailto:Vendas@exemplo.test?subject=Ola'>Vendas</a>";
    expect(extractMailtoEmails(html)).toEqual(['contato@exemplo.test', 'vendas@exemplo.test']);
  });

  it('ignora mailto inválido e deduplica', () => {
    const html =
      '<a href="mailto:nao-e-email">x</a><a href="mailto:a@exemplo.test">a</a>' +
      '<a href="mailto:a@exemplo.test">a de novo</a>';
    expect(extractMailtoEmails(html)).toEqual(['a@exemplo.test']);
  });
});

describe('Base A — robots.txt (F07)', () => {
  it('respeita Disallow do grupo *', () => {
    const robots = 'User-agent: *\nDisallow: /privado\n';
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/privado')).toBe(false);
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/publico')).toBe(true);
  });

  it('grupo específico do UA vence o *', () => {
    const robots =
      'User-agent: *\nDisallow: /\n\nUser-agent: BirthHubBot\nDisallow: /admin\n';
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/contato')).toBe(true);
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/admin/x')).toBe(false);
  });

  it('Allow mais longo vence Disallow; $ ancora o fim', () => {
    const robots = 'User-agent: *\nDisallow: /catalogo\nAllow: /catalogo/publico\nDisallow: /*.pdf$\n';
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/catalogo/publico/item')).toBe(true);
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/catalogo/interno')).toBe(false);
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/doc.pdf')).toBe(false);
    expect(isRobotsAllowed(robots, 'BirthHubBot', '/doc.pdf.html')).toBe(true);
  });

  it('sem regras aplicáveis, permitido', () => {
    expect(isRobotsAllowed('', 'BirthHubBot', '/qualquer')).toBe(true);
    expect(isRobotsAllowed('User-agent: Googlebot\nDisallow: /\n', 'BirthHubBot', '/x')).toBe(true);
  });
});

describe('Base A — heurística SPA (F03)', () => {
  const spa = '<div id="app">Carregando…</div><script>render()</script>';
  it('SPA sem e-mails tenta renderizar, mesmo com social vazado do HTML cru', () => {
    expect(shouldTryBrowserRender(spa, { emails: [], socialCount: 1, snippet: 'Carregando…' })).toBe(true);
  });
  it('com e-mail ou texto longo não tenta', () => {
    expect(shouldTryBrowserRender(spa, { emails: ['a@exemplo.test'], socialCount: 0, snippet: 'x' })).toBe(false);
    expect(shouldTryBrowserRender(spa, { emails: [], socialCount: 0, snippet: 'x'.repeat(250) })).toBe(false);
  });
  it('página estática sem sinais (F12) não tenta', () => {
    const estatica = '<h1>Institucional</h1><p>Sem e-mails e sem redes.</p>';
    expect(shouldTryBrowserRender(estatica, { emails: [], socialCount: 0, snippet: 'Institucional Sem e-mails' })).toBe(false);
  });
});

describe('Base A — Crawl-delay do robots.txt', () => {
  it('lê do grupo aplicável e ignora inválido', () => {
    expect(parseRobotsCrawlDelay('User-agent: *\nCrawl-delay: 5\n', 'BirthHubBot')).toBe(5);
    expect(
      parseRobotsCrawlDelay(
        'User-agent: *\nCrawl-delay: 5\n\nUser-agent: BirthHubBot\nCrawl-delay: 2\n',
        'BirthHubBot',
      ),
    ).toBe(2);
    expect(parseRobotsCrawlDelay('User-agent: *\nCrawl-delay: abc\n', 'BirthHubBot')).toBeNull();
    expect(parseRobotsCrawlDelay('User-agent: *\nDisallow: /x\n', 'BirthHubBot')).toBeNull();
  });
});

describe('Base A — telefone em href tel:', () => {
  it('extrai e normaliza celular e fixo, com ou sem +55', () => {
    const html =
      '<a href="tel:+5516999990000">Ligar</a><a href="tel:1633334444">Fixo</a>' +
      '<a href="tel:123">curto</a>';
    expect(extractTelPhones(html)).toEqual(['(16) 99999-0000', '(16) 3333-4444']);
  });
  it('mescla com telefones do texto sem duplicar por dígitos', () => {
    expect(mergePhones(['(16) 99999-0000'], ['(16) 99999-0000', '(16) 3333-4444'])).toEqual([
      '(16) 99999-0000',
      '(16) 3333-4444',
    ]);
  });
});

describe('Base A — telefone em link WhatsApp', () => {
  it('extrai de wa.me e api.whatsapp.com, ignora host parecido', () => {
    const html =
      '<a href="https://wa.me/5516999990000?text=Ola">Whats</a>' +
      '<a href="https://api.whatsapp.com/send?phone=551633334444">Whats fixo</a>' +
      '<a href="https://wa.me.evil.test/5516999990000">falso</a>';
    expect(extractWhatsAppPhones(html)).toEqual(['(16) 99999-0000', '(16) 3333-4444']);
  });
});

describe('Base A — contatos em JSON-LD', () => {
  it('extrai email/telephone de LocalBusiness e @graph, ignora inválido', () => {
    const html =
      '<script type="application/ld+json">{"@type":"LocalBusiness","email":"contato@exemplo.test","telephone":"+55 16 99999-0000"}</script>' +
      '<script type="application/ld+json">{"@graph":[{"@type":"Organization","contactPoint":{"email":"vendas@exemplo.test"}}]}</script>' +
      '<script type="application/ld+json">{invalido</script>';
    expect(extractJsonLdContacts(html)).toEqual({
      emails: ['contato@exemplo.test', 'vendas@exemplo.test'],
      phones: ['(16) 99999-0000'],
      sameAs: [],
    });
  });
});

describe('Base A — dedup/normalização de e-mails', () => {
  it('normaliza caixa, deduplica e descarta placeholder/noreply', () => {
    expect(
      mergeEmails(
        ['Contato@Empresa.com.br', 'contato@empresa.com.br'],
        ['noreply@empresa.com.br', 'teste@example.com', 'vendas@empresa.com.br'],
      ),
    ).toEqual(['contato@empresa.com.br', 'vendas@empresa.com.br']);
  });
  it('preserva e-mail sintético do corpus e +tag', () => {
    expect(mergeEmails(['contato@exemplo.test', 'vendas+site@empresa.com.br'])).toEqual([
      'contato@exemplo.test',
      'vendas+site@empresa.com.br',
    ]);
  });
});

describe('Base A — e-mail ofuscado no texto', () => {
  it('extrai [at]/[dot], (at) e arroba/ponto sem inventar de prosa', () => {
    expect(extractObfuscatedEmails('Fale: contato [at] empresa [dot] com [dot] br')).toEqual([
      'contato@empresa.com.br',
    ]);
    expect(extractObfuscatedEmails('vendas(at)empresa.com.br')).toEqual(['vendas@empresa.com.br']);
    expect(extractObfuscatedEmails('suporte arroba empresa ponto com ponto br')).toEqual([
      'suporte@empresa.com.br',
    ]);
    expect(extractObfuscatedEmails('reunião no ponto de encontro às dez')).toEqual([]);
  });
});

describe('Base A — normalização de link social', () => {
  it('canoniza host/path e remove tracking', () => {
    expect(
      normalizeSocialLink('http://www.linkedin.com/company/Empresa-Exemplo/?utm_source=site#topo'),
    ).toBe('https://linkedin.com/company/empresa-exemplo');
    expect(normalizeSocialLink('//m.instagram.com/empresa.exemplo/')).toBe(
      'https://instagram.com/empresa.exemplo',
    );
    expect(normalizeSocialLink('https://facebook.com/profile.php?id=123&ref=share')).toBe(
      'https://facebook.com/profile.php?id=123',
    );
    expect(normalizeSocialLink('javascript:alert(1)')).toBeUndefined();
    expect(normalizeSocialLink(undefined)).toBeUndefined();
  });
});

describe('Base A — sameAs do JSON-LD', () => {
  it('extrai URLs sociais declaradas, string ou lista', () => {
    const html =
      '<script type="application/ld+json">{"@type":"Organization","sameAs":[' +
      '"https://www.linkedin.com/company/empresa-exemplo/",' +
      '"https://instagram.com/empresa.exemplo"]}</script>';
    expect(extractJsonLdContacts(html).sameAs).toEqual([
      'https://www.linkedin.com/company/empresa-exemplo/',
      'https://instagram.com/empresa.exemplo',
    ]);
  });
});

describe('Base A — descoberta da página de contato', () => {
  it('acha /contato do mesmo host e rejeita terceiro/self', () => {
    const html =
      '<a href="https://outro.test/contato">externo</a>' +
      '<a href="/fale-conosco#form">Fale conosco</a>';
    expect(findContactPageUrl(html, 'https://empresa.exemplo.test/')).toBe(
      'https://empresa.exemplo.test/fale-conosco',
    );
    expect(
      findContactPageUrl('<a href="/contato">c</a>', 'https://empresa.exemplo.test/contato'),
    ).toBeNull();
    expect(findContactPageUrl('<a href="/sobre">s</a>', 'https://empresa.exemplo.test/')).toBeNull();
  });
});

describe('Base A — CNPJ do rodapé', () => {
  it('extrai só com DV válido, formatado ou cru', () => {
    expect(extractCnpjs('Empresa Exemplo LTDA — CNPJ 11.222.333/0001-81')).toEqual([
      '11222333000181',
    ]);
    expect(extractCnpjs('CNPJ 11.222.333/0001-82')).toEqual([]);
    expect(extractCnpjs('pedido 12345678000195')).toEqual([]);
  });
});
