import type { WAMessage } from '@whiskeysockets/baileys';
import { logger } from '../../../lib/logger.js';
import { toE164BR } from '../../../lib/phone.js';
import { prisma } from '../../../lib/prisma.js';
import { domainEventMesh } from '../../../lib/queue/domainEventMesh.service.js';
import { purgePendingJobsForOptOutScope } from '../../../lib/queue/optOutPurge.js';
import { scheduleConversationAnalysis } from '../../../lib/queue/whatsappSignal.worker.js';
import { prismaOptOutRepository } from '../../cadence/infra/PrismaOptOutRepository.js';
import { recordOptOutAndPurgePendingJobs } from '../../notifications/opt-out/optout.service.js';
import { isOptOutKeyword } from '../../../shared/services/optOutCheck.service.js';
import type { WhatsAppMessageEventPayload } from '../../../shared/contracts/domainEventMesh.contract.js';
import { findContactByPhone } from './whatsappContactLookup.js';

// Reexport para manter a API pública existente (rotas e testes importam daqui).
export { findContactByPhone };

/** Grupos (`@g.us`) e o próprio status (`status@broadcast`) não correspondem a um contato do CRM. */
function isIndividualChat(remoteJid: string | null | undefined): boolean {
  return !!remoteJid && remoteJid.endsWith('@s.whatsapp.net');
}

/** Extrai o texto de uma mensagem do Baileys, quando ela for de texto simples. */
export function extractMessageText(message: WAMessage): string | null {
  const content = message.message;
  if (!content) return null;
  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    null
  );
}

/** Lead em aberto mais recente deste contato — mensagens ficam associadas a ele quando existir um. */
async function findOpenLeadForContact(organizationId: string, contactId: string) {
  return prisma.lead.findFirst({
    where: {
      organizationId,
      contactId,
      status: { notIn: ['Negocios_Ganhos', 'Negocios_Perdidos', 'Lead_Desqualificado'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, customFields: true, organizationId: true },
  });
}

export interface PersistWhatsAppMessageInput {
  organizationId: string;
  waMessageId: string;
  direction: 'inbound' | 'outbound';
  remoteJid: string | null | undefined;
  body: string | null;
}

/**
 * Persiste uma mensagem do WhatsApp (recebida ou enviada) e, quando o número corresponde a um
 * contato já cadastrado, vincula a um Lead em aberto e registra no timeline dele.
 *
 * Idempotente: `waMessageId` é único por organização, então uma reentrega do mesmo evento (comum
 * após reconexão do Baileys) não duplica o registro nem o evento de timeline. Exceção (Eli R2):
 * mensagem inbound de STOP é reprocessada também em replay — se a primeira entrega persistiu a
 * mensagem mas falhou ao gravar o opt-out, o replay é a chance de reparar; sem isso o número
 * continuava elegível a disparos. Falha ao registrar opt-out/revogar opt-in PROPAGA: o webhook
 * da Evolution responde 500 e retenta, e o handler do Baileys captura e grava dead-letter
 * (`whatsapp.service.ts`, messages.upsert) — nenhum dos dois perde o erro em silêncio.
 */
export async function persistWhatsAppMessage(input: PersistWhatsAppMessageInput): Promise<void> {
  if (!isIndividualChat(input.remoteJid)) return;

  const phoneE164 = toE164BR(input.remoteJid?.replace('@s.whatsapp.net', ''));
  if (!phoneE164) return;

  const existing = await prisma.whatsAppMessage.findUnique({
    where: {
      organizationId_waMessageId: {
        organizationId: input.organizationId,
        waMessageId: input.waMessageId,
      },
    },
    select: { id: true },
  });
  const isStop = input.direction === 'inbound' && isOptOutKeyword(input.body);
  // Replay de mensagem comum: nada a fazer. Replay de STOP segue para o bloco de opt-out
  // abaixo (R2), sem duplicar mensagem/eventos/timeline.
  if (existing && !isStop) return;

  const contact = await findContactByPhone(input.organizationId, phoneE164);
  const lead = contact ? await findOpenLeadForContact(input.organizationId, contact.id) : null;

  if (!existing) {
    await prisma.whatsAppMessage.create({
      data: {
        organizationId: input.organizationId,
        waMessageId: input.waMessageId,
        direction: input.direction,
        phoneE164,
        body: input.body,
        contactId: contact?.id,
        leadId: lead?.id,
      },
    });

    // Emissão de evento canônico de WhatsApp no DomainEventMesh
    const waEventType =
      input.direction === 'inbound' ? 'WHATSAPP_MESSAGE_RECEIVED' : 'WHATSAPP_MESSAGE_SENT';
    await domainEventMesh
      .publish<WhatsAppMessageEventPayload>(
        {
          eventType: waEventType,
          eventVersion: '1.0.0',
          organizationId: input.organizationId,
          correlationId: `wa-${input.waMessageId}`,
          producer: 'integrations.whatsapp',
          aggregateId: lead?.id || contact?.id || phoneE164,
          payload: {
            waMessageId: input.waMessageId,
            phoneE164,
            body: input.body,
            direction: input.direction,
            contactId: contact?.id ?? null,
            leadId: lead?.id ?? null,
            remoteJid: input.remoteJid,
          },
        },
        // waMessageId é a identidade estável da mensagem no WhatsApp — reentregas do Baileys
        // (comuns após reconexão) colidem aqui e não duplicam o evento na outbox.
        { idempotencyKey: `wa-message:${input.waMessageId}` },
      )
      .catch((err) => {
        logger.warn(
          { err, waMessageId: input.waMessageId },
          'Falha ao emitir evento de WhatsApp no domainEventMesh',
        );
      });
  }

  // Opt-out inbound (STOP/SAIR/...): registrado para QUALQUER sujeito identificável — com lead
  // aberto, só com contato cadastrado, ou até só pelo telefone (o `phoneE164` já é um
  // identificador válido do contrato de opt-out e é o que `sendWhatsAppMessage` consulta via
  // `isOptedOut`). Antes desta correção o registro só acontecia dentro do bloco `if (lead ...)`
  // abaixo: um contato identificável SEM lead aberto que pedisse para parar não gerava
  // OptOutRecord nenhum — o número continuava elegível a disparos. `recordOptOutAndPurgePendingJobs`
  // registra E remove na hora os jobs já enfileirados para o mesmo sujeito (WhatsApp/cadência),
  // fechando a janela entre "pedir para parar" e "próximo envio agendado".
  if (isStop) {
    if (lead) {
      const currentFields = (lead.customFields as Record<string, unknown>) || {};
      // Mantém o flag legado (`customFields.optOutWhatsApp`) — outros pontos do código já
      // dependem dele (crm/jobs/followUp.worker.ts, birth-voice/*.webhook.ts) e não são
      // escopo desta mudança. O `OptOutRecord` abaixo é ADICIONAL, não substituto: registra no
      // registro unificado para que este pedido também bloqueie e-mail/voz do mesmo lead, não
      // só WhatsApp — ver contrato em
      // .agents/handoffs/onda-7/17-para-05-06-12-contrato-optout.md.
      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          customFields: { ...currentFields, optOutWhatsApp: true },
        },
      });
      logger.info({ leadId: lead.id }, 'Lead solicitou opt-out do WhatsApp');
    }

    // scope 'global': "sair"/"parar"/"stop" são pedidos genéricos de parar contato, não uma
    // restrição explícita a um canal ("não me liga mais, pode mandar e-mail") — mesma regra
    // de interpretação do contrato de opt-out unificado.
    // R2/idempotência: replay não duplica OptOutRecord global já existente para o sujeito
    // (casa por leadId/e-mail/telefone); purga e revogação abaixo podem repetir sem dano.
    // Falha de gravação propaga (ver doc da função) — nada de catch que só loga aqui.
    const subject = { leadId: lead?.id ?? null, email: contact?.email ?? null, phoneE164 };
    const orConditions: Array<Record<string, unknown>> = [{ phoneE164 }];
    if (subject.leadId) orConditions.push({ leadId: subject.leadId });
    if (subject.email) orConditions.push({ email: subject.email.trim().toLowerCase() });
    const existingGlobalOptOut = await prisma.optOutRecord.findMany({
      where: { organizationId: input.organizationId, scope: 'Global', OR: orConditions },
      select: { id: true },
      take: 1,
    });
    if (existingGlobalOptOut.length > 0) {
      await purgePendingJobsForOptOutScope({
        organizationId: input.organizationId,
        scope: 'global',
        subject,
      });
    } else {
      await recordOptOutAndPurgePendingJobs(prismaOptOutRepository, {
        organizationId: input.organizationId,
        scope: 'global',
        subject,
        originChannel: 'whatsapp',
        reason: lead
          ? 'Lead pediu para parar de receber mensagens via WhatsApp'
          : 'Contato pediu para parar de receber mensagens via WhatsApp',
        evidence: input.body,
      });
    }

    // PEND-135: o pedido de parada (STOP/SAIR) também revoga o consentimento opt-in do
    // titular — supressão de envio e prova de consentimento ficam consistentes. Import
    // dinâmico para não criar ciclo estático whatsappMessage ↔ whatsappConsent (o serviço
    // de consentimento importa `findContactByPhone` daqui).
    const { revokeWhatsAppOptIn } = await import('./whatsappConsent.service.js');
    await revokeWhatsAppOptIn(input.organizationId, {
      contactId: contact?.id ?? null,
      leadId: lead?.id ?? null,
      phoneE164,
    });
  }

  // Timeline/análise/engajamento só na primeira entrega — replay de STOP já retornou
  // pelo bloco acima sem duplicar evento (o `existing` barra aqui).
  if (!existing && lead && input.direction === 'inbound') {
    await prisma.timelineEvent
      .create({
        data: {
          type: 'whatsapp',
          description: input.body
            ? `Mensagem recebida no WhatsApp: "${input.body.slice(0, 200)}"`
            : 'Mensagem recebida no WhatsApp (mídia sem legenda).',
          leadId: lead.id,
        },
      })
      .catch((error) => {
        // O registro da mensagem já foi salvo — a falha aqui não pode apagar essa evidência.
        logger.error(
          { err: error, leadId: lead.id },
          'Falha ao registrar mensagem de WhatsApp no timeline do lead.',
        );
      });

    await scheduleConversationAnalysis(lead.id, input.organizationId);

    // Onda 05 - Opção 3: Publicação de sinal de engajamento no domainEventMesh
    await domainEventMesh
      .publish(
        {
          eventType: 'ENGAGEMENT_SIGNAL_RECEIVED',
          eventVersion: '1.0.0',
          organizationId: input.organizationId,
          correlationId: `wa-msg-${input.waMessageId}`,
          producer: 'whatsapp-message-service',
          aggregateId: lead.id,
          payload: {
            integration: 'whatsapp',
            waMessageId: input.waMessageId,
            direction: input.direction,
            phoneE164,
            bodyLength: input.body?.length ?? 0,
            hasContent: Boolean(input.body),
          },
        },
        // Prefixo distinto do evento WHATSAPP_MESSAGE_* acima: o UNIQUE da outbox é
        // (organizationId, idempotencyKey) — sem ele, os dois eventos da mesma mensagem
        // colidiriam e um deles seria descartado.
        { idempotencyKey: `wa-engagement:${input.waMessageId}` },
      )
      .catch((meshErr) => {
        logger.warn(
          { meshErr, leadId: lead.id },
          '[whatsapp] Falha ao publicar evento no domainEventMesh',
        );
      });
  }
}

export interface WhatsAppConversationSummary {
  phoneE164: string;
  contactId: string | null;
  contactName: string | null;
  lastMessageBody: string | null;
  lastMessageDirection: 'inbound' | 'outbound';
  lastMessageAt: Date;
}

/**
 * Lista as conversas de WhatsApp da organização, uma por número, ordenadas pela mensagem mais
 * recente — a lista à esquerda do painel "WhatsApp Web" embutido na tela de Integrações.
 *
 * CORREÇÃO (N+1, onda 42 — auditoria completa de rotas de listagem): a versão anterior fazia
 * `groupBy` (buscando TODOS os números já conversados, sem limite) seguido de um `findFirst` por
 * número dentro de `Promise.all` — até N+1 queries por chamada (1 groupBy + até 50 findFirst no
 * pior caso), cada uma sua própria transação com RLS (ver `executeWithRls` em `src/lib/prisma.ts`,
 * então na prática o dobro de round-trips reais ao Postgres). O comentário original já reconhecia
 * isso como um "N+1 tipado e seguro" aceito por não ter alternativa simples com `groupBy` — mas
 * existe: `findMany` com `distinct: ['phoneE164']` (equivalente a `DISTINCT ON` do Postgres) traz,
 * numa ÚNICA query, exatamente uma linha por número — já com `include: { contact }` — desde que o
 * campo do `distinct` venha primeiro em `orderBy` (regra do Prisma para produzir um `DISTINCT ON`
 * determinístico). `receivedAt: 'desc'` como segundo critério garante que a linha mantida por
 * número é a mensagem mais recente daquele número (mesma semântica do `_max(receivedAt)` antigo);
 * `id: 'desc'` como desempate final reproduz o mesmo critério de desempate que o `orderBy: { id:
 * 'desc' }` do `findFirst` antigo usava para mensagens com o mesmo `receivedAt`. `where:
 * { organizationId }` continua explícito (mesmo escopo de tenant de antes) e o `include: {
 * contact }` roda dentro da MESMA transação/contexto de RLS da query principal (ver
 * `executeWithRls`), então o isolamento de tenant no JOIN não muda — só o número de queries cai.
 */
export async function listConversations(
  organizationId: string,
  limit = 50,
): Promise<WhatsAppConversationSummary[]> {
  const latestPerPhone = await prisma.whatsAppMessage.findMany({
    where: { organizationId },
    distinct: ['phoneE164'],
    orderBy: [{ phoneE164: 'asc' }, { receivedAt: 'desc' }, { id: 'desc' }],
    include: { contact: { select: { id: true, name: true } } },
  });

  return latestPerPhone
    .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())
    .slice(0, limit)
    .map((msg) => ({
      phoneE164: msg.phoneE164,
      contactId: msg.contact?.id ?? null,
      contactName: msg.contact?.name ?? null,
      lastMessageBody: msg.body ?? null,
      lastMessageDirection: (msg.direction as 'inbound' | 'outbound') ?? 'inbound',
      lastMessageAt: msg.receivedAt,
    }));
}
