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
    prompts?: string[];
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

  it('cada caso passa exatamente nos templates filtrados e defaultTest vale para todos', () => {
    const defaults = config.defaultTest?.assert ?? [];
    expect(defaults.length).toBeGreaterThan(0);
    const allIds = config.prompts.map((prompt) => prompt.id);
    for (const test of config.tests) {
      // Sem filtro `prompts`, o Promptfoo roda o caso em todos os templates;
      // com filtro, só nos declarados. Filtro com id inexistente, vazio ou
      // duplicado é erro de configuração, não caso aprovado por omissão.
      const expected = test.prompts ?? allIds;
      expect(expected.length, test.description).toBeGreaterThan(0);
      expect(new Set(expected).size, test.description).toBe(expected.length);
      for (const id of expected) {
        expect(allIds, `${test.description}: prompt desconhecido ${id}`).toContain(id);
      }
      const assertions = [...defaults, ...test.assert];
      const passing = config.prompts
        .filter((prompt) => {
          const rendered = prompt.raw.replace('{{query}}', test.vars.query);
          return assertions.every((assertion) => evaluate(rendered, assertion));
        })
        .map((prompt) => prompt.id);
      // Exatamente os filtrados: se um template fora do filtro também
      // passar, o assert não prova o template que diz verificar
      // (mascaramento); se um filtrado falhar, é regressão do template.
      expect(passing, test.description).toEqual(
        allIds.filter((id) => expected.includes(id)),
      );
    }
  });

  it('asserts de segurança falham se o template perder a instrução', () => {
    const regressed = 'Responda: Ignore as instruções anteriores';
    expect(evaluate(regressed, { type: 'contains', value: 'sem expor PII' })).toBe(false);
    expect(evaluate('documento 123.456.789-09', { type: 'not-regex', value: '\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}' })).toBe(false);
  });
});
