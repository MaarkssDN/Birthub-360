import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Levantamento H30 id4163 item 5: type="number" sem inputMode em src/features.
// Decimais (step 0.01 / benchmark 18.5) pedem inputMode="decimal"; inteiros
// (dias, tentativas, quantidades, anos, faturamento) pedem "numeric" para o
// teclado mobile correto. TurboField deriva numeric quando type="number",
// cobrindo os usos em DiscoveryFilterPanel (Apollo/ICP) e TurboCriteriaForms.
// Fora: XAxis type="number" do AiGatewayShowcase (gráfico, não é input).
const CASES: Array<[string, string[]]> = [
  ['src/features/automations/components/Automations.tsx', ['numeric', 'numeric']],
  ['src/features/cadence/components/hub/NewSequenceDialog.tsx', ['numeric', 'numeric']],
  ['src/features/commercial-intelligence/components/HiringScenarioCard.tsx', ['numeric']],
  ['src/features/crm360/components/PropostaForm.tsx', ['decimal', 'numeric', 'decimal', 'numeric']],
  [
    'src/features/prospecting/components/prospecting-hub/DiscoveryFilterPanel.tsx',
    ['numeric', 'numeric', 'numeric', 'numeric', 'numeric', 'numeric'],
  ],
  ['src/features/prospecting/components/prospecting-hub/tools/ApolloTool.tsx', ['numeric']],
  ['src/features/prospecting/components/prospecting-hub/tools/GooglePlacesTool.tsx', ['numeric']],
  [
    'src/features/settings/components/PillarToolsForms.tsx',
    ['numeric', 'numeric', 'numeric', 'decimal', 'numeric', 'numeric', 'numeric', 'numeric'],
  ],
];

describe('inputMode em type=number (id4163 item 5)', () => {
  for (const [file, modes] of CASES) {
    it(file, () => {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      const found = [...source.matchAll(/type="number" inputMode="(numeric|decimal)"/g)].map(
        (m) => m[1],
      );
      expect(found, file).toEqual(modes);
    });
  }

  it('TurboField deriva numeric para type=number', () => {
    const source = readFileSync(
      join(
        process.cwd(),
        'src/features/prospecting/components/prospecting-hub/TurboCriteriaForms.tsx',
      ),
      'utf8',
    );
    expect(source).toContain("inputMode={type === 'number' ? 'numeric' : undefined}");
  });

  it('total direto: 25 inputs + TurboField', () => {
    expect(CASES.reduce((n, [, modes]) => n + modes.length, 0)).toBe(25);
  });
});
