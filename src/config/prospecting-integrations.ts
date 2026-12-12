export type ProspectingProviderMode = 'free' | 'hybrid';

type PaidProspectingKey = 'APOLLO_API_KEY' | 'GOOGLE_MAPS_API_KEY' | 'HUNTER_API_KEY';

export function getProspectingProviderMode(
  environment: NodeJS.ProcessEnv = process.env,
): ProspectingProviderMode {
  return environment.PROSPECTING_PROVIDER_MODE?.trim().toLowerCase() === 'hybrid'
    ? 'hybrid'
    : 'free';
}

/**
 * Paid providers are opt-in. A key alone is not enough to enable a billable
 * integration; PROSPECTING_PROVIDER_MODE must also be set to "hybrid".
 */
export function getPaidProspectingKey(
  name: PaidProspectingKey,
  environment: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (getProspectingProviderMode(environment) !== 'hybrid') return undefined;
  const value = environment[name]?.trim();
  return value || undefined;
}

/**
 * Traduz a `company` do outbound legado (tenant da sessão, já normalizado por
 * `tenantCompany`) para o `organizationId` canônico, pelo mapa explícito
 * OUTBOUND_COMPANY_ORGANIZATION_MAP, no formato `company=organizationId`, separado por vírgula
 * (ex.: `birthhub360=<id cuid da Organization>`). Use o id da Organization, nunca nome ou slug.
 *
 * Fail-closed: sem company, sem mapa ou sem entrada para a company → `null`. Quem chama trata
 * `null` como "tenant sem organização", e o gate de consentimento LGPD bloqueia a IA externa.
 * Entradas malformadas (sem `=`, lado vazio) são ignoradas. A comparação da company ignora
 * maiúsculas e espaços nas pontas; o organizationId é usado como está.
 */
export function getOutboundCompanyOrganizationId(
  company: string | null | undefined,
  environment: NodeJS.ProcessEnv = process.env,
): string | null {
  const key = company?.trim().toLowerCase();
  if (!key) return null;
  const raw = environment.OUTBOUND_COMPANY_ORGANIZATION_MAP?.trim();
  if (!raw) return null;
  for (const entry of raw.split(',')) {
    const separator = entry.indexOf('=');
    if (separator <= 0) continue;
    const mappedCompany = entry.slice(0, separator).trim().toLowerCase();
    const organizationId = entry.slice(separator + 1).trim();
    if (mappedCompany === key && organizationId) return organizationId;
  }
  return null;
}
