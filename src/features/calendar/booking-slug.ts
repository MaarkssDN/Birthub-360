/**
 * Isolamento de slug entre organizações (ressalva G4 Silas).
 *
 * O slug é único global no schema atual. Antes, criar um link com slug já
 * usado por OUTRA organização devolvia 409 nomeando o slug — vazando a
 * existência de link alheio. Agora:
 * - colisão dentro da própria organização: 409 (informação da própria org);
 * - colisão com outra organização: sufixo automático (-2, -3, ...) e a
 *   resposta traz o slug final + `slugAdjusted`, sem confirmar de quem era.
 * Limite honesto: o criador ainda pode inferir a colisão pelo sufixo; o
 * isolamento total exige unicidade composta (organizationId, slug) e URL
 * pública escopada por org — decisão de schema/produto própria.
 */

export interface BookingSlugLookup {
  (slug: string): Promise<{ organizationId: string } | null>;
}

export type BookingSlugResolution =
  | { kind: 'available'; slug: string; slugAdjusted: boolean }
  | { kind: 'conflict-own-org' };

const MAX_SLUG_LENGTH = 50;
const MAX_SUFFIX_ATTEMPTS = 50;

export async function resolveBookingSlug(
  requestedSlug: string,
  organizationId: string,
  lookup: BookingSlugLookup,
): Promise<BookingSlugResolution> {
  const existing = await lookup(requestedSlug);
  if (!existing) return { kind: 'available', slug: requestedSlug, slugAdjusted: false };
  if (existing.organizationId === organizationId) return { kind: 'conflict-own-org' };

  for (let suffix = 2; suffix <= MAX_SUFFIX_ATTEMPTS; suffix += 1) {
    const tail = `-${suffix}`;
    const candidate = `${requestedSlug.slice(0, MAX_SLUG_LENGTH - tail.length)}${tail}`;
    const taken = await lookup(candidate);
    if (!taken) return { kind: 'available', slug: candidate, slugAdjusted: true };
  }
  return { kind: 'conflict-own-org' };
}
