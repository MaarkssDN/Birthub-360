/**
 * Slug público da página de privacidade por organização (DSR Fatia 1, Opção B
 * decidida por Marcelo em 2026-12-13). O slug identifica a org na URL pública;
 * a resolução slug -> organizationId acontece SEMPRE no servidor.
 */
export const PRIVACY_SLUG_MIN_LENGTH = 3;
export const PRIVACY_SLUG_MAX_LENGTH = 40;
export const RESERVED_PRIVACY_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'login',
  'privacidade',
  'www',
]);

export type PrivacySlugValidation =
  | { ok: true; slug: string }
  | { ok: false; reason: 'tipo' | 'formato' | 'reservado' };

export function validatePrivacySlug(value: unknown): PrivacySlugValidation {
  if (typeof value !== 'string') return { ok: false, reason: 'tipo' };
  const slug = value.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) {
    return { ok: false, reason: 'formato' };
  }
  if (RESERVED_PRIVACY_SLUGS.has(slug)) return { ok: false, reason: 'reservado' };
  return { ok: true, slug };
}

/** Sugere slug a partir do nome da org; null quando nada válido sobra. */
export function suggestPrivacySlug(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, PRIVACY_SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
  const validated = validatePrivacySlug(slug);
  return validated.ok ? validated.slug : null;
}

export function normalizePrivacySlug(slug: string): string {
  return slug.trim().toLowerCase();
}

export function isReservedPrivacySlug(slug: string): boolean {
  return RESERVED_PRIVACY_SLUGS.has(normalizePrivacySlug(slug));
}

export function privacySlugPath(slug: string): string | null {
  const normalized = normalizePrivacySlug(slug);
  return validatePrivacySlug(normalized).ok ? `/privacidade/${normalized}` : null;
}

export function parsePrivacySlugPath(path: string): string | null {
  const match = /^\/privacidade\/([^/]+)\/?$/.exec(path.trim());
  if (!match) return null;
  const slug = normalizePrivacySlug(match[1]);
  return validatePrivacySlug(slug).ok ? slug : null;
}
