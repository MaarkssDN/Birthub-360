// Fixtures sintéticas do modo demo (N74, Agente 14 — Bia).
// Nenhum dado pessoal real: nomes genéricos e e-mails no domínio reservado
// `.invalid` (RFC 2606), que nunca entrega nem colide com domínio real.

import type { TenantIdentityInput } from '../../scripts/lib/demoMode.js';

export const demoTenantFixture: TenantIdentityInput & { adminEmail: string } = {
  organizationName: '[DEMO-SYNTHETIC] Empresa Exemplo',
  isDemoFlag: true,
  adminEmail: 'admin-demo@exemplo.invalid',
};

/** Demo identificado só pelo marcador visível (antes da flag no schema). */
export const demoByMarkerOnlyFixture: TenantIdentityInput = {
  organizationName: '[DEMO-SYNTHETIC] Empresa Exemplo',
  isDemoFlag: null,
};

export const realTenantFixture: TenantIdentityInput & { adminEmail: string } = {
  organizationName: 'Empresa Exemplo',
  isDemoFlag: false,
  adminEmail: 'admin@exemplo.invalid',
};

/** Sem flag e sem marcador: não é real por omissão — é desconhecido. */
export const unknownTenantFixture: TenantIdentityInput = {
  organizationName: 'Empresa Exemplo',
  isDemoFlag: null,
};

/** Flag diz real, nome diz demo: conflito para humano resolver. */
export const conflictingTenantFixture: TenantIdentityInput = {
  organizationName: '[DEMO-SYNTHETIC] Empresa Exemplo',
  isDemoFlag: false,
};
