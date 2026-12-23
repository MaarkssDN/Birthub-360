import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  escapeHtmlChars,
  sanitizedOptionalString,
  sanitizedString,
  sanitizePlainText,
  stripHtmlTags,
} from '../../../src/lib/zodSanitizer.js';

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

describe('Agente 21 (Zara) - Sanitização Estrita em Schemas Zod', () => {
  it('stripHtmlTags resiste a fechamento com atributos, reconstrução de tag e entrada hostil', () => {
    expect(stripHtmlTags('a<script>x</script foo="1">b')).toBe('ab');
    expect(stripHtmlTags('a<SCRIPT>x</SCRIPT\t\n bar>b')).toBe('ab');
    expect(stripHtmlTags('a<scr<script></script>ipt>alert(1)</script>b')).not.toMatch(/<\s*script/i);
    expect(stripHtmlTags('a<style>.x{}</style>b')).toBe('ab');
    const hostile = '<script'.repeat(20000);
    const { ms } = medianMs(() => stripHtmlTags(hostile));
    expect(ms).toBeLessThan(10_000);
  }, 60_000);

  it('stripHtmlTags deve remover tags script, style e tags html normais', () => {
    const malicious =
      '  <script>alert("xss")</script><b>Empresa</b> Ltda<style>body{color:red}</style>  ';
    expect(stripHtmlTags(malicious)).toBe('Empresa Ltda');
  });

  it('escapeHtmlChars deve codificar caracteres HTML especiais', () => {
    const raw = '<script> & "hello" \'world\'</script>';
    expect(escapeHtmlChars(raw)).toBe(
      '&lt;script&gt; &amp; &quot;hello&quot; &#x27;world&#x27;&lt;&#x2F;script&gt;',
    );
  });

  it('sanitizePlainText deve remover bytes nulos e caracteres de controle', () => {
    const dirty = 'Nome\0\u0007 com bytes nulos <img src=x onerror=alert(1)> ';
    expect(sanitizePlainText(dirty)).toBe('Nome com bytes nulos');
  });

  it('sanitizedString schema deve validar e limpar campos automaticamente', () => {
    const schema = z.object({
      name: sanitizedString(3, 'Nome inválido'),
    });

    const parsed = schema.parse({
      name: '  <h1>Hospital Central</h1>  ',
    });

    expect(parsed.name).toBe('Hospital Central');

    expect(() => schema.parse({ name: '  <script>malicious()</script>  ' })).toThrow();
  });

  it('sanitizedOptionalString schema deve converter strings vazias ou com apenas tags em null', () => {
    const schema = z.object({
      notes: sanitizedOptionalString(),
    });

    expect(schema.parse({ notes: '  <i>Observação legítima</i> ' })).toEqual({
      notes: 'Observação legítima',
    });

    expect(schema.parse({ notes: '   <script></script>  ' })).toEqual({
      notes: null,
    });

    expect(schema.parse({ notes: null })).toEqual({
      notes: null,
    });
  });
});
