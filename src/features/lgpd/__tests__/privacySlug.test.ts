import { describe, expect, it } from 'vitest';
import { validatePrivacySlug } from '../privacySlug.js';

describe('validatePrivacySlug (DSR Fatia 1)', () => {
  it('aceita slug válido e normaliza caixa/espaços', () => {
    expect(validatePrivacySlug(' Empresa-A ')).toEqual({ ok: true, slug: 'empresa-a' });
  });

  it('rejeita reservado, curto, underscore e não-string', () => {
    expect(validatePrivacySlug('admin')).toEqual({ ok: false, reason: 'reservado' });
    expect(validatePrivacySlug('ab')).toEqual({ ok: false, reason: 'formato' });
    expect(validatePrivacySlug('empresa_a')).toEqual({ ok: false, reason: 'formato' });
    expect(validatePrivacySlug(undefined)).toEqual({ ok: false, reason: 'tipo' });
  });

  it('rejeita hífen nas pontas e slug longo demais', () => {
    expect(validatePrivacySlug('-empresa').ok).toBe(false);
    expect(validatePrivacySlug('empresa-').ok).toBe(false);
    expect(validatePrivacySlug('a'.repeat(41)).ok).toBe(false);
  });
});

import { suggestPrivacySlug } from '../privacySlug.js';

describe('suggestPrivacySlug', () => {
  it('remove acentos e símbolos', () => {
    expect(suggestPrivacySlug('Clínica São José!')).toBe('clinica-sao-jose');
    expect(suggestPrivacySlug('!!!')).toBeNull();
    expect(suggestPrivacySlug('Admin')).toBeNull();
  });
});


import { RESERVED_PRIVACY_SLUGS } from '../privacySlug.js';

describe('RESERVED_PRIVACY_SLUGS', () => {
  it('contém os reservados do canal público', () => {
    expect([...RESERVED_PRIVACY_SLUGS]).toContain('privacidade');
    expect(RESERVED_PRIVACY_SLUGS.size).toBe(6);
  });
});

import { PRIVACY_SLUG_MAX_LENGTH, PRIVACY_SLUG_MIN_LENGTH } from '../privacySlug.js';

describe('tamanhos do privacySlug', () => {
  it('mínimo 3 e máximo 40', () => {
    expect(PRIVACY_SLUG_MIN_LENGTH).toBe(3);
    expect(PRIVACY_SLUG_MAX_LENGTH).toBe(40);
  });
});

import { isReservedPrivacySlug } from '../privacySlug.js';

describe('isReservedPrivacySlug', () => {
  it('reconhece reservado normalizando e rejeita livre', () => {
    expect(isReservedPrivacySlug(' Admin ')).toBe(true);
    expect(isReservedPrivacySlug('clinica-x')).toBe(false);
  });
});

import { privacySlugPath } from '../privacySlug.js';

describe('privacySlugPath', () => {
  it('monta caminho válido e rejeita reservado', () => {
    expect(privacySlugPath('Clinica-X')).toBe('/privacidade/clinica-x');
    expect(privacySlugPath('admin')).toBeNull();
  });
});

import { parsePrivacySlugPath } from '../privacySlug.js';

describe('parsePrivacySlugPath', () => {
  it('extrai slug válido e rejeita caminho inválido', () => {
    expect(parsePrivacySlugPath('/privacidade/clinica-x/')).toBe('clinica-x');
    expect(parsePrivacySlugPath('/privacidade/admin')).toBeNull();
    expect(parsePrivacySlugPath('/outro/clinica-x')).toBeNull();
  });
});
