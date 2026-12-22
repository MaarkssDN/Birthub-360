import { logger } from '../../lib/logger.js';
import {
  anyRecordBlocksChannel,
  type CadenceChannel,
  hasAnyIdentifier,
  normalizeOptOutChannel,
  normalizeOptOutIdentifier,
  normalizeOptOutOriginChannel,
  normalizeOptOutScope,
  normalizeOptOutSubject,
  type OptOutRecord,
  type OptOutRepository,
  type OptOutSubject,
  type RecordOptOutInput,
} from '../domain/optOut.js';

/**
 * Camada de aplicação do opt-out unificado: orquestra a porta `OptOutRepository` em cima das
 * regras puras de `domain/optOut.ts`. Nenhuma função aqui assume qual adaptador (memória, Prisma)
 * está por trás — é isso que permite os canais (05/06/12) chamarem exatamente esta API assim que
 * o adaptador Prisma real existir (ver `17-para-05-06-12-contrato-optout.md`).
 */

/** Lançado por `assertNotOptedOut` — o chamador decide como tratar (registrar tentativa 'skipped', nunca lançar direto ao usuário). */
export class OptOutBlockedError extends Error {
  constructor(public readonly channel: CadenceChannel) {
    super(`Contato bloqueado por opt-out no canal '${channel}'.`);
    this.name = 'OptOutBlockedError';
  }
}

/**
 * Registra um pedido de opt-out. Devolve `null` (em vez de lançar) quando o sujeito não tem
 * nenhum identificador aproveitável — mesma disciplina de `recordOptOut` em
 * `callSuppression.service.ts`: melhor logar e não gravar do que gravar um registro inerte que
 * nunca vai casar com nada.
 */
export async function recordOptOut(
  repo: OptOutRepository,
  input: RecordOptOutInput,
): Promise<OptOutRecord | null> {
  const normalized = normalizeOptOutSubject(input.subject);
  // Tenant/escopo/origem/ator copiados (importação/IA/manual) casam a forma
  // limpa na fonte central — gravados crus, o registro existia mas nunca
  // bloqueava a consulta limpa (bypass de consentimento, R626-2).
  const organizationId = normalizeOptOutIdentifier(input.organizationId);
  const scope = normalizeOptOutScope(input.scope);
  const originChannel = normalizeOptOutOriginChannel(input.originChannel);
  if (!organizationId || !hasAnyIdentifier(normalized)) {
    logger.warn(
      { organizationId, originChannel },
      'Pedido de opt-out sem tenant ou identificador aproveitável (sem leadId, e-mail ou telefone válido) — nada foi bloqueado.',
    );
    return null;
  }

  const record = await repo.create({
    organizationId,
    scope,
    leadId: normalized.leadId,
    email: normalized.email,
    phoneE164: normalized.phoneE164,
    originChannel,
    reason: input.reason ?? null,
    evidence: input.evidence ?? null,
    requestedBy: normalizeOptOutIdentifier(input.requestedBy),
  });

  logger.info(
    {
      organizationId,
      scope,
      originChannel,
      leadId: normalized.leadId,
      // Nunca logar e-mail/telefone completos em texto puro (mesma disciplina de PII de cold-email.service.ts).
      hasEmail: normalized.email !== null,
      hasPhone: normalized.phoneE164 !== null,
    },
    'Opt-out registrado.',
  );

  return record;
}

/**
 * Consulta obrigatória antes de qualquer disparo, nos três canais. Um sujeito sem identificador
 * algum nunca está bloqueado (não há o que consultar) — mas também nunca deveria chegar aqui: o
 * canal chamador já precisaria de pelo menos um identificador para saber para quem enviar.
 */
export async function isOptedOut(
  repo: OptOutRepository,
  organizationId: string,
  subject: OptOutSubject,
  channel: CadenceChannel,
): Promise<boolean> {
  const normalizedOrganizationId = normalizeOptOutIdentifier(organizationId);
  // Sem tenant real não há prova de elegibilidade: fail-closed, nunca liberar
  // disparo consultando tenant fantasma/só-invisível.
  if (!normalizedOrganizationId) return true;
  const normalized = normalizeOptOutSubject(subject);
  if (!hasAnyIdentifier(normalized)) return false;

  const matches = await repo.findMatches(normalizedOrganizationId, normalized);
  return anyRecordBlocksChannel(matches, channel);
}

/** Mesma checagem de `isOptedOut`, mas lança em vez de devolver booleano — para caminhos que preferem short-circuit por exceção. */
export async function assertNotOptedOut(
  repo: OptOutRepository,
  organizationId: string,
  subject: OptOutSubject,
  channel: CadenceChannel,
): Promise<void> {
  if (await isOptedOut(repo, organizationId, subject, channel)) {
    throw new OptOutBlockedError(normalizeOptOutChannel(channel) ?? channel);
  }
}

export type { CadenceChannel, OptOutRecord, OptOutRepository, OptOutSubject, RecordOptOutInput };
export { normalizeOptOutSubject };

export {
  assertOptOutStatus,
  checkOptOutStatus,
  isOptOutKeyword,
  type OptOutChannel,
  type OptOutCheckResult,
  OptOutSuppressedError,
  recordContactOptOut,
} from './optOutCheck.service.js';
