import { env } from '../../../config/env.js';
import { MailerNotConfiguredError, sendEmail } from '../../../lib/email/mailer.js';
import { buildMeetingInviteEmail } from '../../../lib/email/meetingInvite.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { assertLeadInTenant } from '../../../lib/tenantFkGuard.js';
import { createCalendarEvent } from '../../integrations/google/google.service.js';
import {
  checkCalendarFreeBusy,
  createCalendarEvent,
  getCalendarEvent,
} from '../../integrations/google/google.service.js';
import type {
  CalendarEventDraft,
  CalendarSchedulerPort,
  ConfirmationEvidenceType,
} from '../domain/scheduling.js';

/**
 * CYC-004 (onda 27) — implementação real de `CalendarSchedulerPort` (`scheduling.ts`).
 * O escopo OAuth foi alterado para `calendar.events` e a escrita agora é feita de verdade
 * via `createCalendarEvent` (que também tenta criar o Google Meet). Se a integração falhar, loga
 * o erro e segue com o registro local (best-effort sync, o Google não é a fonte da verdade do
 * agendamento comercial).
 *
 * Achado real (Meeting Hub): até esta mudança, `attendeeEmails` (lead + vendedor) era passado ao
 * Google, mas com `sendUpdates` não definido o Google não notifica ninguém por padrão — a "reunião
 * confirmada" que o vendedor via na tela (CadenceHub.tsx) nunca chegava de fato ao lead nem ao
 * vendedor por e-mail. Agora o convite (HTML + .ics, com o link do Meet) é enviado de verdade pelo
 * SMTP já configurado (`mailer.ts`) para cada destinatário — best-effort: falha no envio não desfaz
 * o evento do Google nem o registro local, só fica no log para investigação.
 */
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

const EVIDENCE_TYPE_TO_DB: Record<
  ConfirmationEvidenceType,
  'LeadCalendarReply' | 'LeadSchedulingLinkClick' | 'ManualVerified'
> = {
  'lead-calendar-reply': 'LeadCalendarReply',
  'lead-scheduling-link-click': 'LeadSchedulingLinkClick',
  'manual-verified': 'ManualVerified',
};

/** Envia o convite (HTML + .ics) a um destinatário — nunca lança: falha de e-mail não deveria
 * desfazer um evento de calendário que já existe de verdade no Google. */
async function sendInviteBestEffort(
  to: string,
  input: Parameters<typeof buildMeetingInviteEmail>[0],
  context: { organizationId: string; leadId: string },
) {
  try {
    const invite = buildMeetingInviteEmail(input);
    await sendEmail({
      to,
      subject: invite.subject,
      text: invite.text,
      html: invite.html,
      icalEvent: invite.icalEvent,
    });
  } catch (error: any) {
    if (error instanceof MailerNotConfiguredError) {
      // Achado real (auditoria de release-readiness, integration-audit): este era o único
      // call site de MailerNotConfiguredError (de 7 no projeto) que engolia o erro sem log
      // algum — diferente de booking.routes.ts/auth.ts/CadenceDispatchers.ts etc., que já
      // avisam. O evento no Google Calendar já foi criado (não é perda do dado de negócio),
      // mas sem este log ninguém no time percebe que o convite por e-mail nunca saiu.
      logger.warn(
        { to, ...context },
        '[CYC-004] Convite de reunião não enviado: SMTP não configurado.',
      );
      return;
    }
    logger.error(
      { err: error, to, ...context },
      '[CYC-004] Falha ao enviar convite de reunião por e-mail.',
    );
  }
}

export const prismaCalendarSchedulerPort: CalendarSchedulerPort = {
  async createEvent(draft: CalendarEventDraft) {
    // draft.leadId é FK simples no CadenceCalendarEvent e o evento externo
    // (Google) é criado antes do registro local: lead de outra organização
    // é rejeitado antes de qualquer efeito externo ou escrita.
    await assertLeadInTenant(draft.organizationId, draft.leadId);
    // ONDA-021 P0-03: antes desta correção, uma falha na chamada ao Google era mascarada por um
    // `fallback-event-${uuid}` fabricado localmente — o CadenceCalendarEvent ficava com um
    // "googleEventId" que não existia em provedor nenhum, indistinguível de um evento real para
    // quem lesse o banco. Agora `null` significa exatamente isso: nenhum evento foi criado no
    // Google (a coluna já era nullable no schema exatamente para este caso).
    let googleEventId: string | null = null;
    let meetUrl: string | null = null;
    let iCalUID: string | null = null;

    // FIX-CALENDARIO-9: conflito com a agenda real do Google fica observável (log) antes de
    // criar — reunião já confirmada pelo lead não é bloqueada, mas o vendedor/ops enxerga o
    // choque em vez de descobrir na hora da call. Fail-open: freebusy indisponível não impede.
    try {
      const { hasConflict, busy } = await checkCalendarFreeBusy(draft.organizationId, {
        start: draft.start,
        end: draft.end,
        timeZone: DEFAULT_TIMEZONE,
      });
      if (hasConflict) {
        logger.warn(
          { organizationId: draft.organizationId, leadId: draft.leadId, busy },
          '[CYC-004] Horário da reunião de cadência conflita com evento existente no Google Calendar.',
        );
      }
    } catch {
      // Google não conectado/indisponível: segue para a criação (que já é best-effort).
    }

    try {
      const result = await createCalendarEvent(draft.organizationId, {
        summary: draft.title,
        start: draft.start,
        end: draft.end,
        attendees: draft.attendeeEmails,
        timeZone: DEFAULT_TIMEZONE,
        idempotencyKey: `cadence:${draft.leadId}:${draft.start.toISOString()}`,
      });
      // FIX-CADENCIAS-28: identificador/link do provedor só-espaços é truthy —
      // sem aparar, ele era gravado como evento real do Google, liberava o
      // convite ICS com UID em branco (evento fantasma) e a reunião voltava
      // como agendada com prova falsa. Só-espaços vale como ausente (null
      // honesto, mesmo contrato do ONDA-021 P0-03); com bordas, apara.
      googleEventId = result.googleEventId?.trim() || null;
      meetUrl = result.meetUrl?.trim() || null;
      iCalUID = result.iCalUID?.trim() || null;
      googleEventId = result.googleEventId;
      meetUrl = result.meetUrl;
      iCalUID = result.iCalUID;
      // Meet ainda provisionando: reconsulta uma vez antes de gravar/enviar convite sem link.
      if (result.meetStatus === 'pending' && googleEventId) {
        try {
          const refreshed = await getCalendarEvent(draft.organizationId, googleEventId);
          meetUrl = refreshed.meetUrl ?? meetUrl;
          iCalUID = refreshed.iCalUID ?? iCalUID;
        } catch {
          // Mantém pending: convite sai com "link em breve", sem fabricar URL.
        }
      }
      logger.info(
        { organizationId: draft.organizationId, leadId: draft.leadId, googleEventId, meetUrl },
        '[CYC-004] Evento criado no Google Calendar com sucesso.',
      );
    } catch (error: any) {
      // googleEventId/meetUrl/iCalUID permanecem null — nenhum ID/link externo é fabricado.
      logger.error(
        { err: error, organizationId: draft.organizationId, leadId: draft.leadId },
        '[CYC-004] Falha ao criar evento no Google Calendar — registro local gravado sem IDs de provedor (googleEventId=null).',
      );
    }

    const activeCadenceRun = await prisma.cadenceRun.findFirst({
      where: { organizationId: draft.organizationId, leadId: draft.leadId, status: 'Active' },
      select: { id: true },
    });

    await prisma.cadenceCalendarEvent.create({
      data: {
        organizationId: draft.organizationId,
        leadId: draft.leadId,
        cadenceRunId: activeCadenceRun?.id ?? null,
        googleEventId,
        meetUrl,
        iCalUID,
        confirmationEvidenceType: EVIDENCE_TYPE_TO_DB[draft.confirmationEvidenceType],
        confirmationEvidenceRef: draft.confirmationEvidenceRef,
        scheduledStart: draft.start,
        scheduledEnd: draft.end,
        ownerUserId: draft.ownerUserId,
      },
    });

    const organizerEmail = env.SMTP_FROM || env.SMTP_USER;
    // ONDA-021 P0-03: o convite ICS/e-mail só sai quando existe um evento REAL no Google
    // (`googleEventId` devolvido pelo provedor). Sem ele, `iCalUID`/`googleEventId` seriam
    // fabricados localmente — um .ics com UID inventado faz o calendário do lead criar um
    // evento "fantasma" que nenhum update/cancelamento futuro conseguirá reconciliar.
    if (organizerEmail && googleEventId) {
      // UID estável do convite = iCalUID real do Google (fallback: o próprio googleEventId,
      // também devolvido pelo provedor) — nunca um valor gerado localmente.
      const inviteUid = iCalUID ?? googleEventId;
      const inviteContext = { organizationId: draft.organizationId, leadId: draft.leadId };
      await Promise.all(
        draft.attendeeEmails.map((to) =>
          sendInviteBestEffort(
            to,
            {
              uid: inviteUid,
              title: draft.title,
              notes: '',
              start: draft.start,
              end: draft.end,
              timeZone: DEFAULT_TIMEZONE,
              organizerEmail,
              attendeeEmails: [to],
              meetUrl,
            },
            inviteContext,
          ),
        ),
      );
    }

    return { googleEventId, meetUrl, iCalUID };
  },
};
