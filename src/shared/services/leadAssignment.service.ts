import { prisma } from '../../lib/prisma.js';
import { connection } from '../../lib/queue/redis.js';
import { logger } from '../../lib/logger.js';
import { recordLeadFieldChanges } from './leadFieldChangeHistory.service.js';

/**
 * Tempo máximo de espera pelo contador no Redis antes de cair para o fallback
 * no Postgres. Curto de propósito: o Redis é otimização de distribuição, nunca
 * pode segurar (nem derrubar) a criação/atribuição do lead — ressalva B2-11.
 */
const REDIS_COUNTER_TIMEOUT_MS = 250;

/**
 * Índice rotativo via Redis (INCR atômico por tenant). Lança em erro/timeout/
 * resposta inválida para o chamador usar o fallback — nunca retorna índice
 * inventado silenciosamente.
 */
async function nextIndexFromRedis(organizationId: string, totalClosers: number): Promise<number> {
  const key = `roundrobin:${organizationId}:last_assigned_index`;

  // INCR cria a chave começando em 1 se ela não existir; subtraímos 1 para a
  // primeira atribuição usar o índice 0, sem corrida entre requisições.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const counter = await Promise.race([
      connection.incr(key),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Redis INCR timeout após ${REDIS_COUNTER_TIMEOUT_MS}ms`)),
          REDIS_COUNTER_TIMEOUT_MS,
        );
      }),
    ]);
    if (!Number.isFinite(counter)) {
      throw new Error(`Redis INCR retornou valor inválido: ${counter}`);
    }
    return Math.abs(counter - 1) % totalClosers;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fallback sem Redis (B2-11): deriva o índice da contagem de leads já
 * atribuídos aos CLOSERs atuais do tenant, no Postgres — a fonte de verdade.
 * Escopado por `organizationId` na consulta, então nenhum contador cruza
 * tenant. Não é um segundo contador persistido (sem dual-counter para
 * reconciliar): é uma leitura do estado real de atribuições. Sob concorrência
 * extrema dois leads podem cair no mesmo closer; isso é preferível a lead sem
 * dono, e o caminho Redis continua sendo o distribuidor fino quando saudável.
 */
async function nextIndexFromDatabase(organizationId: string, closerIds: string[]): Promise<number> {
  const assignedCount = await prisma.lead.count({
    where: { organizationId, owner: { in: closerIds } },
  });
  return assignedCount % closerIds.length;
}

/**
 * Assigns a lead to the next available CLOSER in the organization using a
 * round-robin strategy.
 *
 * Garantias (B2-11):
 * - Tenant: o lead é localizado por `{ id, organizationId }`; lead de outro
 *   tenant (ou inexistente) retorna `null` sem tocar em nada.
 * - Idempotência: lead que já tem dono retorna o dono atual sem incrementar
 *   contador nem gravar histórico; a escrita usa `updateMany` com
 *   `owner: null`, então uma corrida/retry nunca troca um dono já atribuído.
 * - Redis fora do ar (erro ou timeout) não impede a atribuição: cai para o
 *   fallback no Postgres e registra `logger.warn` observável (sem PII).
 */
export async function assignLeadRoundRobin(
  organizationId: string,
  leadId: string,
): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId },
    select: { owner: true },
  });

  if (!lead) return null;
  if (lead.owner) return lead.owner;

  const users = await prisma.user.findMany({
    where: { organizationId, role: 'CLOSER' },
    orderBy: { createdAt: 'asc' },
  });

  if (users.length === 0) return null;

  let nextIndex: number;
  try {
    nextIndex = await nextIndexFromRedis(organizationId, users.length);
  } catch (err) {
    logger.warn(
      { err, organizationId },
      'Round-robin: Redis indisponível, usando fallback de contagem no Postgres',
    );
    nextIndex = await nextIndexFromDatabase(
      organizationId,
      users.map((user) => user.id),
    );
  }

  const assignedUserId = users[nextIndex].id;

  // Escrita condicional: só atribui se o lead continuar sem dono neste tenant.
  // Se uma chamada concorrente/retry já atribuiu, devolvemos o dono vigente
  // sem sobrescrever nem duplicar histórico.
  const updated = await prisma.lead.updateMany({
    where: { id: leadId, organizationId, owner: null },
    data: { owner: assignedUserId },
  });

  if (updated.count === 0) {
    const current = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { owner: true },
    });
    return current?.owner ?? null;
  }

  // A atribuição por round-robin só acontece em lead sem dono, então o valor
  // anterior é sempre vazio — registrado como atribuição de origem
  // 'round_robin' na Jornada (handoffs), distinguível de uma troca entre pessoas.
  await recordLeadFieldChanges(
    organizationId,
    leadId,
    { owner: null },
    { owner: assignedUserId },
    { source: 'round_robin' },
  );

  return assignedUserId;
}
