import { prisma } from '../../lib/prisma.js';
import { connection } from '../../lib/queue/redis.js';
import { logger } from '../../lib/logger.js';
import {
  isRepLocked,
  isRepOnVacation,
  selectTenantRoundRobinDeterministic,
} from '../domain/leadRouting.js';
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
 * - Sem CLOSER elegível na org: retorna `null` com motivo observável no
 *   log; o lead permanece sem dono (criação não falha por isso —
 *   comportamento dos chamadores preservado) e nenhum cursor é consumido.
 * - Redis caído não para a atribuição nem duplica (R1 do G4 da Fatia 1):
 *   sem o INCR, o cursor de fallback é a contagem de leads da org já com
 *   dono no pool elegível — avança a cada atribuição e mantém o rodízio
 *   aproximado; chamadas concorrentes no fallback podem ler a mesma
 *   contagem e cair no mesmo closer (viés temporário, nunca o mesmo lead
 *   duas vezes: o claim condicional continua sendo a guarda). O caminho
 *   é observável no log (`redis_unavailable_fallback_cursor` /
 *   `cursorSource`). Se o banco também falhar, o erro propaga e nenhum
 *   owner é gravado.
 *
 * Elegibilidade (Fatia 2, desenho `47-pesos-ferias-desenho.md`): papel
 * CLOSER ∧ `routingActive` ∧ fora de férias `[vacationStartsAt,
 * vacationEndsAt)` UTC ∧ `lockedUntil` não futuro, com motivo por excluído
 * na trilha. Peso proporcional por ciclo expandido determinístico; lead
 * com `score >= Organization.routingHotScoreThreshold` vai à faixa de
 * peso ≥ `routingHotWeightThreshold` (vazia ⇒ pool inteiro, motivo na
 * trilha). Score null = faixa comum. Pool segue só CLOSER — SDR e regra
 * por organização são decisão de Marcelo, não antecipados aqui.
 */
export async function assignLeadRoundRobin(
  organizationId: string,
  leadId: string,
  options?: { score?: number | null },
): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { owner: true, score: true },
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

  const [users, organization] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId, role: 'CLOSER' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        createdAt: true,
        lockedUntil: true,
        routingActive: true,
        performanceWeight: true,
        vacationStartsAt: true,
        vacationEndsAt: true,
      },
    }),
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { routingHotScoreThreshold: true, routingHotWeightThreshold: true },
    }),
  ]);

  const now = new Date();
  const candidates = users.map((user) => ({
    id: user.id,
    name: user.name,
    routingActive: user.routingActive,
    performanceWeight: user.performanceWeight,
    vacationStartsAt: user.vacationStartsAt,
    vacationEndsAt: user.vacationEndsAt,
    createdAt: user.createdAt,
    lockedUntil: user.lockedUntil,
  }));
  // Mesma precedência do seletor puro: inativo → ferias → bloqueado.
  const excluded = candidates.flatMap((c) => {
    if (!c.routingActive) return [{ repId: c.id, reason: 'inativo' as const }];
    if (isRepOnVacation(c, now)) return [{ repId: c.id, reason: 'ferias' as const }];
    if (isRepLocked(c, now)) return [{ repId: c.id, reason: 'bloqueado' as const }];
    return [];
  });
  const excludedIds = new Set(excluded.map((e) => e.repId));
  const eligibleIds = candidates.filter((c) => !excludedIds.has(c.id)).map((c) => c.id);

  if (eligibleIds.length === 0) {
    logger.warn(
      { organizationId, leadId, reason: 'no_eligible_closer', excluded },
      'Round-robin não atribuiu: nenhum CLOSER elegível na organização',
    );
    return null;
  }

  // INCR atômico: cada chamada concorrente recebe um cursor distinto.
  // A chave nasce em 1, então cursor = retorno - 1 (0 = primeira atribuição).
  let cursor: number;
  let cursorSource: 'redis' | 'db_count_fallback';
  try {
    cursor = (await connection.incr(`roundrobin:${organizationId}:cursor`)) - 1;
    cursorSource = 'redis';
  } catch (error) {
    // R1 do G4: Redis caído não para a atribuição. Fallback determinístico
    // pela contagem de leads já atribuídos ao pool; claim condicional
    // impede duplicar o mesmo lead mesmo com cursor repetido.
    cursor = await prisma.lead.count({
      where: { organizationId, deletedAt: null, owner: { in: eligibleIds } },
    });
    cursorSource = 'db_count_fallback';
    logger.warn(
      {
        organizationId,
        leadId,
        reason: 'redis_unavailable_fallback_cursor',
        cursor,
        error: error instanceof Error ? error.message : String(error),
      },
      'Round-robin sem Redis: cursor de fallback pela contagem de leads do pool',
    );
  }

  const decision = selectTenantRoundRobinDeterministic({
    tenantId: organizationId,
    candidates,
    cursor,
    canonicalOrder: 'createdAt-id',
    now,
    score: options?.score !== undefined ? options.score : lead.score,
    hotScoreThreshold: organization?.routingHotScoreThreshold ?? 75,
    hotWeightThreshold: organization?.routingHotWeightThreshold ?? 3,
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
        cursor,
        cursorSource,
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
      cursor,
      cursorSource,
      tenantOffset: decision.tenantOffset,
      eligibleRepIds: decision.eligibleRepIds,
      eligibleWeights: decision.eligibleWeights,
      excluded: decision.excluded,
      cycleLength: decision.cycleLength,
      cyclePosition: decision.cyclePosition,
      scoreBand: decision.scoreBand,
      snapshotHash: decision.snapshotHash,
      strategy: decision.strategy,
    },
    'Lead atribuído via round-robin',
  );

  return assignedUserId;
}
