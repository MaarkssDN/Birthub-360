import { LeadStatus, type Prisma, SignatureRequestStatus } from '@prisma/client';
import { requestContext } from '../../../lib/async-context.js';
import { broadcastEvent } from '../../../lib/eventsBus.js';
import { prisma } from '../../../lib/prisma.js';
import type { DealClosureEvent } from '../../../shared/domain/dealClosure.js';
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

export const prismaSignatureRequestRepository: SignatureRequestRepositoryPort = {
  async create(draft) {
    const request = await prisma.crmDocumentSignatureRequest.create({
      data: {
        organizationId: draft.organizationId,
        documentId: draft.documentId,
        provider: draft.provider,
        signerEmail: draft.signerEmail,
        signerName: draft.signerName,
        requestedBy: draft.requestedBy,
        status: SignatureRequestStatus.Created,
      },
      select: { id: true },
    });
    return { id: request.id };
  },

  async markSent(id, providerRequestId) {
    await prisma.crmDocumentSignatureRequest.update({
      where: { id },
      data: { status: SignatureRequestStatus.Sent, providerRequestId },
    });
  },

  async findById(id, organizationId) {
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
      id: request.id,
      organizationId: request.organizationId,
      documentId: request.documentId,
      status: STATUS_FROM_DB[request.status],
      providerRequestId: request.providerRequestId,
    };
  },

  async findByProviderRequestId(provider, providerRequestId) {
    // nosemgrep: birthub.no-bypass-rls-outside-allowlist -- categoria E | model CrmDocumentSignatureRequest (BYPASS_RLS_ALLOWED_MODELS) | webhook sem tenant: HMAC fail-closed + replay guard antes do lookup estreito por provider+providerRequestId; escrita posterior escopada por tenant | dono 13 Nilo + 99 Vito | revisao 2027-01-13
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
      id: request.id,
      organizationId: request.organizationId,
      status: STATUS_FROM_DB[request.status],
      leadId: request.document.leadId,
    };
  },

  async updateStatus({ id, organizationId, status, evidenceRef, rawWebhookPayload }) {
    await requestContext.run({ tenantId: organizationId }, () =>
      prisma.crmDocumentSignatureRequest.update({
        where: { id },
        data: {
          status: STATUS_TO_DB[status],
          respondedAt: new Date(),
          ...(evidenceRef ? { evidenceRef } : {}),
          rawWebhookPayload: rawWebhookPayload as unknown as Prisma.InputJsonValue,
        },
      }),
    );
  },

  async findByDocumentId(organizationId, documentId) {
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
      id: request.id,
      status: STATUS_FROM_DB[request.status],
      provider: request.provider,
      signerEmail: request.signerEmail,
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
    await requestContext.run({ tenantId: event.organizationId }, async () => {
      await prisma.dealClosureEvent.create({
        data: {
          id: event.id,
          organizationId: event.organizationId,
          leadId: event.leadId,
          type: 'SignatureCompleted',
          evidenceRef: event.evidenceRef,
          triggeredBy: event.triggeredBy,
          occurredAt: event.occurredAt,
        },
      });

      const previousLead = await prisma.lead.findUnique({
        where: { id: event.leadId },
        select: { closedAt: true },
      });

      await prisma.lead.update({
        where: { id: event.leadId },
        data: {
          status: LeadStatus.Negocios_Ganhos,
          ...(previousLead?.closedAt ? {} : { closedAt: event.occurredAt }),
        },
      });
    });

    broadcastEvent({
      type: 'DEAL_WON',
      organizationId: event.organizationId,
      payload: { leadId: event.leadId },
    });
  },
};
