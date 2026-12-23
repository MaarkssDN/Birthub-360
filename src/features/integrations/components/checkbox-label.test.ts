import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Gaps id4043: checkboxes nativos sem nome acessível.
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('checkbox-label id4043', () => {
  it('BitrixImportDealCard nomeia seleção pelo título do negócio', () => {
    expect(read('src/features/integrations/components/bitrixImport/BitrixImportDealCard.tsx')).toContain(
      'aria-label={`Selecionar negócio ${deal.title} para importar`}',
    );
  });
  it('BitrixImportLeadCard nomeia seleção pelo título do lead', () => {
    expect(read('src/features/integrations/components/bitrixImport/BitrixImportLeadCard.tsx')).toContain(
      'aria-label={`Selecionar lead ${lead.title} para importar`}',
    );
  });
  it('ExternalCrmConnectModal nomeia switch de webhooks', () => {
    expect(read('src/features/integrations/components/externalCrm/ExternalCrmConnectModal.tsx')).toContain(
      'aria-label="Habilitar webhooks de entrada"',
    );
  });
  it('ChecklistItem nomeia checkbox pelo label', () => {
    expect(read('src/features/voice-hub/pages/Dashboard/overviewWidgets.tsx')).toContain('aria-label={label}');
  });
});
