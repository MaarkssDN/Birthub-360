import type { Lead } from '../../../types/index.js';
import { cleanKanbanLeadCopyText } from './kanbanLeadCopy.js';

/**
 * FIX-PIPELINES-56: as seções de perfil do drawer (empresa/contato) exibiam cru o
 * snapshot recebido — website em variante não casava o `startsWith('http')` e o link
 * saía quebrado (`https://ｈｔｔｐｓ://…`), e-mail/telefone em variante iam crus ao
 * mailto/tel, status de enriquecimento em variante perdia o domínio/cor, campo
 * só-invisível renderizava em branco como se presente, tecnologia nas duas grafias
 * duplicava o chip e número textual em variante não formatava. Rótulo, link e
 * domínio casam a forma limpa (NFKC dobra fullwidth/NBSP, zero-width/BOM/hífen
 * suave removidos); só-invisível vale como ausente, sem inventar valor.
 */
export const cleanLeadProfileCopyText = cleanKanbanLeadCopyText;

type LeadCompany = NonNullable<Lead['company']>;
type LeadContact = NonNullable<Lead['contact']>;

function cleanOptional(value: unknown): string | null {
  return typeof value === 'string' ? cleanLeadProfileCopyText(value) || null : null;
}

export function leadProfileNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const clean = cleanLeadProfileCopyText(value).replace(/\s/g, '');
  if (!clean) return null;
  // pt-BR: ponto de milhar e vírgula decimal; sem vírgula, ponto é decimal.
  const normalized = clean.includes(',') ? clean.replace(/\./g, '').replace(',', '.') : clean;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface LeadCompanyProfile {
  cnpj: string | null;
  segment: string | null;
  employeeCount: number | null;
  website: string | null;
  websiteHref: string | null;
  enrichmentStatus: string | null;
  enrichmentSource: string | null;
  capitalSocial: number | null;
  googleRating: number | null;
  googleReviewsCount: number | null;
  technologies: string[];
}

export function normalizeLeadCompanyProfile(company: LeadCompany): LeadCompanyProfile {
  const raw = company as unknown as Record<string, unknown>;
  const website = cleanOptional(raw.website);
  const technologies: string[] = [];
  if (Array.isArray(raw.technologies)) {
    for (const tech of raw.technologies) {
      const clean = cleanOptional(tech);
      if (clean && !technologies.includes(clean)) technologies.push(clean);
    }
  }
  return {
    cnpj: cleanOptional(raw.cnpj),
    segment: cleanOptional(raw.segment),
    employeeCount: leadProfileNumber(raw.employeeCount),
    website,
    websiteHref: website ? (/^https?:\/\//i.test(website) ? website : `https://${website}`) : null,
    enrichmentStatus: cleanOptional(raw.enrichmentStatus),
    enrichmentSource: cleanOptional(raw.enrichmentSource),
    capitalSocial: leadProfileNumber(raw.capitalSocial),
    googleRating: leadProfileNumber(raw.googleRating),
    googleReviewsCount: leadProfileNumber(raw.googleReviewsCount),
    technologies,
  };
}

export interface LeadContactProfile {
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
}

export function normalizeLeadContactProfile(contact: LeadContact): LeadContactProfile {
  const raw = contact as unknown as Record<string, unknown>;
  const email = cleanOptional(raw.email);
  return {
    name: cleanLeadProfileCopyText(typeof raw.name === 'string' ? raw.name : ''),
    role: cleanOptional(raw.role),
    email: email ? email.toLowerCase() : null,
    phone: cleanOptional(raw.phone),
  };
}
