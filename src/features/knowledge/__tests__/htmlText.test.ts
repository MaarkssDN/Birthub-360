import { describe, expect, it } from 'vitest';
import { htmlToPlainText, stripExtension } from '../htmlText.js';

// Orçamento absoluto apertado de relógio de parede é flaky sob carga da suíte
// completa (medição 16/12/2026: mesmo código mediu 995 ms isolado e 9.799 ms
// sob carga do lote de agentes, ~10x de inflação). Mediana de 3 execuções
// (com warmup) + teto de sanidade generoso mantém a proteção: regressão
// quadrática/ReDoS nessas entradas estoura o teto por ordens de magnitude,
// enquanto contenção de CPU não reprova código linear.
function medianMs<T>(run: () => T): { value: T; ms: number } {
  let value = run(); // warmup (JIT/caches)
  const samples: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    value = run();
    samples.push(performance.now() - t);
  }
  return { value, ms: [...samples].sort((a, b) => a - b)[1] };
}

describe('htmlToPlainText', () => {
  it('extrai texto visível descartando script, style e comentários', () => {
    const html =
      '<html><style>p{color:red}</style><!-- nota --><body><h1>Título</h1><p>Olá&nbsp;mundo &amp; &#65;&#x42;</p><script>alert(1)</script><br/>fim</body></html>';
    expect(htmlToPlainText(html)).toBe('Título\n Olá mundo & AB\n\nfim');
  });

  it('é case-insensitive para script/style e preserva quebras de bloco', () => {
    expect(htmlToPlainText('<SCRIPT>x</SCRIPT>a</p>b<BR>c')).toBe('a\nb\nc');
  });

  it('mantém entidade inválida e code point fora do intervalo sem lançar', () => {
    expect(htmlToPlainText('&bogus; &#99999999;')).toBe('&bogus; &#99999999;');
  });

  it('não trata <scriptx> como script nem <> como tag', () => {
    expect(htmlToPlainText('<scriptx>a</scriptx> 1 <> 2')).toBe('a 1 <> 2');
  });

  it('colapsa linhas em branco e espaços', () => {
    expect(htmlToPlainText('a \t  b\n \n \n c')).toBe('a b\n\n c');
  });

  it.each([
    ['comentários sem fechamento', '<!--'.repeat(200_000)],
    ['<script> sem fechamento', '<script>'.repeat(100_000)],
    ['< sem >', '<a'.repeat(200_000)],
    ['quebras alternadas com espaço', '\n '.repeat(200_000) + 'x'],
    ['entidades abertas', '&a'.repeat(200_000)],
  ])(
    'processa entrada maliciosa longa em tempo linear: %s',
    (_label, input) => {
      const { ms } = medianMs(() => htmlToPlainText(input));
      expect(ms).toBeLessThan(10_000);
    },
    60_000,
  );
});

describe('stripExtension', () => {
  it('remove só a última extensão', () => {
    expect(stripExtension('relatorio.final.pdf')).toBe('relatorio.final');
  });
  it('mantém nomes sem extensão ou terminados em ponto', () => {
    expect(stripExtension('README')).toBe('README');
    expect(stripExtension('arquivo.')).toBe('arquivo.');
  });
  it('é linear com muitos pontos', () => {
    const { ms } = medianMs(() => stripExtension('.'.repeat(500_000) + 'a'));
    expect(ms).toBeLessThan(10_000);
  }, 60_000);
});
