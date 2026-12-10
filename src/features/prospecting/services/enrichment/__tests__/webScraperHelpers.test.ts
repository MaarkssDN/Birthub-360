import { describe, expect, it } from 'vitest';
import { isSocialLink, stripHtmlToText } from '../webScraper.service.js';

describe('stripHtmlToText', () => {
  it('mantém o texto depois de comentário com aspa não pareada', () => {
    const out = stripHtmlToText("<!-- it's a comment --><p>texto depois</p>");
    expect(out).toContain('texto depois');
    expect(out).not.toContain('comment');
  });

  it('mantém o texto depois de DOCTYPE e comentário com aspas', () => {
    const out = stripHtmlToText('<!doctype html><!-- "x --><body>conteúdo</body>');
    expect(out).toContain('conteúdo');
  });

  it('descarta o resto quando o comentário não fecha (fail-closed)', () => {
    expect(stripHtmlToText('antes<!-- nunca fecha <p>depois</p>').trim()).toBe('antes');
  });

  it('remove script/style com conteúdo e mantém o texto ao redor', () => {
    const out = stripHtmlToText('<p>a</p><script>alert(1)</script><style>p{}</style><p>b</p>');
    expect(out).toContain('a');
    expect(out).toContain('b');
    expect(out).not.toContain('alert');
    expect(out).not.toContain('p{}');
  });

  it("aspas protegem '>' dentro de atributo", () => {
    const out = stripHtmlToText('<a title="a>b">link</a>');
    expect(out).toContain('link');
    expect(out).not.toContain('a>b');
  });

  it('sem fechamento de bloco perigoso, o resto é descartado (fail-closed)', () => {
    expect(stripHtmlToText('ok<script>sem fechar <p>x</p>').trim()).toBe('ok');
  });
});

describe('isSocialLink', () => {
  const li = (h: string) => isSocialLink(h, ['linkedin.com'], ['/company/', '/in/']);

  it('aceita host exato, subdomínio e URL sem esquema', () => {
    expect(li('https://linkedin.com/company/acme')).toBe(true);
    expect(li('https://br.linkedin.com/in/fulano')).toBe(true);
    expect(li('linkedin.com/company/acme')).toBe(true);
    expect(li('//linkedin.com/in/x')).toBe(true);
  });

  it('rejeita host enganoso, esquema não-http, path fora do prefixo e vazio', () => {
    expect(li('https://linkedin.com.evil.com/company/x')).toBe(false);
    expect(li('https://evil.com/?linkedin.com/company/x')).toBe(false);
    expect(li('javascript:alert(1)')).toBe(false);
    expect(li('https://linkedin.com/jobs/1')).toBe(false);
    expect(li('')).toBe(false);
    expect(li('https://linkedin.com/company/a b')).toBe(false);
  });
});
