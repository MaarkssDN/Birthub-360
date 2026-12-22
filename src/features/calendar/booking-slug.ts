/**
 * Unicidade composta do slug de booking (ressalva G4 Silas, Otto 45).
 *
 * O slug é único por organização — @@unique([organizationId, slug]) no
 * schema — e não mais global. Consequências:
 * - o mesmo slug pode coexistir em organizações diferentes, sem sufixo
 *   automático e sem vazar existência de link alheio;
 * - colisão dentro da própria organização continua 409;
 * - a URL pública canônica é escopada por org
 *   (/book/org/:organizationId/:slug); a rota legada /book/:slug só
 *   resolve quando o slug é inequívoco (exatamente um link).
 */

export interface BookingSlugLookup {
  (organizationId: string, slug: string): Promise<{ id: string } | null>;
}

export type BookingSlugResolution =
  | { kind: 'available'; slug: string; slugAdjusted: boolean }
  | { kind: 'conflict-own-org' };

export async function resolveBookingSlug(
  requestedSlug: string,
  organizationId: string,
  lookup: BookingSlugLookup,
): Promise<BookingSlugResolution> {
  const existing = await lookup(organizationId, requestedSlug);
  if (existing) return { kind: 'conflict-own-org' };
  return { kind: 'available', slug: requestedSlug, slugAdjusted: false };
}

/** Caminho público canônico, escopado pela organização dona do link. */
export function publicBookingPath(organizationId: string, slug: string): string {
  return `/book/org/${organizationId}/${slug}`;
}
