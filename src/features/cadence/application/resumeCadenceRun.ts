import {
  applyOptOutStop,
  applyReplyStop,
  type CadenceChannel,
  type CadenceRunState,
  resumeCadenceRun,
} from '../domain/cadence.js';
import type { OptOutRepository } from '../domain/optOut.js';
import { checkCadenceStartEligibility } from './cadenceEligibility.js';
import type { LeadSubjectResolver } from './cadenceService.js';

/**
 * Retomada manual protegida — fecha o gap apontado no domínio (`decideCadenceAction`):
 * opt-out e resposta do lead têm precedência sobre `paused`, e quem retoma deve re-checar
 * os dois em vez de só virar o status para `active`. Sem isto, um run pausado cujo titular
 * pediu descadastro (ou respondeu) durante a pausa voltava a `active` na rota de resume e
 * só era encerrado no próximo tick do scheduler — janela em que a tela/relatórios mostravam
 * cadência ativa para quem já tinha saído, e qualquer caminho de despacho fora do tick
 * encontraria o run elegível.
 *
 * Regras:
 * - Run que não está `paused`: devolve inalterado (idempotente, sem I/O).
 * - Opt-out (registro unificado, qualquer canal distinto da sequência) ou supressão de
 *   contato (`contactOptOutBlocked`, flags/LGPD resolvidas pela rota): encerra `opt-out`.
 * - Resposta do lead desde `run.startedAt` (corte DEBT-0008 — resposta histórica anterior
 *   ao run nunca encerra): encerra `lead-reply`.
 * - Erros de consulta propagam (fail-closed): falha de banco nunca vira "pode retomar".
 */
export interface ResumeCadenceRunDeps {
  optOutRepo: OptOutRepository;
  subjectResolver: LeadSubjectResolver;
  hasLeadReplied: (organizationId: string, leadId: string, since: Date) => Promise<boolean>;
  /** Supressão por contato (flags customFields/anonimização) já resolvida pela rota. */
  contactOptOutBlocked?: boolean;
}

export async function resumeCadenceRunGuarded(
  deps: ResumeCadenceRunDeps,
  organizationId: string,
  run: CadenceRunState,
  sequenceChannels: readonly CadenceChannel[],
  now: Date,
): Promise<CadenceRunState> {
  if (run.status !== 'paused') return run;
  if (run.organizationId !== organizationId) {
    throw new Error(
      `CadenceRun ${run.id} inconsistente com a organização informada — retomada abortada.`,
    );
  }

  if (deps.contactOptOutBlocked) return applyOptOutStop(run, now);

  const eligibility = await checkCadenceStartEligibility(
    { optOutRepo: deps.optOutRepo, subjectResolver: deps.subjectResolver },
    organizationId,
    run.leadId,
    sequenceChannels,
  );
  if (!eligibility.eligible) return applyOptOutStop(run, now);

  if (await deps.hasLeadReplied(organizationId, run.leadId, run.startedAt)) {
    return applyReplyStop(run, now);
  }

  return resumeCadenceRun(run);
}
