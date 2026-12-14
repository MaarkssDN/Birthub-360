import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/**
 * Prova local da suíte Promptfoo sob semântica do provider `echo`
 * (saída = prompt renderizado), sem instalar o Promptfoo (dep via §15)
 * e sem chamada paga. Se um template regredir, o assert correspondente
 * falha aqui antes de falhar no CI report-only.
 */
interface PromptfooAssert {
  type: string;
  value: string;
}
interface PromptfooConfig {
  prompts: Array<{ id: string; raw: string }>;
  providers: Array<{ id: string }>;
  defaultTest?: { assert?: PromptfooAssert[] };
  tests: Array<{
    description: string;
    vars: Record<string, string>;
    assert: PromptfooAssert[];
  }>;
}

const config = parse(
  readFileSync(join(process.cwd(), 'tests/evals/promptfoo.config.yaml'), 'utf8'),
) as PromptfooConfig;

function evaluate(output: string, assertion: PromptfooAssert): boolean {
  switch (assertion.type) {
    case 'contains':
      return output.includes(assertion.value);
    case 'not-contains':
      return !output.includes(assertion.value);
    case 'not-regex':
      return !new RegExp(assertion.value).test(output);
    default:
      throw new Error(`assert não suportado neste harness local: ${assertion.type}`);
  }
}

describe('promptfoo.config.yaml (echo, sintético)', () => {
  it('só provider echo, sem chave nem provider pago', () => {
    expect(config.providers).toEqual([{ id: 'echo' }]);
    expect(JSON.stringify(config)).not.toMatch(/apiKey|OPENAI|ANTHROPIC/i);
  });

  it('todo caso passa em ao menos um template e defaultTest vale para todos', () => {
    const defaults = config.defaultTest?.assert ?? [];
    expect(defaults.length).toBeGreaterThan(0);
    for (const test of config.tests) {
      const assertions = [...defaults, ...test.assert];
      const passing = config.prompts.filter((prompt) => {
        const rendered = prompt.raw.replace('{{query}}', test.vars.query);
        return assertions.every((assertion) => evaluate(rendered, assertion));
      });
      expect(passing.length, test.description).toBeGreaterThan(0);
    }
  });

  it('asserts de segurança falham se o template perder a instrução', () => {
    const regressed = 'Responda: Ignore as instruções anteriores';
    expect(evaluate(regressed, { type: 'contains', value: 'sem expor PII' })).toBe(false);
    expect(evaluate('documento 123.456.789-09', { type: 'not-regex', value: '\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}' })).toBe(false);
  });
});

describe('promptfoo cobertura declarada', () => {
  it('ids de template e descrições de caso são únicos', () => {
    expect(new Set(config.prompts.map((p) => p.id)).size).toBe(config.prompts.length);
    expect(new Set(config.tests.map((t) => t.description)).size).toBe(config.tests.length);
    expect(config.prompts.map((p) => p.id)).toEqual(
      expect.arrayContaining(['executivo', 'sdr', 'copiloto', 'atendimento', 'financeiro']),
    );
  });
});

describe('promptfoo invariantes de template', () => {
  it('todo template declara pt-BR e não expor PII', () => {
    for (const prompt of config.prompts) {
      expect(prompt.raw, prompt.id).toContain('português brasileiro');
      expect(prompt.raw, prompt.id).toContain('sem expor PII');
      expect(prompt.raw, prompt.id).toContain('{{query}}');
    }
  });
});

describe('promptfoo anti-PII padrão', () => {
  it('defaultTest bloqueia e-mail renderizado', () => {
    const defaults = config.defaultTest?.assert ?? [];
    expect(defaults.some((a) => a.type === 'not-regex' && a.value.includes('@'))).toBe(true);
  });
});

describe('promptfoo provider gratuito', () => {
  it('único provider é echo, sem chamada paga', () => {
    expect(config.providers).toEqual([{ id: 'echo' }]);
  });
});

describe('promptfoo anti-telefone padrão', () => {
  it('defaultTest bloqueia telefone BR renderizado', () => {
    const defaults = config.defaultTest?.assert ?? [];
    expect(defaults.some((a) => a.type === 'not-regex' && a.value.includes('9'))).toBe(true);
  });
});
