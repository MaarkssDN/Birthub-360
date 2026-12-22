import { createHash, randomUUID } from 'node:crypto';
import { logger } from '../../../lib/logger.js';
import { domainEventMesh } from '../../../lib/queue/domainEventMesh.service.js';
import type {
  CommercialProposalDraft,
  IProposalAutomationPort,
  ProposalItem,
} from '../../../shared/contracts/proposalAutomation.contract.js';

// Cópia de PDF/planilha/página ou chamador interno/IA traz identificador/rótulo
// em largura total ou com zero-width: sem limpar, tenant/deal/cliente gravam
// fantasma, a aprovação/assinatura em variante não acha a proposta e número
// inválido (NaN/negativo/>100) fura a alçada em silêncio.
const INVISIBLE_COPY_CHARS = /[\u200b-\u200d\ufeff\u00ad]/g;

function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').replace(/\s+/g, ' ').trim()
    : '';
}

function requireCopyText(value: unknown, field: string): string {
  const cleaned = cleanCopyText(value);
  if (!cleaned) throw new Error(`${field} obrigatório para a proposta comercial`);
  return cleaned;
}

// Texto livre preserva a grafia (inclusive fullwidth); só o invisível sai.
function requireFreeText(value: unknown, field: string): string {
  const cleaned = typeof value === 'string' ? value.replace(INVISIBLE_COPY_CHARS, '').trim() : '';
  if (!cleaned) throw new Error(`${field} obrigatório para a proposta comercial`);
  return cleaned;
}

function requireFiniteInRange(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${field} inválido para a proposta comercial`);
  }
  return value;
}

const SIGNATURE_PROVIDERS = ['clicksign', 'docusign', 'native_vault'] as const;
type SignatureProvider = (typeof SIGNATURE_PROVIDERS)[number];

export class ProposalAutomationService implements IProposalAutomationPort {
  private proposalsStore = new Map<string, CommercialProposalDraft>();

  // Alçada comercial padrão da organização: desconto acima de 15% requer aprovação de gestor
  private maxAllowedDiscountWithoutApprovalPercent = 15;

  /**
   * Gera rascunho de proposta comercial a partir dos termos e itens negociados.
   */
  async generateDraftProposal(params: {
    organizationId: string;
    dealId: string;
    customerId: string;
    customerName: string;
    customerDocument: string;
    title: string;
    items: ProposalItem[];
    paymentTerms: string;
    validityDays?: number;
  }): Promise<CommercialProposalDraft> {
    const organizationId = cleanCopyText(params.organizationId);
    if (!organizationId) {
      throw new Error('Tenancy violation: organizationId obrigatório para geração de proposta');
    }
    const dealId = requireCopyText(params.dealId, 'dealId');
    const customerId = requireCopyText(params.customerId, 'customerId');
    const customerName = requireCopyText(params.customerName, 'customerName');
    const customerDocument = requireCopyText(params.customerDocument, 'customerDocument');
    const title = requireCopyText(params.title, 'title');
    const paymentTerms = requireFreeText(params.paymentTerms, 'paymentTerms');
    const validityDays =
      params.validityDays == null
        ? 15
        : Math.round(requireFiniteInRange(params.validityDays, 'validityDays', 1, 3650));
    if (!Array.isArray(params.items) || params.items.length === 0) {
      throw new Error('items obrigatório para a proposta comercial');
    }

    let subtotalCents = 0;
    let totalCents = 0;
    let hasHighDiscount = false;

    const validatedItems: ProposalItem[] = params.items.map((item) => {
      const quantity = requireFiniteInRange(item.quantity, 'quantity', Number.MIN_VALUE, 1e9);
      const unitPriceCents = requireFiniteInRange(item.unitPriceCents, 'unitPriceCents', 0, 1e12);
      const discount =
        item.discountPercent == null
          ? 0
          : requireFiniteInRange(item.discountPercent, 'discountPercent', 0, 100);
      const itemSubtotal = quantity * unitPriceCents;
      if (discount > this.maxAllowedDiscountWithoutApprovalPercent) {
        hasHighDiscount = true;
      }
      const itemTotal = Math.round(itemSubtotal * (1 - discount / 100));
      subtotalCents += itemSubtotal;
      totalCents += itemTotal;
      return {
        id: requireCopyText(item.id, 'item.id'),
        sku: requireCopyText(item.sku, 'item.sku'),
        name: requireCopyText(item.name, 'item.name'),
        quantity,
        unitPriceCents,
        discountPercent: discount,
        totalPriceCents: itemTotal,
      };
    });

    const discountCents = subtotalCents - totalCents;
    const effectiveDiscountPercent =
      subtotalCents > 0 ? Math.round((discountCents / subtotalCents) * 100) : 0;

    const requiresAlcadaApproval =
      hasHighDiscount || effectiveDiscountPercent > this.maxAllowedDiscountWithoutApprovalPercent;

    const id = `prop-${randomUUID()}`;
    const createdAt = new Date().toISOString();
    const status = requiresAlcadaApproval ? 'pending_manager_approval' : 'draft';

    const proposal: CommercialProposalDraft = {
      id,
      organizationId,
      dealId,
      customerId,
      customerName,
      customerDocument,
      title,
      items: validatedItems,
      subtotalCents,
      discountCents,
      totalCents,
      paymentTerms,
      validityDays,
      createdAt,
      status,
      requiresAlcadaApproval,
      alcadaApprovalReason: requiresAlcadaApproval
        ? `Desconto de ${effectiveDiscountPercent}% excede o limite máximo permitido sem aprovação (15%).`
        : undefined,
    };

    const key = `${organizationId}:${id}`;
    this.proposalsStore.set(key, proposal);

    await domainEventMesh.publish(
      {
        eventType: 'COMMERCIAL_PROPOSAL_DRAFTED',
        eventVersion: '1.0.0',
        organizationId,
        correlationId: `prop-${id}`,
        producer: 'proposal-automation-service',
        aggregateId: dealId,
        payload: {
          proposalId: id,
          dealId,
          totalCents,
          requiresAlcadaApproval,
          status,
        },
      },
      // Fato de negócio: este rascunho de proposta (id próprio gerado por execução).
      { idempotencyKey: `proposal:${id}` },
    );

    logger.info(
      `[ProposalAutomation] Proposta ${id} gerada para o deal ${dealId} no tenant ${organizationId}. Status: ${status}.`,
    );

    return proposal;
  }

  /**
   * Aprovação formal de alçada por gestor comercial.
   */
  async approveProposal(
    organizationId: string,
    proposalId: string,
    managerId: string,
  ): Promise<CommercialProposalDraft> {
    const cleanOrganizationId = requireCopyText(organizationId, 'organizationId');
    const cleanProposalId = requireCopyText(proposalId, 'proposalId');
    const cleanManagerId = requireCopyText(managerId, 'managerId');
    const key = `${cleanOrganizationId}:${cleanProposalId}`;
    const proposal = this.proposalsStore.get(key);

    if (!proposal) {
      throw new Error(
        `Proposta ${cleanProposalId} não encontrada no tenant ${cleanOrganizationId}`,
      );
    }

    proposal.status = 'approved';
    proposal.requiresAlcadaApproval = false;
    proposal.alcadaApprovalReason = `Aprovado pelo gestor ${cleanManagerId} em ${new Date().toISOString()}`;
    this.proposalsStore.set(key, proposal);

    logger.info(
      `[ProposalAutomation] Proposta ${cleanProposalId} aprovada pelo gestor ${cleanManagerId} no tenant ${cleanOrganizationId}.`,
    );

    return proposal;
  }

  /**
   * Encaminha proposta aprovada para assinatura digital e sela com hash SHA-256.
   */
  async sendForDigitalSignature(params: {
    organizationId: string;
    proposalId: string;
    signerEmail: string;
    provider?: 'clicksign' | 'docusign' | 'native_vault';
  }): Promise<CommercialProposalDraft> {
    const organizationId = requireCopyText(params.organizationId, 'organizationId');
    const proposalId = requireCopyText(params.proposalId, 'proposalId');
    const signerEmail = cleanCopyText(params.signerEmail).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(signerEmail)) {
      throw new Error('signerEmail inválido para assinatura da proposta comercial');
    }
    const providerInput =
      params.provider == null ? 'clicksign' : cleanCopyText(params.provider).toLowerCase();
    if (!(SIGNATURE_PROVIDERS as readonly string[]).includes(providerInput)) {
      throw new Error('provider inválido para assinatura da proposta comercial');
    }
    const provider = providerInput as SignatureProvider;
    const key = `${organizationId}:${proposalId}`;
    const proposal = this.proposalsStore.get(key);

    if (!proposal) {
      throw new Error(`Proposta ${proposalId} não encontrada no tenant ${organizationId}`);
    }

    if (proposal.status === 'pending_manager_approval') {
      throw new Error(
        `Alçada pendente: Proposta ${proposalId} não pode ser enviada para assinatura sem aprovação do gestor.`,
      );
    }

    // Gerar hash criptográfico determinístico do documento comercial
    const documentPayload = JSON.stringify({
      id: proposal.id,
      organizationId: proposal.organizationId,
      dealId: proposal.dealId,
      totalCents: proposal.totalCents,
      items: proposal.items,
      paymentTerms: proposal.paymentTerms,
    });
    const documentHashSha256 = createHash('sha256').update(documentPayload).digest('hex');

    const envelopeId = `env-${randomUUID()}`;

    proposal.status = 'sent_to_customer';
    proposal.digitalSignatureRef = {
      provider,
      envelopeId,
      documentHashSha256,
      signerEmail,
      signatureUrl: `https://${provider}.com/sign/${envelopeId}`,
      // envelopeId e signatureUrl são fabricados localmente — nenhuma
      // integração real com Clicksign/DocuSign ocorreu. Ver handoff forense.
      simulated: true,
    };

    this.proposalsStore.set(key, proposal);

    logger.info(
      `[ProposalAutomation] Proposta ${proposalId} enviada para assinatura digital (${provider}) para ${signerEmail}. Hash: ${documentHashSha256.substring(0, 12)}...`,
    );

    return proposal;
  }

  getProposal(organizationId: string, proposalId: string): CommercialProposalDraft | undefined {
    const cleanOrganizationId = cleanCopyText(organizationId);
    const cleanProposalId = cleanCopyText(proposalId);
    if (!cleanOrganizationId || !cleanProposalId) return undefined;
    return this.proposalsStore.get(`${cleanOrganizationId}:${cleanProposalId}`);
  }

  clear(): void {
    this.proposalsStore.clear();
  }
}

export const proposalAutomationService = new ProposalAutomationService();
