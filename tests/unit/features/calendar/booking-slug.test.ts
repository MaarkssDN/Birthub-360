import { describe, expect, it } from 'vitest';
import { resolveBookingSlug } from '../../../../src/features/calendar/booking-slug';

function lookup(taken: Record<string, string>) {
  return async (slug: string) =>
    taken[slug] ? { organizationId: taken[slug] } : null;
}

describe('resolveBookingSlug — isolamento entre organizações', () => {
  it('slug livre é usado como pedido', async () => {
    await expect(resolveBookingSlug('joao-vendas', 'org-1', lookup({}))).resolves.toEqual({
      kind: 'available',
      slug: 'joao-vendas',
      slugAdjusted: false,
    });
  });

  it('colisão na própria org é conflito (409)', async () => {
    await expect(
      resolveBookingSlug('joao-vendas', 'org-1', lookup({ 'joao-vendas': 'org-1' })),
    ).resolves.toEqual({ kind: 'conflict-own-org' });
  });

  it('colisão com outra org ganha sufixo sem confirmar existência alheia', async () => {
    await expect(
      resolveBookingSlug(
        'joao-vendas',
        'org-1',
        lookup({ 'joao-vendas': 'org-2', 'joao-vendas-2': 'org-3' }),
      ),
    ).resolves.toEqual({ kind: 'available', slug: 'joao-vendas-3', slugAdjusted: true });
  });

  it('sufixo respeita o limite de 50 caracteres do slug', async () => {
    const long = 'a'.repeat(50);
    const result = await resolveBookingSlug(long, 'org-1', lookup({ [long]: 'org-2' }));
    expect(result.kind).toBe('available');
    if (result.kind === 'available') expect(result.slug.length).toBeLessThanOrEqual(50);
  });
});
