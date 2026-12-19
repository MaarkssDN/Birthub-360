import { describe, expect, it } from 'vitest';
import { publicBookingPath, resolveBookingSlug } from '../../../../src/features/calendar/booking-slug';

// Lookup escopado: chave é (organizationId, slug), como o @@unique composto.
function lookup(taken: Array<[string, string]>) {
  return async (organizationId: string, slug: string) =>
    taken.some(([org, s]) => org === organizationId && s === slug) ? { id: 'link-x' } : null;
}

describe('resolveBookingSlug — unicidade composta (organizationId, slug)', () => {
  it('slug livre na org é usado como pedido', async () => {
    await expect(resolveBookingSlug('joao-vendas', 'org-1', lookup([]))).resolves.toEqual({
      kind: 'available',
      slug: 'joao-vendas',
      slugAdjusted: false,
    });
  });

  it('mesmo slug em outra organização coexiste, sem sufixo nem vazamento', async () => {
    await expect(
      resolveBookingSlug('joao-vendas', 'org-1', lookup([['org-2', 'joao-vendas']])),
    ).resolves.toEqual({ kind: 'available', slug: 'joao-vendas', slugAdjusted: false });
  });

  it('colisão na própria org é conflito (409)', async () => {
    await expect(
      resolveBookingSlug('joao-vendas', 'org-1', lookup([['org-1', 'joao-vendas']])),
    ).resolves.toEqual({ kind: 'conflict-own-org' });
  });

  it('URL pública canônica é escopada pela organização', () => {
    expect(publicBookingPath('org-1', 'joao-vendas')).toBe('/book/org/org-1/joao-vendas');
    expect(publicBookingPath('org-2', 'joao-vendas')).toBe('/book/org/org-2/joao-vendas');
  });
});
