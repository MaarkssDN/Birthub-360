import { CrmDocumentStatus, CrmDocumentType, Prisma } from '@prisma/client';
import { requestContext } from '../../../lib/async-context.js';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import type { StripeChargePort } from '../../../shared/contracts/stripeCharge.contract.js';
import {
  draftNextProposalVersion,
  type ProposalSnapshot,
  type ProposalVersion,
} from '../../../shared/domain/proposal.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { requestDocumentSignature as requestDocumentSignatureUseCase } from '../../cadence/application/documentSignature.js';
import { govBrSignatureProviderPort } from '../../cadence/infra/GovBrSignatureProviderPort.js';
import { prismaSignatureRequestRepository } from '../../cadence/infra/PrismaSignatureRequestRepository.js';
import { ensureDealClosureAllowed } from '../../crm/application/dealClosureGate.js';
import { prismaDealClosureGate } from '../../crm/infra/PrismaDealClosureGate.js';
import type {
  CrmDocumentInput,
  CrmDocumentSignatureRequestInput,
  CrmDocumentUpdateInput,
} from '../crm360.schema.js';
import type {
  CrmCommercialDocument,
  CrmCommercialDocumentVersionDTO,
  CrmPublicDocumentView,
} from '../crm360.types.js';
import { calculateItem, computeDocumentTotals } from './crm360Calculations.js';
import { assertDiscountAuthorityWithinTransaction } from './PrismaDiscountAuthorityGuard.js';

/** Mesma serialização de datas repetida nos métodos de escrita — CYC-005 (onda 25) acrescentou `sentAt`/`firstViewedAt`/`lastViewedAt` à lista de campos Date que precisam virar ISO string antes de sair do repositório. */
function serializeDocument(doc: Record<string, unknown>): CrmCommercialDocument {
  const d = doc as Record<string, unknown> & {
    lineItems: unknown;
    issueDate: Date;
    validUntil: Date | null;
    dueDate: Date | null;
    sentAt: Date | null;
    firstViewedAt: Date | null;
    lastViewedAt: Date | null;
    paymentReconciledAt: Date | null | undefined;
    createdAt: Date;
    updatedAt: Date;
  };
  return {
    ...d,
    lineItems: d.lineItems as unknown as CrmCommercialDocument['lineItems'],
    issueDate: d.issueDate.toISOString(),
    validUntil: d.validUntil?.toISOString() ?? null,
    dueDate: d.dueDate?.toISOString() ?? null,
    sentAt: d.sentAt?.toISOString() ?? null,
    firstViewedAt: d.firstViewedAt?.toISOString() ?? null,
    lastViewedAt: d.lastViewedAt?.toISOString() ?? null,
    paymentReconciledAt: d.paymentReconciledAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  } as unknown as CrmCommercialDocument;
}

/**
 * FIX-CRM-RECEITA-23 — artefato de cópia (PDF/planilha/página) traz identificador em largura
 * total ou com zero-width: NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave
 * saem, então a variante casa a forma limpa; só-invisível vale como ausente.
 */
function cleanCopyId(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function requireCopyId(value: unknown, label: string): string {
  const cleaned = cleanCopyId(value);
  if (!cleaned) throw new AppError(`${label} é obrigatório e inválido.`, 400);
  return cleaned;
}

/**
 * FIX-CRM-RECEITA-26 — a mesma normalização da frente 23 vale para toda a fronteira de
 * documentos comerciais (lista/criação/edição/versões/status/token público/assinatura),
 * não só para a reconciliação Stripe: chamador direto/interno/IA com artefato de cópia
 * consultava/gravava tenant/documento/vínculo fantasma, tipo/status/moeda em variante
 * gravavam incasáveis e ator só-invisível passava como identificado.
 */
function cleanOptionalCopyId(value: unknown): string | null {
  return cleanCopyId(value) || null;
}

function cleanCopyFreeText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').trim();
  return cleaned || null;
}

function cleanCopyCurrency(value: unknown): string {
  const cleaned = cleanCopyId(value).toUpperCase();
  if (!/^[A-Z]{3}$/.test(cleaned)) {
    throw new AppError('currency é obrigatório e inválido.', 400);
  }
  return cleaned;
}

function cleanCopyDate(value: string | null | undefined, label: string): Date | null {
  if (value == null) return null;
  const cleaned = cleanCopyId(value);
  const date = cleaned ? new Date(cleaned) : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) throw new AppError(`${label} é inválido.`, 400);
  return date;
}

function cleanCopyDocumentType(value: unknown): CrmDocumentType {
  const cleaned = cleanCopyId(value);
  if (!(Object.values(CrmDocumentType) as string[]).includes(cleaned)) {
    throw new AppError('type é obrigatório e inválido.', 400);
  }
  return cleaned as CrmDocumentType;
}

function cleanCopyDocumentStatus(value: unknown): CrmDocumentStatus {
  const cleaned = cleanCopyId(value);
  if (!(Object.values(CrmDocumentStatus) as string[]).includes(cleaned)) {
    throw new AppError('status é obrigatório e inválido.', 400);
  }
  return cleaned as CrmDocumentStatus;
}

function cleanCopyLineItems<
  T extends { productId?: string | null; name: string; sku?: string | null },
>(lineItems: T[]): T[] {
  return lineItems.map((item) => ({
    ...item,
    productId: cleanOptionalCopyId(item.productId),
    name: requireCopyId(item.name, 'lineItems.name'),
    sku: cleanOptionalCopyId(item.sku),
  }));
}

/**
 * Sub-repositório de documentos comerciais do CRM360 (CYC-005/CYC-006, BILLING-003, ACH-17-08),
 * extraído de `PrismaCrm360Repository.ts` na refatoração de hotspot (Onda 3, handoff 00→04).
 * Cobre listagem/criação/edição versionada de `CrmCommercialDocument`, transições de status com
 * gate de fechamento de negócio, reconciliação Stripe de Faturas, visualização pública por
 * `publicToken` e solicitação de assinatura eletrônica. `PrismaCrm360Repository` delega para cá —
 * nenhum comportamento foi alterado.
 */
/**
 * FIX-CRM-RECEITA-42 — soft-delete fora dos documentos comerciais: a frente 41 fechou
 * overview/board, mas documento excluído seguia listável/editável e com status,
 * reconciliação Stripe e assinatura operáveis (só a rota pública checava `deletedAt`);
 * criação também vinculava lead/empresa/contato excluídos. Toda consulta/escrita
 * filtra `deletedAt: null` — excluído responde como inexistente (404/lista vazia).
 */
export class PrismaCrmDocumentRepository {
  constructor(private stripeChargePort: StripeChargePort) {}

  async listDocuments(organizationId: string, leadId?: string): Promise<CrmCommercialDocument[]> {
    organizationId = requireCopyId(organizationId, 'organizationId');
    const cleanLeadId = cleanOptionalCopyId(leadId);
    const docs = await prisma.crmCommercialDocument.findMany({
      where: { organizationId, deletedAt: null, ...(cleanLeadId ? { leadId: cleanLeadId } : {}) },
      where: { organizationId, ...(cleanLeadId ? { leadId: cleanLeadId } : {}) },
      include: { lead: true, company: true, contact: true },
      orderBy: { createdAt: 'desc' },
    });
    return docs.map((d) => serializeDocument(d));
  }

  async createDocument(
    organizationId: string,
    input: CrmDocumentInput,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    // Verdade de estado: Fatura não nasce "Pago". Pago só existe via conciliação Stripe
    // confirmada (reconcileFaturaStripePayment); aceitar Pago na criação seria o mesmo
    // falso sucesso que a rota genérica de status já bloqueia.
    if (input.type === CrmDocumentType.Fatura && input.status === CrmDocumentStatus.Pago) {
      throw new AppError(
        'Fatura não pode ser criada como Pago — o pagamento precisa ser confirmado e reconciliado.',
        400,
      );
    }
    organizationId = requireCopyId(organizationId, 'organizationId');
    actorUserId = actorUserId ? cleanCopyId(actorUserId) || undefined : undefined;
    input = {
      ...input,
      number: input.number ? requireCopyId(input.number, 'number') : undefined,
      type: cleanCopyDocumentType(input.type) as CrmDocumentInput['type'],
      status: cleanCopyDocumentStatus(input.status ?? 'Rascunho') as CrmDocumentInput['status'],
      title: requireCopyId(input.title, 'title'),
      currency: cleanCopyCurrency(input.currency ?? 'BRL'),
      notes: cleanCopyFreeText(input.notes),
      terms: cleanCopyFreeText(input.terms),
      leadId: cleanOptionalCopyId(input.leadId),
      companyId: cleanOptionalCopyId(input.companyId),
      contactId: cleanOptionalCopyId(input.contactId),
      lineItems: cleanCopyLineItems(input.lineItems),
    };
    const issueDate = cleanCopyDate(input.issueDate, 'issueDate');
    const validUntil = cleanCopyDate(input.validUntil, 'validUntil');
    const dueDate = cleanCopyDate(input.dueDate, 'dueDate');
    const lineItems = input.lineItems.map(calculateItem);
    const { subtotal, discount, tax, total } = computeDocumentTotals(lineItems);

    // RN-CRM-02 (trava transacional da alçada de desconto — auditoria MOD-01/JOR-08): a
    // avaliação do desconto acontece DENTRO da mesma transação que grava documento + versão 1,
    // nunca antes dela — fecha a janela em que duas criações concorrentes intercalavam
    // validação e escrita. Sem linha pré-existente para travar aqui (é um INSERT), a atomicidade
    // do tx interativo já basta: ou a trava reprova e nada grava, ou grava tudo.
    return runInTransaction(
      async (tx) => {
        // Tenancy (handoff 01A→04, onda-paralela-8): `leadId`/`companyId`/`contactId` vinham do
        // body sem checar tenant — o documento gravava vínculo cross-tenant e o
        // `include: { lead, company, contact }` devolvia as entidades estrangeiras na resposta.
        // Cada FK presente é validada com findFirst escopado por tenant; id estrangeiro → 404,
        // sem escrita órfã (tudo dentro da mesma transação).
        // FIX-LEADS-TENANT-3: além do tenant, vínculo soft-deletado não vale e os
        // vínculos precisam ser coerentes entre si (contato da empresa do documento;
        // empresa/contato iguais aos do lead) — mesmo padrão do Lead (frente 1).
        let leadLinks: { companyId: string | null; contactId: string | null } | null = null;
        if (input.leadId) {
          const lead = await tx.lead.findFirst({
            where: { id: input.leadId, organizationId, deletedAt: null },
            select: { id: true },
            select: { id: true, companyId: true, contactId: true },
          });
          if (!lead) throw new AppError('Lead vinculado não encontrado.', 404);
          leadLinks = lead;
        }
        if (input.companyId) {
          const company = await tx.company.findFirst({
            where: { id: input.companyId, organizationId, deletedAt: null },
            select: { id: true },
          });
          if (!company) throw new AppError('Empresa vinculada não encontrada.', 404);
          if (leadLinks?.companyId && leadLinks.companyId !== input.companyId) {
            throw new AppError('Empresa vinculada diverge da empresa do lead.', 400);
          }
        }
        if (input.contactId) {
          const contact = await tx.contact.findFirst({
            where: { id: input.contactId, organizationId, deletedAt: null },
            select: { id: true },
            select: { id: true, companyId: true },
          });
          if (!contact) throw new AppError('Contato vinculado não encontrado.', 404);
          if (input.companyId && contact.companyId !== input.companyId) {
            throw new AppError('Contato vinculado não pertence à empresa vinculada.', 400);
          }
          if (leadLinks?.contactId && leadLinks.contactId !== input.contactId) {
            throw new AppError('Contato vinculado diverge do contato do lead.', 400);
          }
        }

        await assertDiscountAuthorityWithinTransaction(tx, {
          organizationId,
          actorUserId,
          lineItems,
        });

        const doc = await tx.crmCommercialDocument.create({
          data: {
            // Campos explícitos, sem spread do body: campos financeiros internos
            // (stripePaymentIntentId, paymentReconciledAt, publicToken etc.) nunca
            // podem ser gravados por mass-assignment na criação.
            type: input.type,
            status: input.status,
            title: input.title,
            currency: input.currency,
            notes: input.notes ?? null,
            terms: input.terms ?? null,
            leadId: input.leadId ?? null,
            companyId: input.companyId ?? null,
            contactId: input.contactId ?? null,
            ...input,
            id: undefined,
            deletedAt: undefined,
            deletedBy: undefined,
            deleteReason: undefined,
            number: input.number ?? `DOC-${Date.now()}`,
            subtotal,
            discount,
            tax,
            total,
            lineItems: lineItems as unknown as Prisma.InputJsonValue,
            organizationId,
            issueDate: issueDate ?? new Date(),
            validUntil,
            dueDate,
          },
          include: { lead: true, company: true, contact: true },
        });

        // CYC-005 (onda 25): versão 1 é gravada na própria criação — antes desta correção,
        // `CrmCommercialDocumentVersion` era uma tabela morta confirmada (schema existia, zero
        // linha escrita em código). `draftNextProposalVersion([], ...)` sempre resolve para
        // versionNumber=1 aqui (histórico vazio).
        const version1 = draftNextProposalVersion([], {
          documentId: doc.id,
          snapshot: {
            title: doc.title,
            currency: doc.currency,
            lineItems: lineItems as unknown as ProposalSnapshot['lineItems'],
            subtotal,
            discount,
            tax,
            total,
            notes: doc.notes,
            terms: doc.terms,
          },
          changedBy: actorUserId ?? null,
          changeReason: 'Criação do documento',
        });
        await tx.crmCommercialDocumentVersion.create({
          data: {
            organizationId,
            documentId: version1.documentId,
            versionNumber: version1.versionNumber,
            snapshot: version1.snapshot as unknown as Prisma.InputJsonValue,
            changedBy: version1.changedBy,
            changeReason: version1.changeReason,
          },
        });

        return serializeDocument(doc);
      },
      { organizationId },
    );
  }

  async updateDocumentContent(
    organizationId: string,
    documentId: string,
    input: CrmDocumentUpdateInput,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    // Fatura já paga é documento financeiro fechado: editar total/moeda/itens depois da
    // conciliação faria o documento divergir do valor confirmado na Stripe sem novo
    // registro. Correção pós-pagamento exige estorno/nova fatura, não edição silenciosa.
    const existing = await prisma.crmCommercialDocument.findFirst({
      where: { id: documentId, organizationId },
      select: { type: true, status: true },
    });
    if (!existing) throw new AppError('Documento não encontrado.', 404);
    if (existing.type === CrmDocumentType.Fatura && existing.status === CrmDocumentStatus.Pago) {
      throw new AppError(
        'Fatura já paga não pode ser editada — emita estorno/nova fatura para corrigir valores.',
        409,
      );
    }

    organizationId = requireCopyId(organizationId, 'organizationId');
    documentId = requireCopyId(documentId, 'documentId');
    actorUserId = actorUserId ? cleanCopyId(actorUserId) || undefined : undefined;
    input = {
      ...input,
      title: requireCopyId(input.title, 'title'),
      currency: cleanCopyCurrency(input.currency ?? 'BRL'),
      notes: cleanCopyFreeText(input.notes),
      terms: cleanCopyFreeText(input.terms),
      changeReason: cleanOptionalCopyId(input.changeReason),
      lineItems: cleanCopyLineItems(input.lineItems),
    };
    const validUntil = cleanCopyDate(input.validUntil, 'validUntil');
    const dueDate = cleanCopyDate(input.dueDate, 'dueDate');
    const lineItems = input.lineItems.map(calculateItem);
    const { subtotal, discount, tax, total } = computeDocumentTotals(lineItems);

    // RN-CRM-02 (trava transacional da alçada de desconto — auditoria MOD-01/JOR-08): TODA a
    // leitura-validação-escrita roda dentro de UM `runInTransaction`, e a linha do documento é
    // travada com `SELECT ... FOR UPDATE` ANTES de ler as versões — duas edições concorrentes
    // agora se serializam na linha: a segunda só enxerga o histórico já commitado da primeira
    // (versionNumber nunca duplica por interleaving) e revalida o desconto contra o estado
    // pós-lock. Antes, `existingRows` era lido fora de qualquer tx e a validação de desconto
    // nem existia — janela real de race condition.
    return runInTransaction(
      async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "CrmCommercialDocument"
          WHERE id = ${documentId} AND "organizationId" = ${organizationId} AND "deletedAt" IS NULL
          FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new AppError('Documento não encontrado.', 404);
        }

        await assertDiscountAuthorityWithinTransaction(tx, {
          organizationId,
          actorUserId,
          lineItems,
        });

        const existingRows = await tx.crmCommercialDocumentVersion.findMany({
          where: { organizationId, documentId },
          orderBy: { versionNumber: 'asc' },
        });
        const existingVersions: ProposalVersion[] = existingRows.map((v) => ({
          id: v.id,
          documentId: v.documentId,
          versionNumber: v.versionNumber,
          snapshot: v.snapshot as unknown as ProposalSnapshot,
          changedBy: v.changedBy,
          changeReason: v.changeReason,
          createdAt: v.createdAt,
        }));

        const nextVersion = draftNextProposalVersion(existingVersions, {
          documentId,
          snapshot: {
            title: input.title,
            currency: input.currency,
            lineItems: lineItems as unknown as ProposalSnapshot['lineItems'],
            subtotal,
            discount,
            tax,
            total,
            notes: input.notes ?? null,
            terms: input.terms ?? null,
          },
          changedBy: actorUserId ?? null,
          changeReason: input.changeReason ?? null,
        });

        await tx.crmCommercialDocumentVersion.create({
          data: {
            organizationId,
            documentId: nextVersion.documentId,
            versionNumber: nextVersion.versionNumber,
            snapshot: nextVersion.snapshot as unknown as Prisma.InputJsonValue,
            changedBy: nextVersion.changedBy,
            changeReason: nextVersion.changeReason,
          },
        });
        const doc = await tx.crmCommercialDocument.update({
          where: { id: documentId, organizationId, deletedAt: null },
          data: {
            title: input.title,
            currency: input.currency,
            validUntil,
            dueDate,
            subtotal,
            discount,
            tax,
            total,
            lineItems: lineItems as unknown as Prisma.InputJsonValue,
            notes: input.notes ?? null,
            terms: input.terms ?? null,
          },
          include: { lead: true, company: true, contact: true },
        });

        return serializeDocument(doc);
      },
      { organizationId },
    );
  }

  async listDocumentVersions(
    organizationId: string,
    documentId: string,
  ): Promise<CrmCommercialDocumentVersionDTO[]> {
    organizationId = requireCopyId(organizationId, 'organizationId');
    documentId = requireCopyId(documentId, 'documentId');
    const rows = await prisma.crmCommercialDocumentVersion.findMany({
      where: { organizationId, documentId, document: { deletedAt: null } },
      orderBy: { versionNumber: 'desc' },
    });
    return rows.map((v) => ({
      id: v.id,
      documentId: v.documentId,
      versionNumber: v.versionNumber,
      snapshot: v.snapshot as unknown as CrmCommercialDocumentVersionDTO['snapshot'],
      changedBy: v.changedBy,
      changeReason: v.changeReason,
      createdAt: v.createdAt.toISOString(),
    }));
  }

  async updateDocumentStatus(
    organizationId: string,
    documentId: string,
    status: string,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    if (!Object.values(CrmDocumentStatus).includes(status as CrmDocumentStatus)) {
      throw new AppError(`Status de documento inválido: "${status}".`, 400);
    }
    const nextStatus = status as CrmDocumentStatus;
    organizationId = requireCopyId(organizationId, 'organizationId');
    documentId = requireCopyId(documentId, 'documentId');
    actorUserId = actorUserId ? cleanCopyId(actorUserId) || undefined : undefined;
    const nextStatus = cleanCopyDocumentStatus(status);
    const current = await prisma.crmCommercialDocument.findFirst({
      where: { id: documentId, organizationId, deletedAt: null },
      select: { sentAt: true, status: true, leadId: true, type: true },
    });
    if (!current) throw new AppError('Documento não encontrado.', 404);
    // Legado gravado na variante também casa: Fatura/status/lead em largura total não
    // escapam do bloqueio de Pago manual nem do gate de fechamento.
    const currentType = cleanCopyId(current.type);
    const currentStatus = cleanCopyId(current.status);
    const currentLeadId = cleanOptionalCopyId(current.leadId);

    // BILLING-003 (onda 5, auditoria de débito técnico — risco financeiro real): "Pago" numa
    // Fatura era uma transição manual livre, sem NENHUM vínculo com Stripe/Omie/qualquer fonte
    // financeira real — um status voltado ao cliente que não podia ser confiado para decisão
    // financeira nenhuma. Esta rota genérica de status NUNCA mais aceita marcar uma Fatura como
    // Pago diretamente; só `reconcileFaturaStripePayment` pode, e só depois de confirmar AO VIVO
    // contra a API do Stripe que existe uma cobrança `succeeded` com valor/moeda batendo. Outros
    // tipos de documento (Orçamento/Proposta/Contrato) não são o alvo financeiro desta correção —
    // seu "Pago" (se algum dia usado) continua passando por aqui, sem mudança de comportamento.
    if (
      nextStatus === CrmDocumentStatus.Pago &&
      currentType === CrmDocumentType.Fatura &&
      currentStatus !== CrmDocumentStatus.Pago
    ) {
      throw new AppError(
        'Fatura só pode ser marcada como Pago através da reconciliação com uma cobrança Stripe real — use POST /api/crm/documents/:id/reconcile-stripe-payment.',
        400,
      );
    }

    // Fatura Pago é estado financeiro terminal nesta rota: sair de Pago por transição
    // genérica apagaria o fato do pagamento sem estorno registrado. Segundo clique
    // Pago->Pago continua no-op permitido.
    if (
      current.type === CrmDocumentType.Fatura &&
      current.status === CrmDocumentStatus.Pago &&
      nextStatus !== CrmDocumentStatus.Pago
    ) {
      throw new AppError(
        'Fatura já paga não pode sair do estado Pago por transição genérica — registre o estorno.',
        409,
      );
    }

    // ACH-17-08: marcar uma proposta como "Pago" era a mesma falha já corrigida em ACH-17-01 para
    // assinatura — nenhum DealClosureEvent era criado, nenhum ator era exigido, e nada impedia um
    // CLOSER de confirmar pagamento sem deixar rastro de fechamento. Só dispara numa transição REAL
    // para Pago (`current?.status !== Pago`); um segundo clique que já está em Pago é tratado como
    // no-op, o mesmo papel que `isValidSignatureTransition` cumpre para o webhook de assinatura
    // (estado terminal repetido não gera um segundo evento). Documento sem `leadId` associado não
    // tem negócio a fechar — nem o gate roda, nem `actorUserId` é exigido nesse caso.
    if (
      nextStatus === CrmDocumentStatus.Pago &&
      currentStatus !== CrmDocumentStatus.Pago &&
      currentLeadId
    ) {
      if (!actorUserId) {
        throw new AppError(
          'Confirmar pagamento de uma proposta vinculada a um negócio exige um usuário autenticado identificado.',
          401,
        );
      }
      // Escopo desta correção (ACH-17-08): só registra o `DealClosureEvent` como evidência
      // determinística — mover `Lead.status` para "Negócios Ganhos" a partir daqui é decisão de
      // produto separada, fora do escopo pedido para esta rodada.
      await ensureDealClosureAllowed(prismaDealClosureGate, {
        organizationId,
        leadId: currentLeadId,
        type: 'payment_confirmed',
        evidenceRef: documentId,
        triggeredBy: actorUserId,
      });
    }

    const doc = await prisma.crmCommercialDocument.update({
      where: { id: documentId, organizationId, deletedAt: null },
      data: {
        status: nextStatus,
        // Grava sentAt na primeira vez que o documento sai de rascunho — nunca sobrescrito
        // em transições seguintes (motivo real de envio é o primeiro, não o mais recente).
        ...(nextStatus === CrmDocumentStatus.Enviado && !current?.sentAt
          ? { sentAt: new Date() }
          : {}),
      },
      include: { lead: true, company: true, contact: true },
    });
    return serializeDocument(doc);
  }

  /**
   * BILLING-003 (onda 5) — único caminho que pode marcar uma Fatura como Pago: confirma AO VIVO
   * contra a API do Stripe (`getStripeCharge`, nunca confiando num status/valor só informado pelo
   * chamador) que o PaymentIntent existe, está `succeeded` e bate em valor/moeda com o total do
   * documento, antes de gravar qualquer coisa. Idempotente para a MESMA cobrança já reconciliada
   * (segundo clique/reenvio não falha); rejeita reconciliar com uma cobrança diferente da já
   * gravada, e rejeita reusar uma cobrança que já reconciliou outro documento (unique constraint
   * em (organizationId, stripePaymentIntentId), ver schema.prisma).
   */
  async reconcileFaturaStripePayment(
    organizationId: string,
    documentId: string,
    connectionId: string,
    paymentIntentId: string,
    actorUserId?: string,
  ): Promise<CrmCommercialDocument> {
    // FIX-CRM-RECEITA-23: fronteira normaliza artefato de cópia antes de consultar/gravar —
    // variante casa tenant/documento/conexão/cobrança reais e grava na forma limpa (a
    // idempotência e a unique constraint valem sobre a mesma grafia); só-invisível é 400
    // visível sem consultar fantasma, e ator só-invisível vale como não identificado.
    organizationId = requireCopyId(organizationId, 'organizationId');
    documentId = requireCopyId(documentId, 'documentId');
    connectionId = requireCopyId(connectionId, 'connectionId');
    paymentIntentId = requireCopyId(paymentIntentId, 'paymentIntentId');
    actorUserId = actorUserId ? cleanCopyId(actorUserId) || undefined : undefined;
    const current = await prisma.crmCommercialDocument.findFirst({
      where: { id: documentId, organizationId, deletedAt: null },
      select: {
        type: true,
        status: true,
        leadId: true,
        total: true,
        currency: true,
        stripePaymentIntentId: true,
      },
    });
    if (!current) throw new AppError('Documento não encontrado.', 404);
    if (current.type !== CrmDocumentType.Fatura) {
      throw new AppError(
        'Só documentos do tipo Fatura podem ser reconciliados com um pagamento.',
        400,
      );
    }

    // Mesma cobrança já reconciliada com ESTE documento — no-op honesto (não é um erro real).
    if (
      current.status === CrmDocumentStatus.Pago &&
      cleanCopyId(current.stripePaymentIntentId) === paymentIntentId
    ) {
      const doc = await prisma.crmCommercialDocument.findFirstOrThrow({
        where: { id: documentId, organizationId, deletedAt: null },
        include: { lead: true, company: true, contact: true },
      });
      return serializeDocument(doc);
    }

    // Fatura já reconciliada com OUTRA cobrança: rejeitar em vez de sobrescrever o vínculo
    // (o comentário acima sempre prometeu isso; o código só tratava o caso da mesma cobrança).
    if (
      current.status === CrmDocumentStatus.Pago &&
      current.stripePaymentIntentId &&
      current.stripePaymentIntentId !== paymentIntentId
    ) {
      throw new AppError(
        'Esta Fatura já foi reconciliada com outra cobrança Stripe — troca de vínculo recusada.',
        409,
      );
    }

    const charge = await this.stripeChargePort.getStripeCharge(
      organizationId,
      connectionId,
      paymentIntentId,
    );
    if (!charge) {
      throw new AppError('Cobrança não encontrada no Stripe para esta conexão.', 404);
    }
    // Prova de tenant: cobrança criada por este sistema carrega metadata de organização/
    // conexão. Se ela existe e diverge, é cobrança de outro tenant — nunca quita esta fatura.
    const metaOrg = charge.metadata?.organizationId;
    const metaConn = charge.metadata?.stripeConnectionId;
    if ((metaOrg && metaOrg !== organizationId) || (metaConn && metaConn !== connectionId)) {
      throw new AppError(
        'Cobrança Stripe pertence a outra organização/conexão — reconciliação recusada.',
        409,
      );
    }
    const chargeCreatedAt = Date.parse(charge.createdAt);
    if (!Number.isNaN(chargeCreatedAt) && chargeCreatedAt > Date.now() + 5 * 60 * 1000) {
      throw new AppError(
        'Cobrança Stripe com data futura — reconciliação recusada até a verdade de estado fechar.',
        409,
      );
    }
    if (charge.status !== 'succeeded') {
    const chargeStatus = cleanCopyId(charge.status);
    if (chargeStatus !== 'succeeded') {
      throw new AppError(
        `Pagamento ainda não confirmado pela Stripe (status atual: "${chargeStatus}") — a Fatura só é marcada como Pago depois de um PaymentIntent "succeeded".`,
        409,
      );
    }

    const expectedAmountCents = Math.round(current.total * 100);
    // Tolerância de 1 centavo para arredondamento de ponto flutuante entre Float (schema) e
    // inteiro de centavos (Stripe) — qualquer diferença maior é um mismatch real, nunca ignorado.
    // Confere o valor RECEBIDO (amount_received), não só o autorizado (amount): captura
    // parcial de um PaymentIntent succeeded não quita a fatura pelo total.
    const receivedCents = charge.amountReceivedCents ?? charge.amountCents;
    if (Math.abs(receivedCents - expectedAmountCents) > 1) {
      throw new AppError(
        `Valor recebido na Stripe (${receivedCents} centavos) não bate com o total da Fatura (${expectedAmountCents} centavos) — reconciliação recusada.`,
        409,
      );
    }
    const chargeCurrency = cleanCopyId(charge.currency).toUpperCase();
    const documentCurrency = cleanCopyId(current.currency).toUpperCase();
    if (chargeCurrency !== documentCurrency) {
      throw new AppError(
        `Moeda da cobrança Stripe (${chargeCurrency}) não bate com a moeda da Fatura (${documentCurrency}) — reconciliação recusada.`,
        409,
      );
    }

    const leadId = cleanCopyId(current.leadId);
    if (leadId) {
      if (!actorUserId) {
        throw new AppError(
          'Confirmar pagamento de uma Fatura vinculada a um negócio exige um usuário autenticado identificado.',
          401,
        );
      }
      await ensureDealClosureAllowed(prismaDealClosureGate, {
        organizationId,
        leadId,
        type: 'payment_confirmed',
        evidenceRef: documentId,
        triggeredBy: actorUserId,
      });
    }

    let doc: Record<string, unknown>;
    try {
      doc = await prisma.crmCommercialDocument.update({
        // Anti-corrida: se outra conciliação venceu entre a leitura e esta escrita, o
        // status já é Pago e este update não encontra linha (P2025 -> 409 abaixo), em
        // vez de sobrescrever o vínculo vencedor.
        where: { id: documentId, organizationId, status: { not: CrmDocumentStatus.Pago } },
        where: { id: documentId, organizationId, deletedAt: null },
        data: {
          status: CrmDocumentStatus.Pago,
          stripeConnectionId: connectionId,
          stripePaymentIntentId: paymentIntentId,
          paymentReconciledAt: new Date(),
        },
        include: { lead: true, company: true, contact: true },
      });
    } catch (err: any) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError('Esta cobrança Stripe já foi usada para reconciliar outra Fatura.', 409);
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw new AppError(
          'Fatura já foi reconciliada por outra operação concorrente — vínculo preservado.',
          409,
        );
      }
      throw err;
    }

    await AuditService.log({
      action: 'UPDATE',
      entity: 'CrmCommercialDocument',
      entityId: documentId,
      tenantId: organizationId,
      afterState: { paymentReconciled: true, stripePaymentIntentId: paymentIntentId },
    });

    return serializeDocument(doc);
  }

  /**
   * Rota pública (`GET /api/public/proposals/:token/view`, sem `authenticateToken`) — o
   * `publicToken` (uuid, não adivinhável) É a credencial, mesmo modelo de confiança de
   * `BitrixConnection` (ver comentário em `src/lib/prisma.ts`). O bypass de RLS cobre só este
   * `findUnique`; a escrita do contador/timestamps roda escopada por tenant normalmente.
   */
  async recordDocumentView(publicToken: string): Promise<CrmPublicDocumentView | null> {
    publicToken = cleanCopyId(publicToken);
    if (!publicToken) return null;
    const doc = await requestContext.run({ bypassRls: true }, () =>
      prisma.crmCommercialDocument.findUnique({ where: { publicToken } }),
    );
    if (!doc || doc.deletedAt) return null;

    return requestContext.run({ tenantId: doc.organizationId }, async () => {
      const now = new Date();
      // Só a primeira visualização avança o status (Enviado -> Visualizado) — reabrir o link
      // depois de Aceito/Recusado/Pago/etc. não deve regredir o status real do negócio.
      const nextStatus =
        cleanCopyId(doc.status) === CrmDocumentStatus.Enviado
          ? CrmDocumentStatus.Visualizado
          : doc.status;
      const updated = await prisma.crmCommercialDocument.update({
        // organizationId no `where` por defesa em profundidade (auditoria de tenancy, onda
        // paralela-8): já roda dentro de requestContext.run({ tenantId }) com RLS real, mas a
        // escrita fica autocontida como nas demais do repositório.
        where: { id: doc.id, organizationId: doc.organizationId, deletedAt: null },
        data: {
          viewCount: { increment: 1 },
          firstViewedAt: doc.firstViewedAt ?? now,
          lastViewedAt: now,
          status: nextStatus,
        },
      });

      return {
        number: updated.number,
        type: updated.type,
        status: updated.status,
        title: updated.title,
        currency: updated.currency,
        issueDate: updated.issueDate.toISOString(),
        validUntil: updated.validUntil?.toISOString() ?? null,
        subtotal: updated.subtotal,
        discount: updated.discount,
        tax: updated.tax,
        total: updated.total,
        lineItems: updated.lineItems as unknown as CrmPublicDocumentView['lineItems'],
        notes: updated.notes,
        terms: updated.terms,
      } as unknown as CrmPublicDocumentView;
    });
  }

  async requestDocumentSignature(
    organizationId: string,
    documentId: string,
    actorUserId: string | undefined,
    input: CrmDocumentSignatureRequestInput,
  ): Promise<{ id: string; providerRequestId: string }> {
    organizationId = requireCopyId(organizationId, 'organizationId');
    documentId = requireCopyId(documentId, 'documentId');
    actorUserId = actorUserId ? cleanCopyId(actorUserId) || undefined : undefined;
    const doc = await prisma.crmCommercialDocument.findFirst({
      where: { id: documentId, organizationId, deletedAt: null },
      include: { contact: true },
    });
    if (!doc) throw new AppError('Documento não encontrado nesta organização.', 404);

    const signerEmail =
      cleanOptionalCopyId(input.signerEmail)?.toLowerCase() ??
      cleanOptionalCopyId(doc.contact?.email)?.toLowerCase() ??
      undefined;
    if (!signerEmail) {
      throw new AppError(
        'Documento sem e-mail de assinante — informe signerEmail ou vincule um contato com e-mail ao documento.',
        422,
      );
    }

    return requestDocumentSignatureUseCase(
      { repository: prismaSignatureRequestRepository, provider: govBrSignatureProviderPort },
      {
        organizationId,
        documentId,
        provider: 'govbr',
        signerEmail,
        signerName: cleanOptionalCopyId(input.signerName) ?? cleanOptionalCopyId(doc.contact?.name),
        requestedBy: actorUserId ?? null,
      },
    );
  }
}
