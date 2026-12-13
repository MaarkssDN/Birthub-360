import { prisma } from '../../lib/prisma.js';
import { connection } from '../../lib/queue/redis.js';
import { logger } from '../../lib/logger.js';
import { selectTenantRoundRobinDeterministic } from '../domain/leadRouting.js';
import { recordLeadFieldChanges } from './leadFieldChangeHistory.service.js';

/**
 * Atribui um lead sem dono ao próximo CLOSER da organização (Fatia 1 do
 * roteamento — Agente 47 Dante; desenho em
 * `blueprint-45-repos/preparacao/47-playbooks-roteamento-desenho.md`).
 *
 * Semântica única de produção: seletor determinístico por tenant
 * (`selectTenantRoundRobinDeterministic`, ordem canônica `createdAt,id` — a
 * ordem de entrada que a produção já usava, agora com desempate) com cursor
 * atômico no Redis (`INCR roundrobin:<org>:cursor`, chave nova versionada;
 * a antiga `last_assigned_index` não é mais lida).
 *
 * Garantias:
 * - Isolamento: lead só é tocado se pertencer à organização e não estiver
 *   deletado; org divergente/lead inexistente retorna `null` sem escrever.
 * - Idempotência/sem sobrescrita: lead que já tem dono retorna o dono atual
 *   sem consumir cursor; a escrita é um claim condicional
 *   (`updateMany` com `owner: null`), então corrida com atribuição manual ou
 *   com outro rodízio nunca sobrescreve — quem perde o claim devolve o dono
 *   vencedor.
 * - Auditoria só após claim vencido, com anterior `null` provado pela guarda,
 *   origem `round_robin`; trilha da decisão (cursor/offset/elegíveis/
 *   estratégia, sem PII) vai no log estruturado.
 * - Sem CLOSER na org: retorna `null` com motivo observável no log; o lead
 *   permanece sem dono (criação não falha por isso — comportamento dos
 *   chamadores preservado). Erro do Redis/seletor propaga para o chamador
 *   registrar; nenhum owner é gravado nesse caminho.
 *
 * Elegibilidade hoje é só papel CLOSER: o schema de User ainda não tem
 * ativo/férias/peso (Fatia 2, depende de schema + ficha C2), por isso os
 * candidatos entram como `active: true, onVacation: false`.
 */
export async function assignLeadRoundRobin(
  organizationId: string,
  leadId: string,
): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { owner: true },
  });
  if (!lead) {
    logger.warn(
      { organizationId, leadId, reason: 'lead_not_found_in_org' },
      'Round-robin não atribuiu: lead inexistente nesta organização',
    );
    return null;
  }
  if (lead.owner) {
    logger.info(
      { organizationId, leadId, reason: 'already_owned', owner: lead.owner },
      'Round-robin não atribuiu: lead já tem dono',
    );
    return lead.owner;
  }

  const users = await prisma.user.findMany({
    where: { organizationId, role: 'CLOSER' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, createdAt: true },
  });

  if (users.length === 0) {
    logger.warn(
      { organizationId, leadId, reason: 'no_eligible_closer' },
      'Round-robin não atribuiu: nenhum CLOSER na organização',
    );
    return null;
  }

  // INCR atômico: cada chamada concorrente recebe um cursor distinto.
  // A chave nasce em 1, então cursor = retorno - 1 (0 = primeira atribuição).
  const counter = await connection.incr(`roundrobin:${organizationId}:cursor`);
  const decision = selectTenantRoundRobinDeterministic({
    tenantId: organizationId,
    candidates: users.map((user) => ({
      id: user.id,
      name: user.name,
      active: true,
      onVacation: false,
      createdAt: user.createdAt,
    })),
    cursor: counter - 1,
    canonicalOrder: 'createdAt-id',
  });
  const assignedUserId = decision.assignedRepId;

  // Claim condicional: só escreve se o lead continua sem dono nesta org.
  const claim = await prisma.lead.updateMany({
    where: { id: leadId, organizationId, deletedAt: null, owner: null },
    data: { owner: assignedUserId },
  });
  if (claim.count === 0) {
    const current = await prisma.lead.findFirst({
      where: { id: leadId, organizationId, deletedAt: null },
      select: { owner: true },
    });
    logger.warn(
      {
        organizationId,
        leadId,
        reason: current?.owner ? 'claim_lost_already_owned' : 'lead_not_found_in_org',
        assignedRepId: assignedUserId,
        cursor: counter - 1,
        strategy: decision.strategy,
      },
      'Round-robin não atribuiu: claim perdido, dono existente preservado',
    );
    return current?.owner ?? null;
  }

  await recordLeadFieldChanges(
    organizationId,
    leadId,
    { owner: null },
    { owner: assignedUserId },
    { source: 'round_robin' },
  );
  logger.info(
    {
      organizationId,
      leadId,
      assignedRepId: assignedUserId,
      cursor: counter - 1,
      tenantOffset: decision.tenantOffset,
      eligibleRepIds: decision.eligibleRepIds,
      strategy: decision.strategy,
    },
    'Lead atribuído via round-robin',
  );

  return assignedUserId;
}
