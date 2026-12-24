import { prisma } from '../../../lib/prisma.js';
import type { DealClosureEventType } from '../../../shared/domain/dealClosure.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { DealClosureEvidencePort } from '../application/dealClosureGate.js';

/**
 * Implementação real de `DealClosureEvidencePort` (CYC-007, onda 24) — mesmo padrão de
 * `prismaCadenceRunRepository`: enum Postgres (PascalCase) mapeado aqui, nunca propagado cru para
 * o domínio. `DealClosureEvent` era uma das "tabelas mortas confirmadas" listadas em
 * `docs/CADENCE-CYCLE-AUDIT.md` (schema existia, zero leitura/escrita em código) até esta rodada.
 *
 * Tenancy (handoff 01A→04, onda-paralela-8): `leadId` chega do body/rota do chamador e era
 * gravado em `Note`/`DealClosureEvent` sem verificar se o lead pertence ao `organizationId` —
 * evidência órfã cross-tenant (e vazamento de PII se a RLS estivesse inativa). Como este port é
 * o ponto único por onde passam TODOS os gates de fechamento (`ensureManualDealClosureAllowed` e
 * `ensureDealClosureAllowed`, nos 3+ call sites de LeadUseCases/PrismaCrm360Repository/
 * PrismaCrmDocumentRepository), a validação mora aqui: lead estrangeiro → 404 antes de qualquer
 * escrita, em qualquer caminho.
 */

const TYPE_TO_DB: Record<
  DealClosureEventType,
  'SignatureCompleted' | 'PaymentConfirmed' | 'ManualCrmConfirmation'
> = {
  signature_completed: 'SignatureCompleted',
  payment_confirmed: 'PaymentConfirmed',
  manual_crm_confirmation: 'ManualCrmConfirmation',
};

/**
 * FIX-CRM-RECEITA-25: o domínio (`dealClosure.ts`) já limpa a cópia, mas esta
 * fronteira Prisma seguia crua para chamador direto/interno — tenant/lead/autor
 * em largura total ou com zero-width consultavam fantasma (404 falso) ou
 * gravavam autor fantasma, tipo em variante gravava enum indefinido e
 * evidência/ator só-invisível passavam como presentes. NFKC dobra
 * fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave saem antes de
 * consultar/gravar; obrigatório só-invisível é 400 visível sem consultar.
 */
function cleanCopyText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function requireCopyText(value: string | null | undefined, field: string): string {
  const clean = cleanCopyText(value);
  if (!clean) throw new AppError(`Campo obrigatório ausente: ${field}.`, 400);
  return clean;
}

async function assertLeadInTenant(organizationId: string, leadId: string): Promise<void> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!lead) throw new AppError('Lead não encontrado.', 404);
}

export const prismaDealClosureGate: DealClosureEvidencePort = {
  async createConfirmationNote(input) {
    const organizationId = requireCopyText(input.organizationId, 'organizationId');
    const leadId = requireCopyText(input.leadId, 'leadId');
    const authorUserId = requireCopyText(input.authorUserId, 'authorUserId');
    await assertLeadInTenant(organizationId, leadId);
    const note = await prisma.note.create({
      data: {
        leadId,
        author: authorUserId,
        content:
          'Negócio movido para "Negócios Ganhos" — confirmação manual registrada automaticamente ao fechar.',
      },
      select: { id: true },
    });
    return { id: note.id };
  },

  async saveDealClosureEvent(event) {
    const id = requireCopyText(event.id, 'id');
    const organizationId = requireCopyText(event.organizationId, 'organizationId');
    const leadId = requireCopyText(event.leadId, 'leadId');
    const type = TYPE_TO_DB[cleanCopyText(event.type) as DealClosureEventType];
    if (!type) throw new AppError('Tipo de evento de fechamento inválido.', 400);
    const evidenceRef = requireCopyText(event.evidenceRef, 'evidenceRef');
    const triggeredBy = requireCopyText(event.triggeredBy, 'triggeredBy');
    // Cobre também `ensureDealClosureAllowed` (evidência já existente fora deste gate — ex.:
    // documento pago / assinatura), que não passa por createConfirmationNote.
    await assertLeadInTenant(organizationId, leadId);
    await prisma.dealClosureEvent.create({
      data: {
        id,
        organizationId,
        leadId,
        type,
        evidenceRef,
        triggeredBy,
        occurredAt: event.occurredAt,
      },
    });
  },
};
