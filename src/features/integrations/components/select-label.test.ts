import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Selects nativos sem nome acessível do levantamento id3923 (Ema H30):
// 78 selects reais em src/features, 70 nomeados, 3 gaps reais. Sem
// mudança visual; arquivos cross-domain por despacho Violeta 30 subir15.
const cases: Array<[string, string]> = [
  [
    'src/features/automations/components/Automations.tsx',
    'aria-label="Ação da automação"',
  ],
  [
    'src/features/integrations/components/BitrixSyncRulesPanel.tsx',
    "'Status do lead para sincronizar'",
  ],
  [
    'src/features/integrations/components/BitrixSyncRulesPanel.tsx',
    "'Etapa do negócio para sincronizar'",
  ],
  [
    'src/features/integrations/components/BitrixSyncRulesPanel.tsx',
    'aria-label="Vendedor para sincronizar"',
  ],
];

describe('aria-label nos selects sem nome acessível (id3923)', () => {
  it.each(cases)('%s contém %s', (file, needle) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    expect(source).toContain(needle);
  });
});
