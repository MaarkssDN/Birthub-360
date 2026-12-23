import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');

describe('select-all checkbox indeterminate (id4364)', () => {
  it('CompanyList marca seleção parcial da página', () => {
    const src = read('src/features/companies/components/CompanyList.tsx');
    expect(src).toContain('el.indeterminate = selectedOnPage > 0');
    expect(src).toContain('companies.every((c) => selectedIds.has(c.id))');
  });

  it('AIPendingActionsInbox marca seleção parcial filtrada', () => {
    const src = read('src/features/intelligence/components/AIPendingActionsInbox.tsx');
    expect(src).toContain('el.indeterminate =');
    expect(src).toContain('selectedFiltered < filteredActions.length');
  });

  it('DiscoveryResultsPanel marca seleção parcial reutilizável', () => {
    const src = read(
      'src/features/prospecting/components/prospecting-hub/DiscoveryResultsPanel.tsx',
    );
    expect(src).toContain('selectedReusable > 0 && selectedReusable < reusable.length');
  });
});
