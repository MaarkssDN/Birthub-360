/**
 * Ciclo de vida da solicitação DSR + SLA do art. 19.
 *
 * Regra única e testável para o que hoje vive implícito no service:
 * transições válidas (terminal não reabre), prazo de 15 dias, nível de
 * urgência e expiração do token de verificação (72h). Fail-closed:
 * transição fora da tabela é recusada, nunca "ajustada" em silêncio.
 */
import {
  DSR_SLA_DAYS,
  DSR_VERIFICATION_TTL_HOURS,
  type DsrStatus,
} from './types.js';

const TRANSITIONS: Readonly<Record<DsrStatus, readonly DsrStatus[]>> = {
  PENDING_VERIFICATION: ['VERIFIED', 'REJECTED'],
  VERIFIED: ['IN_PROGRESS', 'COMPLETED', 'REJECTED'],
  IN_PROGRESS: ['COMPLETED', 'REJECTED'],
  COMPLETED: [],
  REJECTED: [],
};

export function isTerminalStatus(status: DsrStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

export function canTransition(from: DsrStatus, to: DsrStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export type TransitionResult =
  | { ok: true; from: DsrStatus; to: DsrStatus }
  | { ok: false; error: string };

export function assertTransition(from: DsrStatus, to: DsrStatus): TransitionResult {
  if (canTransition(from, to)) return { ok: true, from, to };
  return { ok: false, error: `dsr: transição inválida ${from} -> ${to}` };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Prazo final de resposta: solicitação + 15 dias (art. 19). */
export function dsrDeadline(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + DSR_SLA_DAYS * DAY_MS);
}

export type SlaLevel = 'ON_TRACK' | 'DUE_SOON' | 'OVERDUE' | 'CLOSED';

export interface SlaAssessment {
  deadline: string;
  /** Dias inteiros restantes (negativo = dias de atraso). */
  daysRemaining: number;
  level: SlaLevel;
}

export function assessSla(input: {
  status: DsrStatus;
  requestedAt: Date;
  now: Date;
}): SlaAssessment {
  const deadline = dsrDeadline(input.requestedAt);
  const daysRemaining = Math.ceil((deadline.getTime() - input.now.getTime()) / DAY_MS);
  const level: SlaLevel = isTerminalStatus(input.status)
    ? 'CLOSED'
    : daysRemaining < 0
      ? 'OVERDUE'
      : daysRemaining <= 3
        ? 'DUE_SOON'
        : 'ON_TRACK';
  return { deadline: deadline.toISOString(), daysRemaining, level };
}

/** Token de verificação expira 72h após a solicitação (uso único é do service). */
export function isVerificationExpired(requestedAt: Date, now: Date): boolean {
  return now.getTime() - requestedAt.getTime() > DSR_VERIFICATION_TTL_HOURS * 60 * 60 * 1000;
}
