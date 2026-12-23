import { contactSearchIndexClauses } from '../../../lib/crypto/piiIndex.js';
import { prisma } from '../../../lib/prisma.js';
import { cleanLeadLookupQuery, parseLeadLookupQuery } from '../application/leadLookup.js';
import type { WhatsAppMessageTiming } from '../application/whatsappResponseTime.js';
import type {
  AddTranscriptSegmentInput,
  CompleteAudioUploadInput,
  ConversationFilter,
  ConversationStateDTO,
  CopilotoBitrixFieldMappingDTO,
  CopilotoCoachingEvaluationDTO,
  CopilotoConsentRecordDTO,
  CopilotoConsentStatus,
  CopilotoConversationDetailDTO,
  CopilotoConversationDTO,
  CopilotoConversationStatus,
  CopilotoCrmEntityType,
  CopilotoCrmFieldSuggestionDTO,
  CopilotoDealHealthSnapshotDTO,
  CopilotoIaRepository,
  CopilotoInsightDTO,
  CopilotoSuggestionStatus,
  CopilotoTranscriptSegmentDTO,
  CreateCoachingEvaluationInput,
  CreateConversationInput,
  CreateCrmFieldSuggestionInput,
  CreateDealHealthSnapshotInput,
  CreateInsightInput,
  LeadLookupResultDTO,
  RecordConsentInput,
  UpsertBitrixFieldMappingInput,
} from '../domain/CopilotoIa.js';

const CONVERSATION_DETAIL_INCLUDE = {
  transcriptSegments: { orderBy: { startMs: 'asc' as const } },
  insights: { orderBy: { createdAt: 'asc' as const } },
  crmFieldSuggestions: { orderBy: { createdAt: 'asc' as const } },
  consentRecords: { orderBy: { createdAt: 'asc' as const } },
};

// FIX-LEADS-68: mesma fronteira para os demais métodos — chamador direto (importação/IA/job)
// pode trazer organização/id de conversa/lead/empresa/contato com artefato de cópia
// (fullwidth/invisível); casa a forma limpa gravada. Leitura só-invisível vale ausente sem
// consultar tenant fantasma; escrita com id obrigatório só-invisível falha explícito sem gravar;
// id opcional só-invisível vale ausente (não inventa vínculo).
const cleanId = cleanLeadLookupQuery;

function requireId(raw: string, field: string): string {
  const value = cleanId(raw);
  if (!value) throw new Error(`${field} inválido: id só com artefato invisível de cópia`);
  return value;
}

function optionalId(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  return cleanId(raw) || undefined;
}

function cleanIds(raw: string[] | undefined): string[] {
  return [...new Set((raw ?? []).map(cleanId).filter(Boolean))];
}

export class PrismaCopilotoIaRepository implements CopilotoIaRepository {
  // Fronteira do repositório: chamador direto (importação/IA/job) pode trazer organização/id/
  // nome com artefato de cópia (fullwidth/invisível) — casa a forma limpa gravada; só-invisível
  // vale ausente e não consulta tenant fantasma (fail-closed, sem inventar id).
  async leadExists(rawOrganizationId: string, rawId: string): Promise<boolean> {
    const organizationId = cleanLeadLookupQuery(rawOrganizationId);
    const id = cleanLeadLookupQuery(rawId);
    if (!organizationId || !id) return false;
    const count = await prisma.lead.count({ where: { id, organizationId } });
    return count > 0;
  }

  async leadOwnership(
    organizationId: string,
    leadId: string,
    userId: string,
  ): Promise<'missing' | 'own' | 'other'> {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { owner: true },
    });
    if (!lead) return 'missing';
    if (lead.owner === userId) return 'own';
    if (lead.owner) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      if (user?.name && user.name === lead.owner) return 'own';
    }
    return 'other';
  }

  async companyExists(organizationId: string, id: string): Promise<boolean> {
  async companyExists(rawOrganizationId: string, rawId: string): Promise<boolean> {
    const organizationId = cleanLeadLookupQuery(rawOrganizationId);
    const id = cleanLeadLookupQuery(rawId);
    if (!organizationId || !id) return false;
    const count = await prisma.company.count({ where: { id, organizationId } });
    return count > 0;
  }

  async contactExists(rawOrganizationId: string, rawId: string): Promise<boolean> {
    const organizationId = cleanLeadLookupQuery(rawOrganizationId);
    const id = cleanLeadLookupQuery(rawId);
    if (!organizationId || !id) return false;
    const count = await prisma.contact.count({ where: { id, organizationId } });
    return count > 0;
  }

  async findLeadByLookup(
    rawOrganizationId: string,
    query: string,
  ): Promise<LeadLookupResultDTO | null> {
    const organizationId = cleanLeadLookupQuery(rawOrganizationId);
    if (!organizationId || !cleanLeadLookupQuery(query)) return null;
    const parsed = parseLeadLookupQuery(query);
    const include = { company: true, contact: true } as const;

    let lead: {
      id: string;
      title: string | null;
      company: { tradeName: string | null; legalName: string | null } | null;
      contact: { name: string | null } | null;
    } | null;

    if (parsed.type === 'bitrix') {
      lead = await prisma.lead.findFirst({
        where: { organizationId, OR: [{ bitrixLeadId: parsed.id }, { bitrixDealId: parsed.id }] },
        include,
        orderBy: { updatedAt: 'desc' },
      });
    } else if (parsed.type === 'email') {
      // `contactSearchIndexClauses` também gera cláusula de telefone quando o texto tem dígitos
      // suficientes — aqui só o e-mail interessa (o telefone não é uma forma de lookup pedida),
      // então filtra pela chave certa em vez de aceitar qualquer cláusula que a função devolver.
      const emailClauses = contactSearchIndexClauses(parsed.value).filter(
        (clause) => 'emailIndex' in clause,
      );
      const contact =
        emailClauses.length > 0
          ? await prisma.contact.findFirst({ where: { organizationId, OR: emailClauses } })
          : null;
      lead = contact
        ? await prisma.lead.findFirst({
            where: { organizationId, contactId: contact.id },
            include,
            orderBy: { updatedAt: 'desc' },
          })
        : null;
    } else {
      lead = await prisma.lead.findFirst({
        where: { organizationId, id: parsed.value },
        include,
      });
    }

    if (!lead) return null;
    return {
      id: lead.id,
      title: lead.title,
      companyName: lead.company?.tradeName ?? lead.company?.legalName ?? null,
      contactName: lead.contact?.name ?? null,
    };
  }

  async searchLeadsByName(
    rawOrganizationId: string,
    rawQuery: string,
    limit: number,
    ownerUserId?: string,
  ): Promise<LeadLookupResultDTO[]> {
    // Mesmo critério de leadOwnership: dono por User.id ou nome legado Bitrix. O nome só é
    // aceito de usuário da mesma organização; sem isso, só o id casa (fail-closed).
    let ownerValues: string[] | undefined;
    if (ownerUserId) {
      const user = await prisma.user.findFirst({
        where: { id: ownerUserId, organizationId },
        select: { name: true },
      });
      ownerValues = user?.name ? [ownerUserId, user.name] : [ownerUserId];
    }
    const organizationId = cleanLeadLookupQuery(rawOrganizationId);
    const query = cleanLeadLookupQuery(rawQuery);
    if (!organizationId || !query) return [];
    const leads = await prisma.lead.findMany({
      where: {
        organizationId,
        ...(ownerValues ? { owner: { in: ownerValues } } : {}),
        OR: [
          { title: { contains: query, mode: 'insensitive' } },
          { contact: { name: { contains: query, mode: 'insensitive' } } },
          { company: { tradeName: { contains: query, mode: 'insensitive' } } },
          { company: { legalName: { contains: query, mode: 'insensitive' } } },
        ],
      },
      include: { company: true, contact: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return leads.map((lead) => ({
      id: lead.id,
      title: lead.title,
      companyName: lead.company?.tradeName ?? lead.company?.legalName ?? null,
      contactName: lead.contact?.name ?? null,
    }));
  }

  async createConversation(
    rawOrganizationId: string,
    data: CreateConversationInput & { consentStatus: CopilotoConsentStatus; createdBy?: string },
  ): Promise<CopilotoConversationDTO> {
    return prisma.copilotoConversation.create({
      data: {
        organizationId: requireId(rawOrganizationId, 'organizationId'),
        source: data.source,
        title: data.title,
        externalMeetingId: optionalId(data.externalMeetingId),
        leadId: optionalId(data.leadId),
        companyId: optionalId(data.companyId),
        contactId: optionalId(data.contactId),
        consentStatus: data.consentStatus,
        createdBy: optionalId(data.createdBy),
      },
    });
  }

  async getConversationState(
    rawOrganizationId: string,
    rawId: string,
  ): Promise<ConversationStateDTO | null> {
    const organizationId = cleanId(rawOrganizationId);
    const id = cleanId(rawId);
    if (!organizationId || !id) return null;
    return prisma.copilotoConversation.findFirst({
      where: { id, organizationId },
      select: {
        status: true,
        consentStatus: true,
        title: true,
        audioObjectKey: true,
        audioMimeType: true,
        leadId: true,
        createdBy: true,
      },
    });
  }

  async getConversationById(
    rawOrganizationId: string,
    rawId: string,
  ): Promise<CopilotoConversationDetailDTO | null> {
    const organizationId = cleanId(rawOrganizationId);
    const id = cleanId(rawId);
    if (!organizationId || !id) return null;
    return prisma.copilotoConversation.findFirst({
      where: { id, organizationId },
      include: CONVERSATION_DETAIL_INCLUDE,
    }) as Promise<CopilotoConversationDetailDTO | null>;
  }

  async listConversations(
    rawOrganizationId: string,
    filter: ConversationFilter,
  ): Promise<CopilotoConversationDTO[]> {
    const organizationId = cleanId(rawOrganizationId);
    // Filtro informado mas só-invisível não pode virar "sem filtro" (alargaria a lista).
    const leadId = optionalId(filter.leadId);
    const companyId = optionalId(filter.companyId);
    const contactId = optionalId(filter.contactId);
    if (
      !organizationId ||
      (filter.leadId !== undefined && !leadId) ||
      (filter.companyId !== undefined && !companyId) ||
      (filter.contactId !== undefined && !contactId)
    ) {
      return [];
    }
    return prisma.copilotoConversation.findMany({
      where: {
        organizationId,
        createdBy: filter.createdBy,
        status: filter.status,
        leadId,
        companyId,
        contactId,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateConversationStatus(
    rawOrganizationId: string,
    rawId: string,
    data: { status: CopilotoConversationStatus; startedAt?: Date; endedAt?: Date },
  ): Promise<CopilotoConversationDTO> {
    return prisma.copilotoConversation.update({
      where: {
        id: requireId(rawId, 'id'),
        organizationId: requireId(rawOrganizationId, 'organizationId'),
      },
      data,
    });
  }

  async updateConversationConsentStatus(
    rawOrganizationId: string,
    rawId: string,
    consentStatus: CopilotoConsentStatus,
  ): Promise<CopilotoConversationDTO> {
    return prisma.copilotoConversation.update({
      where: {
        id: requireId(rawId, 'id'),
        organizationId: requireId(rawOrganizationId, 'organizationId'),
      },
      data: { consentStatus },
    });
  }

  async updateConversationAudio(
    rawOrganizationId: string,
    rawId: string,
    data: CompleteAudioUploadInput,
  ): Promise<CopilotoConversationDTO> {
    const current = await prisma.copilotoConversation.findFirst({
      where: { id, organizationId },
      select: { audioObjectKey: true },
    });
    // Áudio novo invalida o checkpoint da transcrição anterior: sem isso,
    // retry reusava segmentos/texto vazio do áudio antigo como se fosse
    // do novo. Segmentos/insights antigos seguem persistidos (limpeza é
    // decisão de retenção), mas o checkpoint de conclusão é zerado.
    const audioChanged = current !== null && current.audioObjectKey !== data.objectKey;
    return prisma.copilotoConversation.update({
      where: {
        id: requireId(rawId, 'id'),
        organizationId: requireId(rawOrganizationId, 'organizationId'),
      },
      data: {
        audioObjectKey: data.objectKey,
        audioMimeType: data.mimeType,
        audioSizeBytes: data.sizeBytes,
        audioDurationMs: data.durationMs,
        ...(audioChanged
          ? { transcriptionCompletedAt: null, transcriptionError: null }
          : {}),
      },
    });
  }

  async updateTranscriptionStatus(
    rawOrganizationId: string,
    rawId: string,
    data: {
      transcriptionStartedAt?: Date;
      transcriptionCompletedAt?: Date | null;
      transcriptionError?: string | null;
    },
  ): Promise<CopilotoConversationDTO> {
    return prisma.copilotoConversation.update({
      where: {
        id: requireId(rawId, 'id'),
        organizationId: requireId(rawOrganizationId, 'organizationId'),
      },
      data,
    });
  }

  async createConsentRecord(
    rawOrganizationId: string,
    rawConversationId: string,
    data: RecordConsentInput,
  ): Promise<CopilotoConsentRecordDTO> {
    const now = new Date();
    return prisma.copilotoConsentRecord.create({
      data: {
        organizationId: requireId(rawOrganizationId, 'organizationId'),
        conversationId: requireId(rawConversationId, 'conversationId'),
        method: data.method,
        textVersion: data.textVersion,
        actorId: optionalId(data.actorId),
        grantedAt: data.granted ? now : null,
        declinedAt: data.granted ? null : now,
      },
    });
  }

  async addTranscriptSegments(
    rawOrganizationId: string,
    rawConversationId: string,
    segments: AddTranscriptSegmentInput[],
  ): Promise<CopilotoTranscriptSegmentDTO[]> {
    const organizationId = requireId(rawOrganizationId, 'organizationId');
    const conversationId = requireId(rawConversationId, 'conversationId');
    await prisma.copilotoTranscriptSegment.createMany({
      data: segments.map((segment) => ({
        organizationId,
        conversationId,
        speakerLabel: segment.speakerLabel,
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: segment.text,
        confidence: segment.confidence,
      })),
    });
    return prisma.copilotoTranscriptSegment.findMany({
      where: { organizationId, conversationId },
      orderBy: { startMs: 'asc' },
    });
  }

  async listTranscriptSegmentIds(
    rawOrganizationId: string,
    rawConversationId: string,
  ): Promise<string[]> {
    const organizationId = cleanId(rawOrganizationId);
    const conversationId = cleanId(rawConversationId);
    if (!organizationId || !conversationId) return [];
    const rows = await prisma.copilotoTranscriptSegment.findMany({
      where: { organizationId, conversationId },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async createInsight(
    rawOrganizationId: string,
    rawConversationId: string,
    data: CreateInsightInput,
  ): Promise<CopilotoInsightDTO> {
    return prisma.copilotoInsight.create({
      data: {
        organizationId: requireId(rawOrganizationId, 'organizationId'),
        conversationId: requireId(rawConversationId, 'conversationId'),
        type: data.type,
        valueJson: data.valueJson as never,
        confidence: data.confidence,
        evidenceSegmentIds: cleanIds(data.evidenceSegmentIds),
      },
    });
  }

  async listInsights(
    rawOrganizationId: string,
    rawConversationId: string,
  ): Promise<CopilotoInsightDTO[]> {
    const organizationId = cleanId(rawOrganizationId);
    const conversationId = cleanId(rawConversationId);
    if (!organizationId || !conversationId) return [];
    return prisma.copilotoInsight.findMany({
      where: { organizationId, conversationId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createCrmFieldSuggestion(
    rawOrganizationId: string,
    rawConversationId: string,
    data: CreateCrmFieldSuggestionInput,
  ): Promise<CopilotoCrmFieldSuggestionDTO> {
    return prisma.copilotoCrmFieldSuggestion.create({
      data: {
        organizationId: requireId(rawOrganizationId, 'organizationId'),
        conversationId: requireId(rawConversationId, 'conversationId'),
        entityType: data.entityType,
        entityId: requireId(data.entityId, 'entityId'),
        fieldCode: requireId(data.fieldCode, 'fieldCode'),
        previousValue: data.previousValue,
        suggestedValue: data.suggestedValue,
        confidence: data.confidence,
      },
    });
  }

  async getCrmFieldSuggestionById(
    rawOrganizationId: string,
    rawId: string,
  ): Promise<CopilotoCrmFieldSuggestionDTO | null> {
    const organizationId = cleanId(rawOrganizationId);
    const id = cleanId(rawId);
    if (!organizationId || !id) return null;
    return prisma.copilotoCrmFieldSuggestion.findFirst({ where: { id, organizationId } });
  }

  async updateCrmFieldSuggestionStatus(
    rawOrganizationId: string,
    rawId: string,
    data: {
      status: CopilotoSuggestionStatus;
      approvedBy?: string;
      approvedAt?: Date;
      writebackAt?: Date;
      writebackError?: string | null;
    },
  ): Promise<CopilotoCrmFieldSuggestionDTO> {
    return prisma.copilotoCrmFieldSuggestion.update({
      where: {
        id: requireId(rawId, 'id'),
        organizationId: requireId(rawOrganizationId, 'organizationId'),
      },
      data: { ...data, approvedBy: optionalId(data.approvedBy) },
    });
  }

  async createDealHealthSnapshot(
    rawOrganizationId: string,
    data: CreateDealHealthSnapshotInput,
  ): Promise<CopilotoDealHealthSnapshotDTO> {
    return prisma.copilotoDealHealthSnapshot.create({
      data: {
        organizationId: requireId(rawOrganizationId, 'organizationId'),
        leadId: requireId(data.leadId, 'leadId'),
        score: data.score,
        factorsJson: data.factorsJson as never,
        forecastProbabilityAi: data.forecastProbabilityAi,
        forecastReasons: data.forecastReasons ?? [],
        churnRiskScore: data.churnRiskScore,
        churnFactorsJson: (data.churnFactorsJson ?? undefined) as never,
      },
    });
  }

  async listDealHealthSnapshots(
    rawOrganizationId: string,
    rawLeadId: string,
  ): Promise<CopilotoDealHealthSnapshotDTO[]> {
    const organizationId = cleanId(rawOrganizationId);
    const leadId = cleanId(rawLeadId);
    if (!organizationId || !leadId) return [];
    return prisma.copilotoDealHealthSnapshot.findMany({
      where: { organizationId, leadId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async upsertBitrixFieldMapping(
    rawOrganizationId: string,
    data: UpsertBitrixFieldMappingInput,
  ): Promise<CopilotoBitrixFieldMappingDTO> {
    const organizationId = requireId(rawOrganizationId, 'organizationId');
    const semanticField = requireId(data.semanticField, 'semanticField');
    const bitrixFieldCode = requireId(data.bitrixFieldCode, 'bitrixFieldCode');
    return prisma.copilotoBitrixFieldMapping.upsert({
      where: {
        organizationId_entityType_semanticField: {
          organizationId,
          entityType: data.entityType,
          semanticField,
        },
      },
      create: {
        organizationId,
        entityType: data.entityType,
        semanticField,
        bitrixFieldCode,
      },
      update: { bitrixFieldCode },
    });
  }

  async listBitrixFieldMappings(
    rawOrganizationId: string,
  ): Promise<CopilotoBitrixFieldMappingDTO[]> {
    const organizationId = cleanId(rawOrganizationId);
    if (!organizationId) return [];
    return prisma.copilotoBitrixFieldMapping.findMany({
      where: { organizationId },
      orderBy: [{ entityType: 'asc' }, { semanticField: 'asc' }],
    });
  }

  async deleteBitrixFieldMapping(rawOrganizationId: string, rawId: string): Promise<void> {
    const organizationId = cleanId(rawOrganizationId);
    const id = cleanId(rawId);
    if (!organizationId || !id) return;
    await prisma.copilotoBitrixFieldMapping.deleteMany({ where: { id, organizationId } });
  }

  async getBitrixFieldCode(
    rawOrganizationId: string,
    entityType: CopilotoCrmEntityType,
    rawSemanticField: string,
  ): Promise<string | null> {
    const organizationId = cleanId(rawOrganizationId);
    const semanticField = cleanId(rawSemanticField);
    if (!organizationId || !semanticField) return null;
    const mapping = await prisma.copilotoBitrixFieldMapping.findFirst({
      where: { organizationId, entityType, semanticField },
      select: { bitrixFieldCode: true },
    });
    return mapping?.bitrixFieldCode ?? null;
  }

  async getLeadBitrixId(rawOrganizationId: string, rawLeadId: string): Promise<string | null> {
    const organizationId = cleanId(rawOrganizationId);
    const leadId = cleanId(rawLeadId);
    if (!organizationId || !leadId) return null;
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { bitrixLeadId: true },
    });
    return lead?.bitrixLeadId ?? null;
  }

  async getCompanyBitrixId(
    rawOrganizationId: string,
    rawCompanyId: string,
  ): Promise<string | null> {
    const organizationId = cleanId(rawOrganizationId);
    const companyId = cleanId(rawCompanyId);
    if (!organizationId || !companyId) return null;
    const company = await prisma.company.findFirst({
      where: { id: companyId, organizationId },
      select: { bitrixCompanyId: true },
    });
    return company?.bitrixCompanyId ?? null;
  }

  async getContactBitrixId(
    rawOrganizationId: string,
    rawContactId: string,
  ): Promise<string | null> {
    const organizationId = cleanId(rawOrganizationId);
    const contactId = cleanId(rawContactId);
    if (!organizationId || !contactId) return null;
    const contact = await prisma.contact.findFirst({
      where: { id: contactId, organizationId },
      select: { bitrixContactId: true },
    });
    return contact?.bitrixContactId ?? null;
  }

  async getLeadProbability(rawOrganizationId: string, rawLeadId: string): Promise<number | null> {
    const organizationId = cleanId(rawOrganizationId);
    const leadId = cleanId(rawLeadId);
    if (!organizationId || !leadId) return null;
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { probability: true },
    });
    return lead?.probability ?? null;
  }

  async latestDealHealthSnapshot(
    rawOrganizationId: string,
    rawLeadId: string,
  ): Promise<CopilotoDealHealthSnapshotDTO | null> {
    const organizationId = cleanId(rawOrganizationId);
    const leadId = cleanId(rawLeadId);
    if (!organizationId || !leadId) return null;
    return prisma.copilotoDealHealthSnapshot.findFirst({
      where: { organizationId, leadId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createCoachingEvaluation(
    rawOrganizationId: string,
    rawConversationId: string,
    data: CreateCoachingEvaluationInput,
  ): Promise<CopilotoCoachingEvaluationDTO> {
    return prisma.copilotoCoachingEvaluation.create({
      data: {
        organizationId: requireId(rawOrganizationId, 'organizationId'),
        conversationId: requireId(rawConversationId, 'conversationId'),
        rubricJson: data.rubricJson as never,
        overallScore: data.overallScore,
      },
    });
  }

  async getCoachingEvaluationByConversation(
    rawOrganizationId: string,
    rawConversationId: string,
  ): Promise<CopilotoCoachingEvaluationDTO | null> {
    const organizationId = cleanId(rawOrganizationId);
    const conversationId = cleanId(rawConversationId);
    if (!organizationId || !conversationId) return null;
    return prisma.copilotoCoachingEvaluation.findFirst({
      where: { organizationId, conversationId },
    });
  }

  async getWhatsAppMessageTimingsForLead(
    rawOrganizationId: string,
    rawLeadId: string,
  ): Promise<WhatsAppMessageTiming[]> {
    const organizationId = cleanId(rawOrganizationId);
    const leadId = cleanId(rawLeadId);
    if (!organizationId || !leadId) return [];
    const messages = await prisma.whatsAppMessage.findMany({
      where: { organizationId, leadId },
      select: { direction: true, receivedAt: true },
      orderBy: { receivedAt: 'asc' },
    });
    return messages.map((message) => ({
      direction: message.direction === 'outbound' ? 'outbound' : 'inbound',
      receivedAt: message.receivedAt,
    }));
  }
}
