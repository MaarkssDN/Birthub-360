import { describe, expect, it } from 'vitest';
import { getDecisionMakerLinkedInLink } from '../linkedin.js';

describe('decision-maker LinkedIn links', () => {
  it('usa o perfil direto retornado pelo provedor', () => {
    expect(
      getDecisionMakerLinkedInLink({
        name: 'Maria Silva',
        title: 'Diretora de Operações',
        companyName: 'Empresa Exemplo',
        linkedinUrl: 'br.linkedin.com/in/maria-silva',
      }),
    ).toEqual({
      href: 'https://br.linkedin.com/in/maria-silva',
      isDirectProfile: true,
    });
  });

  it('canonicaliza o perfil direto e rejeita slug vazio ou subcaminho', () => {
    expect(
      getDecisionMakerLinkedInLink({
        name: 'Maria Silva',
        companyName: 'Empresa Exemplo',
        linkedinUrl: 'https://www.linkedin.com:8443/in/maria-silva/?trk=public_profile#sobre',
      }),
    ).toEqual({ href: 'https://www.linkedin.com/in/maria-silva', isDirectProfile: true });

    for (const linkedinUrl of [
      'https://www.linkedin.com/in/',
      'https://www.linkedin.com/in/maria-silva/details/experience/',
    ]) {
      expect(
        getDecisionMakerLinkedInLink({
          name: 'Maria Silva',
          companyName: 'Empresa Exemplo',
          linkedinUrl,
        }).isDirectProfile,
      ).toBe(false);
    }
  });

  it('gera uma busca preenchida quando o perfil exato não está disponível', () => {
    const result = getDecisionMakerLinkedInLink({
      name: 'João Souza',
      title: 'Gerente de Logística',
      companyName: 'Rodonaves',
      linkedinUrl: null,
    });

    expect(result.isDirectProfile).toBe(false);
    expect(decodeURIComponent(result.href)).toContain('João Souza Gerente de Logística Rodonaves');
  });

  it('não aceita páginas de empresa ou URLs externas como perfil pessoal', () => {
    const companyPage = getDecisionMakerLinkedInLink({
      name: 'Ana Lima',
      companyName: 'Birth Hub 360',
      linkedinUrl: 'https://www.linkedin.com/company/birthhub360',
    });
    const unsafeUrl = getDecisionMakerLinkedInLink({
      name: 'Ana Lima',
      companyName: 'Birth Hub 360',
      linkedinUrl: 'javascript:alert(1)',
    });

    expect(companyPage.isDirectProfile).toBe(false);
    expect(unsafeUrl.isDirectProfile).toBe(false);
    expect(companyPage.href).toMatch(/^https:\/\/www\.linkedin\.com\/search\/results\/people\//);
    expect(unsafeUrl.href).toMatch(/^https:\/\/www\.linkedin\.com\/search\/results\/people\//);
  });

  it('FIX-PROSPECCAO-37: perfil copiado fullwidth/invisível vira perfil direto limpo', () => {
    for (const linkedinUrl of [
      'ｗｗｗ．ｌｉｎｋｅｄｉｎ．ｃｏｍ／ｉｎ／maria-silva',
      'https://www.linkedin.com/in/maria\u200B-silva',
      '\uFEFFwww.linkedin.com/in/ｍａｒｉａ-silva',
    ]) {
      expect(
        getDecisionMakerLinkedInLink({
          name: 'Maria Silva',
          companyName: 'Empresa Exemplo',
          linkedinUrl,
        }),
      ).toEqual({ href: 'https://www.linkedin.com/in/maria-silva', isDirectProfile: true });
    }

    const search = getDecisionMakerLinkedInLink({
      name: 'Ｍａｒｉａ\u200B Silva',
      companyName: 'Empresa\uFEFF Exemplo',
      linkedinUrl: null,
    });
    expect(search.isDirectProfile).toBe(false);
    expect(decodeURIComponent(search.href)).toContain('Maria Silva Empresa Exemplo');
  });
});
