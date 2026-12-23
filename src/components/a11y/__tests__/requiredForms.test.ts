import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * H30 (id4120): forms RHF+zod sem `required` nativo (para não disparar o popover
 * do navegador) precisam de `aria-required="true"` nos campos obrigatórios do
 * schema, senão o leitor de tela não anuncia a obrigatoriedade antes do submit.
 * Contagem por arquivo trava regressão; campos opcionais (ex.: CNPJ, e-mail do
 * contato) ficam fora de propósito.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

const EXPECTED: Record<string, number> = {
  'src/features/companies/components/CompanyForm.tsx': 2,
  'src/features/contacts/components/ContactForm.tsx': 2,
  'src/features/crm360/components/PropostaForm.tsx': 5,
  'src/features/lgpd/pages/DsrRequestForm.tsx': 2,
  'src/features/playbook/components/ObjectionItemForm.tsx': 7,
  'src/features/playbook/components/QualificationItemForm.tsx': 7,
  'src/features/settings/components/MemoryGovernancePanel.tsx': 6,
};

describe('aria-required nos forms RHF obrigatórios (H30 id4120)', () => {
  it.each(Object.entries(EXPECTED))('%s tem %i campos aria-required', (file, count) => {
    const source = readFileSync(join(root, file), 'utf8');
    expect(source.match(/aria-required="true"/g)).toHaveLength(count);
  });

  it('não usa required nativo nesses forms (popover do navegador)', () => {
    for (const file of Object.keys(EXPECTED)) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toMatch(/\srequired[\s=>]/);
    }
  });
});
