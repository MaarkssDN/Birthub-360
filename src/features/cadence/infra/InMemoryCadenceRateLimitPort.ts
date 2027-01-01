import type { CadenceRateLimitPort } from '../application/rateLimitService.js';
import { normalizeOptOutChannel } from '../domain/optOut.js';
import {
  cleanRateLimitCopyText,
  extractEmailDomain,
  type LastSentTouch,
} from '../domain/rateLimit.js';
import type { InMemoryCadenceRunRepository } from './InMemoryCadenceRunRepository.js';

/**
 * Implementação em memória de `CadenceRateLimitPort`, usada nos testes — deriva as contagens
 * diretamente dos `CadenceRunState` já seedados no MESMO `InMemoryCadenceRunRepository` usado pelo
 * teste (`runRepo.seed(...)`), em vez de manter uma estrutura paralela: assim, um cenário como
 * "duas cadências diferentes miram o mesmo lead" é montado do mesmo jeito que qualquer outro teste
 * deste módulo já monta (seedar mais de um `CadenceRunState` com o mesmo `leadId`, ids/sequenceIds
 * diferentes) — espelhando fielmente o que o adaptador Prisma real (`PrismaCadenceRateLimitPort`)
 * faz contra as tabelas de verdade.
 *
 * O único dado que `CadenceRunState`/`CadenceTouchAttempt` não carregam é o e-mail do contato (só
 * existe via `Lead.contact.email` no schema real) — por isso o construtor recebe um resolvedor de
 * e-mail por `leadId`, equivalente ao `LeadSubjectResolver` já usado pelo resto do teste.
 */
function countsAsDeliveredTouch(attempt: { result: string; providerMessageId?: string | null }) {
  // 'pending' (voz aguardando webhook) e sua forma persistida skipped+providerMessageId
  // já atingiram o contato — contam para cap/espaçamento igual a 'sent'.
  // FIX-CADENCIAS-47: resultado legado em variante conta igual.
  const result = cleanRateLimitCopyText(attempt.result)?.toLowerCase();
  return (
    result === 'sent' ||
    result === 'pending' ||
    (result === 'skipped' && attempt.providerMessageId != null)
  );
}

export class InMemoryCadenceRateLimitPort implements CadenceRateLimitPort {
  constructor(
    private readonly runRepo: InMemoryCadenceRunRepository,
    private readonly resolveEmail: (leadId: string) => string | null,
  ) {}

  async countSentTouchesForContact(
    organizationId: string,
    leadId: string,
    since: Date,
    until: Date,
  ): Promise<number> {
    const runs = await this.runRepo.listByOrganization(organizationId);
    let count = 0;
    for (const run of runs) {
      if (cleanRateLimitCopyText(run.leadId) !== cleanRateLimitCopyText(leadId)) continue;
      for (const attempt of run.attempts) {
        if (
          countsAsDeliveredTouch(attempt) &&
          attempt.attemptedAt >= since &&
          attempt.attemptedAt <= until
        )
          count++;
      }
    }
    return count;
  }

  async countDistinctEmailRecipientsForDomain(
    organizationId: string,
    emailDomain: string,
    since: Date,
    until: Date,
    leadId: string,
  ): Promise<{ distinctRecipientsToday: number; currentLeadAlreadyCounted: boolean }> {
    const runs = await this.runRepo.listByOrganization(organizationId);
    const distinctLeadIds = new Set<string>();
    for (const run of runs) {
      const email = this.resolveEmail(run.leadId);
      if (extractEmailDomain(email) !== extractEmailDomain(`x@${emailDomain}`)) continue;
      const hasSentEmailInWindow = run.attempts.some(
        (a) =>
          normalizeOptOutChannel(a.channel) === 'email' &&
          cleanRateLimitCopyText(a.result)?.toLowerCase() === 'sent' &&
          a.attemptedAt >= since &&
          a.attemptedAt <= until,
      );
      if (hasSentEmailInWindow) {
        const cleanLeadId = cleanRateLimitCopyText(run.leadId);
        if (cleanLeadId) distinctLeadIds.add(cleanLeadId);
      }
    }
    return {
      distinctRecipientsToday: distinctLeadIds.size,
      currentLeadAlreadyCounted: distinctLeadIds.has(cleanRateLimitCopyText(leadId) ?? ''),
    };
  }

  async findLastSentTouch(organizationId: string, leadId: string): Promise<LastSentTouch | null> {
    const runs = await this.runRepo.listByOrganization(organizationId);
    let last: LastSentTouch | null = null;
    for (const run of runs) {
      if (cleanRateLimitCopyText(run.leadId) !== cleanRateLimitCopyText(leadId)) continue;
      for (const attempt of run.attempts) {
        if (!countsAsDeliveredTouch(attempt)) continue;
        if (!last || attempt.attemptedAt > last.attemptedAt) {
          const channel = normalizeOptOutChannel(attempt.channel);
          if (channel) last = { channel, attemptedAt: attempt.attemptedAt };
        }
      }
    }
    return last;
  }
}
