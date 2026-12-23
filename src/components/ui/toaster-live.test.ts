import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Ressalva id3734: o container do Toaster só nascia com toast presente
// (return null sem toasts), então a região live não existia antes do
// conteúdo e o anúncio podia não ser registrado pela tecnologia assistiva.
const source = readFileSync('src/components/ui/Toaster.tsx', 'utf8');

describe('Toaster região live persistente (id3734)', () => {
  it('não retorna null sem toasts', () => {
    expect(source).not.toContain('if (toasts.length === 0) return null;');
  });

  it('monta região polite persistente sr-only', () => {
    expect(source).toContain(
      '<div role="status" aria-live="polite" aria-atomic="true" className="sr-only">',
    );
  });

  it('monta região assertive persistente sr-only', () => {
    expect(source).toContain(
      '<div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">',
    );
  });

  it('anuncia erro na região assertive e demais na polite, chave por id', () => {
    expect(source).toContain("message.kind === 'error'");
    expect(source).toContain('<span key={announcements.assertive.id}>');
    expect(source).toContain('<span key={announcements.polite.id}>');
  });

  it('toast visual não duplica role/aria-live', () => {
    expect(source).not.toContain("role={t.kind === 'error' ? 'alert' : 'status'}");
  });
});
