import { describe, expect, it } from 'vitest';
import {
  leadProfileNumber,
  normalizeLeadCompanyProfile,
  normalizeLeadContactProfile,
} from '../leadProfileCopy.js';

describe('normalizeLeadCompanyProfile (FIX-PIPELINES-56)', () => {
  it('website/status em variante casam forma limpa e link não quebra', () => {
    const profile = normalizeLeadCompanyProfile({
      cnpj: '００.０００.０００/０００１-００',
      segment: 'Ｌｏｇíｓｔｉｃａ',
      employeeCount: '４２',
      website: 'ｈｔｔｐｓ://ｅｘｅｍｐｌｏ.test',
      enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ',
      enrichmentSource: 'ｆｏｎｔｅ-ｘ',
      capitalSocial: '１５００',
      googleRating: '４,５',
      googleReviewsCount: '１０',
      technologies: ['Ｒｅａｃｔ', 'React', '\u200b', 'Ｎｏｄｅ'],
    } as never);
    expect(profile.cnpj).toBe('00.000.000/0001-00');
    expect(profile.segment).toBe('Logística');
    expect(profile.employeeCount).toBe(42);
    expect(profile.website).toBe('https://exemplo.test');
    expect(profile.websiteHref).toBe('https://exemplo.test');
    expect(profile.enrichmentStatus).toBe('Enriquecido');
    expect(profile.enrichmentSource).toBe('fonte-x');
    expect(profile.capitalSocial).toBe(1500);
    expect(profile.googleRating).toBe(4.5);
    expect(profile.googleReviewsCount).toBe(10);
    expect(profile.technologies).toEqual(['React', 'Node']);
  });

  it('só-invisível vale ausente e website sem protocolo ganha https limpo', () => {
    const profile = normalizeLeadCompanyProfile({
      cnpj: '\u200b\ufeff',
      segment: '\u00ad',
      website: 'ｅｘｅｍｐｌｏ.test',
      enrichmentStatus: '\u200b',
      technologies: ['\u200b'],
    } as never);
    expect(profile.cnpj).toBeNull();
    expect(profile.segment).toBeNull();
    expect(profile.websiteHref).toBe('https://exemplo.test');
    expect(profile.enrichmentStatus).toBeNull();
    expect(profile.technologies).toEqual([]);
  });
});

describe('normalizeLeadContactProfile (FIX-PIPELINES-56)', () => {
  it('nome/papel/e-mail/telefone em variante casam forma limpa', () => {
    const profile = normalizeLeadContactProfile({
      name: 'Ｍａｒｉａ\u200b Teste',
      role: 'Ｄｉｒｅｔｏｒａ',
      email: 'ＭＡＲＩＡ@ｅｘｅｍｐｌｏ.test',
      phone: '＋５５０００００００００００',
    } as never);
    expect(profile.name).toBe('Maria Teste');
    expect(profile.role).toBe('Diretora');
    expect(profile.email).toBe('maria@exemplo.test');
    expect(profile.phone).toBe('+5500000000000');
  });

  it('só-invisível vale ausente sem inventar nome', () => {
    const profile = normalizeLeadContactProfile({
      name: '\u200b',
      role: '\ufeff',
      email: '\u200b',
      phone: '\u00ad',
    } as never);
    expect(profile).toEqual({ name: '', role: null, email: null, phone: null });
  });
});

describe('leadProfileNumber', () => {
  it('número textual em variante casa; só-invisível/inválido é null', () => {
    expect(leadProfileNumber('１.５００,５０')).toBe(1500.5);
    expect(leadProfileNumber(42)).toBe(42);
    expect(leadProfileNumber('\u200b')).toBeNull();
    expect(leadProfileNumber('abc')).toBeNull();
    expect(leadProfileNumber(null)).toBeNull();
  });
});
