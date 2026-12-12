import { describe, expect, it } from 'vitest';
import {
  getOutboundCompanyOrganizationId,
  getPaidProspectingKey,
  getProspectingProviderMode,
} from '../../../src/config/prospecting-integrations';

describe('prospecting integrations', () => {
  it('defaults to free mode', () => {
    expect(getProspectingProviderMode({})).toBe('free');
  });

  it('blocks paid keys in free mode', () => {
    expect(
      getPaidProspectingKey('APOLLO_API_KEY', {
        PROSPECTING_PROVIDER_MODE: 'free',
        APOLLO_API_KEY: 'trial-key',
      }),
    ).toBeUndefined();
  });

  it('returns configured keys only in hybrid mode', () => {
    expect(
      getPaidProspectingKey('APOLLO_API_KEY', {
        PROSPECTING_PROVIDER_MODE: 'hybrid',
        APOLLO_API_KEY: ' trial-key ',
      }),
    ).toBe('trial-key');
  });
});

describe('getOutboundCompanyOrganizationId', () => {
  const map = { OUTBOUND_COMPANY_ORGANIZATION_MAP: 'birthhub360=org-bh360, Acme = org-acme' };

  it('traduz a company mapeada para o organizationId', () => {
    expect(getOutboundCompanyOrganizationId('birthhub360', map)).toBe('org-bh360');
    expect(getOutboundCompanyOrganizationId(' ACME ', map)).toBe('org-acme');
  });

  it('falha fechado: company fora do mapa, vazia ou sem mapa devolve null', () => {
    expect(getOutboundCompanyOrganizationId('outra', map)).toBeNull();
    expect(getOutboundCompanyOrganizationId('', map)).toBeNull();
    expect(getOutboundCompanyOrganizationId(undefined, map)).toBeNull();
    expect(getOutboundCompanyOrganizationId('birthhub360', {})).toBeNull();
    expect(
      getOutboundCompanyOrganizationId('birthhub360', { OUTBOUND_COMPANY_ORGANIZATION_MAP: ' ' }),
    ).toBeNull();
  });

  it('ignora entradas malformadas sem liberar nada', () => {
    const env = { OUTBOUND_COMPANY_ORGANIZATION_MAP: 'birthhub360,=org-x,acme=,beta=org-beta' };
    expect(getOutboundCompanyOrganizationId('birthhub360', env)).toBeNull();
    expect(getOutboundCompanyOrganizationId('acme', env)).toBeNull();
    expect(getOutboundCompanyOrganizationId('beta', env)).toBe('org-beta');
  });

  it('não aceita curinga: `*` no mapa não vira organização', () => {
    expect(
      getOutboundCompanyOrganizationId('birthhub360', { OUTBOUND_COMPANY_ORGANIZATION_MAP: '*' }),
    ).toBeNull();
  });
});
