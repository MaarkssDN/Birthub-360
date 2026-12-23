import { LeadStatus, type Prisma, SignatureRequestStatus } from '@prisma/client';
import { requestContext } from '../../../lib/async-context.js';
import { broadcastEvent } from '../../../lib/eventsBus.js';
import { prisma } from '../../../lib/prisma.js';
import { assertLeadInTenant } from '../../../lib/tenantFkGuard.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { DealClosureEvent } from '../../../shared/domain/dealClosure.js';
import { normalizeOptOutIdentifier } from '../../../shared/domain/optOut.js';
import type { SignatureStatus } from '../../../shared/domain/signature.js';
import type { SignatureRequestRepositoryPort } from '../application/documentSignature.js';

/** CYC-006 (onda 28) — implementação real de `SignatureRequestRepositoryPort`. Mesmo padrão de
 * `PrismaCalendarSchedulerPort`: enum Postgres (PascalCase) mapeado aqui, nunca propagado cru para
 * o domínio. `CrmDocumentSignatureRequest` era tabela morta confirmada até esta onda.
 *
 * `create`/`markSent` rodam dentro da request autenticada (`authenticateToken`/`requireTenant` já
 * montaram o tenant no contexto) — RLS normal. `findByProviderRequestId`/`updateStatus` são
 * chamados pelo webhook de status (sem tenant conhecido a priori, mesmo problema de
 * `recordDocumentView` em `PrismaCrm360Repository`): o bypass cobre só o lookup pelo
 * `providerRequestId` (opaco, não adivinhável — mesmo modelo de confiança do `publicToken`); a
 * escrita real roda escopada pelo `organizationId` já resolvido por esse lookup, nunca por um
 * valor solto do payload do webhook. */

const STATUS_TO_DB: Record<SignatureStatus, SignatureRequestStatus> = {
  created: SignatureRequestStatus.Created,
  sent: SignatureRequestStatus.Sent,
  viewed: SignatureRequestStatus.Viewed,
  signed: SignatureRequestStatus.Signed,
  declined: SignatureRequestStatus.Declined,
  expired: SignatureRequestStatus.Expired,
  cancelled: SignatureRequestStatus.Cancelled,
};

const STATUS_FROM_DB: Record<SignatureRequestStatus, SignatureStatus> = {
  Created: 'created',
  Sent: 'sent',
  Viewed: 'viewed',
  Signed: 'signed',
  Declined: 'declined',
  Expired: 'expired',
  Cancelled: 'cancelled',
};

/**
 * FIX-CADENCIAS-58: a fronteira Prisma casa a forma limpa igual ao serviço
 * (FIX-CADENCIAS-52) e aos adaptadores de runs/sequências (56/57) —
 * `normalizeOptOutIdentifier` (NFKC dobra fullwidth/NBSP, zero-width/BOM/hífen
 * suave saem). Chamador direto (importação/IA/job/webhook cru) com artefato de
 * cópia não grava/consulta tenant fantasma nem perde o casamento com o
 * registro limpo; só-invisível vale ausente: leitura devolve `null` sem
 * consultar e escrita falha explícito nomeando o campo, sem gravar nada.
 * Provedor casa em minúsculas (texto livre, sem caixa canônica); ids e e-mail
 * preservam a caixa. Linha legada gravada em variante volta com ids limpos.
 * R626-2 intacto: nenhuma trava de consentimento é tocada aqui.
 */
function cleanProvider(value: string | null | undefined): string | null {
  return normalizeOptOutIdentifier(value)?.toLowerCase() ?? null;
}

function requireClean(value: string | null | undefined, field: string): string {
  const cleaned = normalizeOptOutIdentifier(value);
  if (!cleaned) {
    throw new Error(`Assinatura: campo obrigatório ausente ou só-invisível: ${field}`);
  }
  return cleaned;
}

function requireCleanProvider(value: string | null | undefined): string {
  const cleaned = cleanProvider(value);
  if (!cleaned) {
    throw new Error('Assinatura: campo obrigatório ausente ou só-invisível: provider');
  }
  return cleaned;
}

export const prismaSignatureRequestRepository: SignatureRequestRepositoryPort = {
  async create(draft) {
    // documentId é FK simples: sem conferir o documento no tenant, a
    // solicitação de assinatura nasceria sobre documento de outra organização.
    const document = await prisma.crmCommercialDocument.findFirst({
      where: { id: draft.documentId, organizationId: draft.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!document) throw new AppError('Documento não encontrado nesta organização.', 404);
    const request = await prisma.crmDocumentSignatureRequest.create({
      data: {
        organizationId: requireClean(draft.organizationId, 'organizationId'),
        documentId: requireClean(draft.documentId, 'documentId'),
        provider: requireCleanProvider(draft.provider),
        signerEmail: requireClean(draft.signerEmail, 'signerEmail'),
        signerName: normalizeOptOutIdentifier(draft.signerName),
        requestedBy: normalizeOptOutIdentifier(draft.requestedBy),
        status: SignatureRequestStatus.Created,
      },
      select: { id: true },
    });
    return { id: request.id };
  },

  async markSent(id, organizationId, providerRequestId) {
    await prisma.crmDocumentSignatureRequest.update({
      where: { id, organizationId },
      data: { status: SignatureRequestStatus.Sent, providerRequestId },
  async markSent(rawId, rawProviderRequestId) {
      where: { id: requireClean(rawId, 'id') },
      data: {
        status: SignatureRequestStatus.Sent,
        providerRequestId: requireClean(rawProviderRequestId, 'providerRequestId'),
      },
    });
  },

  async findById(rawId, rawOrganizationId) {
    const id = normalizeOptOutIdentifier(rawId);
    const organizationId = normalizeOptOutIdentifier(rawOrganizationId);
    if (!id || !organizationId) return null;
    const request = await requestContext.run({ tenantId: organizationId }, () =>
      prisma.crmDocumentSignatureRequest.findFirst({
        where: { id, organizationId },
        select: {
          id: true,
          organizationId: true,
          documentId: true,
          status: true,
          providerRequestId: true,
        },
      }),
    );
    if (!request) return null;
    return {
      id: normalizeOptOutIdentifier(request.id) ?? request.id,
      organizationId: normalizeOptOutIdentifier(request.organizationId) ?? request.organizationId,
      documentId: normalizeOptOutIdentifier(request.documentId) ?? request.documentId,
      status: STATUS_FROM_DB[request.status],
      providerRequestId: normalizeOptOutIdentifier(request.providerRequestId),
    };
  },

  async findByProviderRequestId(rawProvider, rawProviderRequestId) {
    const provider = cleanProvider(rawProvider);
    const providerRequestId = normalizeOptOutIdentifier(rawProviderRequestId);
    if (!provider || !providerRequestId) return null;
    const request = await requestContext.run({ bypassRls: true }, () =>
      prisma.crmDocumentSignatureRequest.findFirst({
        where: { provider, providerRequestId },
        select: {
          id: true,
          organizationId: true,
          status: true,
          document: { select: { leadId: true } },
        },
      }),
    );
    if (!request) return null;
    return {
      id: normalizeOptOutIdentifier(request.id) ?? request.id,
      organizationId: normalizeOptOutIdentifier(request.organizationId) ?? request.organizationId,
      status: STATUS_FROM_DB[request.status],
      leadId: normalizeOptOutIdentifier(request.document.leadId),
    };
  },

  async updateStatus({
    id: rawId,
    organizationId: rawOrganizationId,
    status: rawStatus,
    evidenceRef: rawEvidenceRef,
    rawWebhookPayload,
  }) {
    const id = requireClean(rawId, 'id');
    const organizationId = requireClean(rawOrganizationId, 'organizationId');
    const status = normalizeOptOutIdentifier(rawStatus)?.toLowerCase() as
      | SignatureStatus
      | undefined;
    if (!status || !(status in STATUS_TO_DB)) {
      throw new Error(`Assinatura: status desconhecido ou só-invisível: ${String(rawStatus)}`);
    }
    const evidenceRef = normalizeOptOutIdentifier(rawEvidenceRef);
    await requestContext.run({ tenantId: organizationId }, () =>
      prisma.crmDocumentSignatureRequest.update({
        where: { id, organizationId },
        data: {
          status: STATUS_TO_DB[status],
          respondedAt: new Date(),
          ...(evidenceRef ? { evidenceRef } : {}),
          rawWebhookPayload: rawWebhookPayload as unknown as Prisma.InputJsonValue,
        },
      }),
    );
  },

  async findByDocumentId(rawOrganizationId, rawDocumentId) {
    const organizationId = normalizeOptOutIdentifier(rawOrganizationId);
    const documentId = normalizeOptOutIdentifier(rawDocumentId);
    if (!organizationId || !documentId) return null;
    // RLS normal — sem bypass. Diferente de `findByProviderRequestId` (chamado pelo webhook, sem
    // tenant conhecido a priori), este método é sempre chamado dentro de uma request autenticada
    // (`organizationId` já resolvido pelo middleware de tenant), mesmo padrão de
    // `PrismaCadenceRunRepository.findById`/`PrismaCadenceSequenceRepository.findById`: o filtro
    // por `organizationId` no `where` é defesa em profundidade, não o único portão.
    const request = await prisma.crmDocumentSignatureRequest.findFirst({
      where: { documentId, organizationId },
      orderBy: { requestedAt: 'desc' },
      select: {
        id: true,
        status: true,
        provider: true,
        signerEmail: true,
        requestedAt: true,
        respondedAt: true,
      },
    });
    if (!request) return null;
    return {
      id: normalizeOptOutIdentifier(request.id) ?? request.id,
      status: STATUS_FROM_DB[request.status],
      provider: cleanProvider(request.provider) ?? request.provider,
      signerEmail: normalizeOptOutIdentifier(request.signerEmail) ?? request.signerEmail,
      requestedAt: request.requestedAt,
      respondedAt: request.respondedAt,
    };
  },

  // ACH-17-01: grava o DealClosureEvent (`type: SignatureCompleted` no Postgres — enum PascalCase,
  // mesmo padrão de STATUS_TO_DB acima) e move `Lead.status` para "Negócios Ganhos", pelo mesmo
  // efeito de `PrismaDealClosureGate.saveDealClosureEvent` + a escrita direta de
  // `PrismaCrm360Repository.updateLeadStage` — sem importar o módulo `crm` daqui (limite de
  // dependência entre features: `signatureStatus.webhook.ts`/`documentSignature.ts` só podem
  // importar `cadence` e `shared`), então a escrita do Lead é feita diretamente pelo Prisma aqui,
  // dentro da mesma feature que já é dona deste webhook de assinatura.
  async recordSignatureDealClosure(event: DealClosureEvent) {
    // event.leadId vem do documento resolvido no webhook: conferir no tenant
    // antes de gravar DealClosureEvent e mover o Lead para Negócios Ganhos.
    await assertLeadInTenant(event.organizationId, event.leadId);
    await requestContext.run({ tenantId: event.organizationId }, async () => {
    const id = requireClean(event.id, 'id');
    const organizationId = requireClean(event.organizationId, 'organizationId');
    const leadId = requireClean(event.leadId, 'leadId');
    const evidenceRef = requireClean(event.evidenceRef, 'evidenceRef');
    const triggeredBy = requireClean(event.triggeredBy, 'triggeredBy');
    await requestContext.run({ tenantId: organizationId }, async () => {
      await prisma.dealClosureEvent.create({
        data: {
          id,
          organizationId,
          leadId,
          type: 'SignatureCompleted',
          evidenceRef,
          triggeredBy,
          occurredAt: event.occurredAt,
        },
      });

      const previousLead = await prisma.lead.findFirst({
        where: { id: event.leadId, organizationId: event.organizationId },
      const previousLead = await prisma.lead.findUnique({
        where: { id: leadId },
        select: { closedAt: true },
      });

      await prisma.lead.update({
        where: { id: event.leadId, organizationId: event.organizationId },
        where: { id: leadId },
        data: {
          status: LeadStatus.Negocios_Ganhos,
          ...(previousLead?.closedAt ? {} : { closedAt: event.occurredAt }),
        },
      });
    });

    broadcastEvent({
      type: 'DEAL_WON',
      organizationId,
      payload: { leadId },
    });
  },
};
