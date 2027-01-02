import type { OptOutRepository } from '../../../shared/domain/optOut.js';
import { isOptedOut } from '../../../shared/services/optOutService.js';
import { isPlausibleEmail } from '../../email/emailAddress.js';
import { logger } from '../../logger.js';

/**
 * Guarda de opt-out na porta de envio de e-mail (Ícaro 55, F2 do inventário).
 *
 * Lacuna: domínio (`shared/domain/optOut.ts`), schema (`OptOutRecord`) e adaptador Prisma já
 * existiam e a cadência já consultava `isOptedOut`, mas a porta de envio de e-mail
 * (`sendEmail` legado + registro outbound F1) não consultava nada antes de disparar — um
 * descadastro registrado não bloqueava um envio comercial direto.
 *
 * Fiação: automação "Notificar equipe" (canal e-mail) passa por aqui — `to` vem de
 * template do evento e pode ser o titular. Cadência/cold e-mail/IA já consultam
 * `isOptOut`/`checkOptOutStatus` nos próprios chamadores (guarda equivalente provada);
 * transacionais (auth/booking/DSR/convite) ficam fora por desenho. O transporte é
 * injetado — em teste, provedor falso; nenhum envio real acontece neste módulo.
 *
 * Fail-closed: se a consulta de opt-out falhar, o envio NÃO acontece
 * (`blocked_check_failed`) — opt-out é a trava mais forte do domínio, e enviar sem saber
 * é pior do que atrasar um envio. Log sem PII: só `organizationId` e o desfecho, nunca
 * e-mail/lead do destinatário.
 */

export interface GuardedEmailSendInput {
  organizationId: string;
  toEmail: string;
  leadId?: string | null;
}

export type GuardedEmailSendOutcome<T> =
  | { status: 'sent'; result: T }
  | { status: 'blocked_opt_out' }
  | { status: 'blocked_check_failed' }
  | { status: 'invalid' };

export interface GuardedEmailSendDeps<T> {
  /** Transporte real do chamador (SMTP); aqui só é invocado após a guarda liberar. */
  send: () => Promise<T>;
  /** Injetável para teste; padrão é o adaptador Prisma sobre `OptOutRecord`. */
  optOutRepo?: OptOutRepository;
}

export async function sendEmailWithOptOutGuard<T>(
  input: GuardedEmailSendInput,
  deps: GuardedEmailSendDeps<T>,
): Promise<GuardedEmailSendOutcome<T>> {
  const organizationId = input.organizationId?.trim();
  const toEmail = input.toEmail?.trim();
  // Destinatario unico e plausivel, fail-closed: lista ("a@x, b@y") ou display-name
  // ("Lead <lead@x>") nao casaria com o opt-out na consulta, mas o transporte
  // entregaria a todos - contorno da guarda (G4 PR #1491, item B1).
  if (!organizationId || !toEmail || !isPlausibleEmail(toEmail)) return { status: 'invalid' };

  const repo =
    deps.optOutRepo ??
    new (await import('../../../shared/infra/PrismaOptOutRepository.js')).PrismaOptOutRepository();

  let optedOut: boolean;
  try {
    optedOut = await isOptedOut(
      repo,
      organizationId,
      { leadId: input.leadId ?? null, email: toEmail },
      'email',
    );
  } catch (error) {
    logger.warn(
      { err: error, organizationId },
      'Consulta de opt-out falhou; envio de e-mail bloqueado (fail-closed).',
    );
    return { status: 'blocked_check_failed' };
  }

  if (optedOut) {
    logger.info(
      { organizationId },
      'Envio de e-mail bloqueado por opt-out do destinatário nesta organização.',
    );
    return { status: 'blocked_opt_out' };
  }

  return { status: 'sent', result: await deps.send() };
}
