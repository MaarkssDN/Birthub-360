/**
 * Evento de auditoria do booking nativo (Fatia 5 prep) — construtor puro
 * do registro que o wiring grava no mecanismo de auditoria existente (sem
 * trilha paralela). Sem PII: nada de e-mail/telefone/nome do visitante no
 * evento; só ids, ator e transição de horário.
 */
export type BookingAuditAction = 'created' | 'cancelled' | 'rescheduled';
export type BookingAuditActor = 'visitor' | 'host' | 'system';

export interface BookingAuditEvent {
  action: BookingAuditAction;
  actor: BookingAuditActor;
  organizationId: string;
  linkId: string;
  activityId: string;
  leadId: string | null;
  /** Início anterior (reschedule) em ISO; null nos demais. */
  previousStart: string | null;
  /** Novo início (created/reschedule) em ISO; null no cancelamento. */
  newStart: string | null;
  /** Google foi atualizado/cancelado de verdade; null = não aplicável. */
  googleSynced: boolean | null;
  at: string;
}

export function buildBookingAuditEvent(input: {
  action: BookingAuditAction;
  actor: BookingAuditActor;
  organizationId: string;
  linkId: string;
  activityId: string;
  leadId?: string | null;
  previousStart?: Date | null;
  newStart?: Date | null;
  googleSynced?: boolean | null;
  at?: Date;
}): BookingAuditEvent {
  return {
    action: input.action,
    actor: input.actor,
    organizationId: input.organizationId,
    linkId: input.linkId,
    activityId: input.activityId,
    leadId: input.leadId ?? null,
    previousStart: input.previousStart ? input.previousStart.toISOString() : null,
    newStart: input.newStart ? input.newStart.toISOString() : null,
    googleSynced: input.googleSynced ?? null,
    at: (input.at ?? new Date()).toISOString(),
  };
}
