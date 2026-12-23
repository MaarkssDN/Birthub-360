import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Varredura final dos inputs sem nome acessível do levantamento id3801
// (Ema H30), subconjunto 9. A varredura AST sobre origin/main encontrou
// 72 candidatos; 69 já estavam cobertos pelos subconjuntos 1-8 e o campo
// SSO da landing já estava corrigido no head local do Léo 36
// db5a08eedd43e73dee50ab2d5f3bb78ea2f9dee5, sem duplicar. Restaram estes
// dois controles. Sem mudança visual.
const cases: Array<[string, string]> = [
  [
    'src/features/crm360/components/PropostaForm.tsx',
    'aria-label={`Produto do catálogo para o item ${index + 1} da proposta`}',
  ],
  [
    'src/features/intelligence/components/SuperagentCreator.tsx',
    'aria-label="Missão real para executar o Superagente ao vivo"',
  ],
];

describe('aria-label nos inputs sem nome acessível (id3801, subconjunto 9)', () => {
  it.each(cases)('%s contém %s', (file, needle) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).toContain(needle);
  });
});
