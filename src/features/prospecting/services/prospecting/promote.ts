import type { Prisma } from '@prisma/client';
import {
  fromPrismaCompanyStatus,
  fromPrismaLeadStatus,
  toPrismaLeadStatus,
} from '../../../../lib/enumMap.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import { queueLeadPushToBitrix } from '../../../../lib/queue/bitrixOutbound.queue.js';
import { toDeterministicCnpj } from '../cnpj.util.js';
import { resolveCompanyIdentity } from '../companyIdentity.service.js';
import { enrichCompany } from '../enrichment.service.js';
import type { PromoteInput } from './types.js';

function splitLocation(location?: string | null): { city?: string; state?: string } {
  if (!location) return {};
  const parts = location
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return { city: parts[0], state: parts[1] };
}

/**
 * Localiza uma empresa já cadastrada na organização que corresponda ao candidato — via
 * `resolveCompanyIdentity` (`companyIdentity.service.ts`): CNPJ normalizado+validado como
 * identidade determinística quando disponível, com fallback para a heurística por nome fantasia/
 * razão social só quando não há CNPJ confiável. Evita duplicar empresas ao promover o mesmo
 * candidato mais de uma vez. Ver `companyIdentity.service.ts` para o raciocínio completo (dossiê
 * CPI, DEC-16, opção A) e `tests/integration/prospecting-rls.test.ts` para a cobertura de RLS.
 */
async function findExistingCompany(input: PromoteInput) {
  const { company } = await resolveCompanyIdentity({
    organizationId: input.organizationId,
    cnpj: input.cnpj,
    tradeName: input.tradeName,
    legalName: input.legalName,
  });
  return company;
}

/**
 * Cria (ou reaproveita) Company + Contact + Lead no CRM a partir de um candidato e dispara o
 * enriquecimento real.
 *
 * Não tem fallback silencioso: se qualquer escrita no banco falhar, o erro sobe para a rota (que
 * já trata via `next(error)`). Um fallback aqui já devolveu, no passado, uma empresa/lead
 * inteiramente fabricados com HTTP 201 de sucesso — o usuário via um lead "criado" que nunca foi
 * persistido e sumia na primeira busca real.
 */
export async function promoteToCrm(input: PromoteInput) {
  if (!input.organizationId?.trim() || !input.tradeName?.trim() || !input.source?.trim()) {
    throw new Error('organizationId, tradeName e source são obrigatórios para promover.');
  }
  input = {
    ...input,
    organizationId: input.organizationId.trim(),
    tradeName: input.tradeName.trim(),
    source: input.source.trim(),
  };
  const derivedLocation = splitLocation(input.location);
  const city = input.city || derivedLocation.city || null;
  const state = input.state || derivedLocation.state || null;

  const existing = await findExistingCompany(input);
  const reusedCompany = !!existing;

  const company =
    existing ??
    (await prisma.company.create({
      data: {
        legalName: input.legalName || input.tradeName,
        tradeName: input.tradeName,
        cnpj: toDeterministicCnpj(input.cnpj),
        segment: input.segment,
        size: input.size,
        city,
        state,
        linkedin: input.linkedin || null,
        website: input.website || null,
        phones: input.phone ? [input.phone] : [],
        status: 'Ativo',
        tags: ['Prospecção'],
        organizationId: input.organizationId,
      },
    }));

  if (reusedCompany) {
    const openLead = await prisma.lead.findFirst({
      where: {
        companyId: company.id,
        organizationId: input.organizationId,
        status: { notIn: ['Negocios_Ganhos', 'Negocios_Perdidos', 'Lead_Desqualificado'] },
        deletedAt: null,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { company: true, contact: true, timeline: true },
    });
    if (openLead) {
      return {
        lead: {
          ...openLead,
          status: fromPrismaLeadStatus(openLead.status),
          company: openLead.company
            ? { ...openLead.company, status: fromPrismaCompanyStatus(openLead.company.status) }
            : openLead.company,
        },
        fit: undefined,
        enrichment: null,
        alreadyExists: true,
      };
    }
  }

  let contact = null;
  if (input.contact?.name?.trim()) {
    // Rotulagem LGPD na observação (já que schema é propriedade do Agente 01)
    const isFromProvider =
      input.source.toLowerCase().includes('apollo') ||
      input.source.toLowerCase().includes('hunter');
    const lgpdNote = isFromProvider
      ? `[LGPD] Origem: ${input.source} | Base Legal: Legítimo Interesse (B2B)`
      : `[LGPD] Origem: ${input.source} | Base Legal: Consentimento/Público`;

    contact = await prisma.contact.create({
      data: {
        name: input.contact.name.trim(),
        role: input.contact.role,
        companyId: company.id,
        status: 'Ativo',
        observations: `Contato sugerido — confirmar identidade e dados antes da abordagem.\n${lgpdNote}`,
        organizationId: input.organizationId,
      },
    });
  }

  let enrichmentResult: Awaited<ReturnType<typeof enrichCompany>> | null = null;
  if (input.autoEnrich !== false) {
    try {
      enrichmentResult = await enrichCompany(input.organizationId, company.id, {
        cnpj: company.cnpj || undefined,
        segmentKeywords: input.segment ? [input.segment] : undefined,
        fleetSizeHint: input.size || undefined,
        preFetchedDecisionMakers: input.decisionMakers?.length ? input.decisionMakers : undefined,
      });
    } catch (error: any) {
      // Enriquecimento é um extra sobre um lead já persistido de verdade — sua falha não
      // pode impedir a criação do lead, só deixá-lo sem o fit score automático.
      logger.error({ err: error }, 'Auto-enrichment failed during promote');
    }
  }

  // Enriquecimento nunca pode trocar a empresa do lead: se devolver outra company
  // (bug/cross-tenant), ignora o resultado e usa a company resolvida neste tenant.
  // Enriquecimento sem resultado/company (undefined, null ou objeto parcial) é tratado
  // como ausência de enriquecimento: o lead segue com a company resolvida neste tenant,
  // sem fit automático — nunca quebra a promoção nem troca a empresa do lead.
  const enrichmentCompany = enrichmentResult?.company ?? null;
  const enrichmentMatches =
    enrichmentCompany !== null &&
    enrichmentCompany.id === company.id &&
    (!('organizationId' in enrichmentCompany) ||
      enrichmentCompany.organizationId === input.organizationId);
  const finalCompany = enrichmentMatches && enrichmentCompany ? enrichmentCompany : company;
  const rawFit = enrichmentMatches ? enrichmentResult?.fit : undefined;
  const fit =
    rawFit && Number.isFinite(rawFit.score) && rawFit.score >= 0 && rawFit.score <= 100
      ? rawFit
      : undefined;

  const lead = await prisma.lead.create({
    data: {
      status: toPrismaLeadStatus('Lead Recebido') as unknown as Prisma.LeadCreateInput['status'],
      source: input.source,
      channel: 'Prospecção',
      temperature: fit?.temperature || 'Morno',
      score: fit?.score ?? null,
      companyId: finalCompany.id,
      contactId: contact?.id,
      organizationId: input.organizationId,
      savedSearchId: input.savedSearchId ?? null,
      timeline: {
        create: {
          type: 'creation',
          description: `Lead criado via ${input.source}${enrichmentMatches ? ' — enriquecido automaticamente com dados da Receita Federal' : ''}`,
        },
      },
    },
    include: { company: true, contact: true, timeline: true },
  });

  // Atribuição automática (round-robin) para o lead recém-promovido, alinhado com createLead
  try {
    const { assignLeadRoundRobin } = await import(
      '../../../../shared/services/leadAssignment.service.js'
    );
    const assignedOwner = await assignLeadRoundRobin(input.organizationId, lead.id);
    if (assignedOwner) {
      lead.owner = assignedOwner;
    }
  } catch (err: any) {
    logger.warn(
      { err, leadId: lead.id },
      'Round-robin assignment skipped or failed during promote',
    );
  }

  // Notificação em tempo real via SSE para o CRM board refletir o novo lead e seu score imediatamente
  try {
    const { sseService } = await import('../../../notifications/sse.service.js');
    sseService.notifyCompanyEnriched(input.organizationId, company.id, {
      fit,
      message: `Lead "${company.tradeName || company.legalName}" promovido da Prospecção para o CRM!`,
    });
  } catch {
    // SSE é best-effort
  }

  // Fire-and-forget: Atlas → Bitrix24 é automático (nunca exige clique manual), mas nunca deve
  // atrasar nem derrubar a resposta de criação do lead — pushLeadToBitrix já engole os próprios
  // erros e vira no-op se a organização não tiver Bitrix conectado. O push em si foi movido para uma fila.
  void queueLeadPushToBitrix(input.organizationId, lead.id);

  return {
    lead: {
      ...lead,
      status: fromPrismaLeadStatus(lead.status),
      company: lead.company
        ? { ...lead.company, status: fromPrismaCompanyStatus(lead.company.status) }
        : null,
    },
    fit,
    enrichment: enrichmentMatches ? enrichmentResult : null,
  };
}
