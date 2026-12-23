import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const virtual = readFileSync('src/components/ui/VirtualTable.tsx', 'utf8');
const palette = readFileSync('src/components/ui/CommandPalette.tsx', 'utf8');

describe('loading aria-busy/status (id4104)', () => {
  it('VirtualTable anuncia carregamento e esconde skeleton', () => {
    expect(virtual).toContain('aria-busy={loading || undefined}');
    expect(virtual).toContain('role="status"');
    expect(virtual).toContain('Carregando dados…');
    expect(virtual).toContain('aria-hidden={isLoading || undefined}');
    expect(virtual).toContain('aria-rowcount={loading ? undefined : rowCount + 1}');
  });

  it('CommandPalette anuncia busca e spinner decorativo', () => {
    expect(palette).toContain('aria-busy={entityLoading || undefined}');
    expect(palette).toContain('<Loader2 aria-hidden="true"');
    expect(palette).toContain('role="status"');
    expect(palette).toContain('Buscando…');
  });
});
