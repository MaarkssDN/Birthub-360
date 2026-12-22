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
    // INCR saudável retorna inteiro >= 1. Zero/negativo/fracionário/fora do
    // inteiro seguro = chave corrompida ou escrita externa na chave do
    // tenant: não inventar índice com Math.abs (enviesava a distribuição
    // em silêncio) — lança e o chamador usa o fallback no Postgres.
    if (!Number.isSafeInteger(counter) || counter < 1) {
      throw new Error(`Redis INCR retornou valor inválido: ${counter}`);
    }
    return (counter - 1) % totalClosers;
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
    // Soft-deleted não conta: lead excluído não é carga atual de ninguém e
    // enviesaria o índice do fallback para sempre.
    where: { organizationId, owner: { in: closerIds }, deletedAt: null },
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
 * - Disponibilidade real (parcial B2-12, sem schema novo): CLOSER com conta
 *   bloqueada (`lockedUntil` futuro, não consegue logar) não recebe lead;
 *   lead soft-deleted nunca é atribuído nem conta no fallback. Férias/peso
 *   seguem sem campo persistido — fatia de schema/UI de outros donos.
 */
export async function assignLeadRoundRobin(
  organizationId: string,
  leadId: string,
): Promise<string | null> {
  if (organizationId.trim().length === 0 || leadId.trim().length === 0) {
    throw new Error('organizationId e leadId são obrigatórios para atribuição round-robin.');
  }

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { owner: true },
  });

  if (!lead) return null;
  // owner é String? livre (import/Bitrix): '' ou só espaços é "sem dono",
  // não um dono. Antes, esse lead passava daqui, mas a escrita condicional
  // com owner: null não casava e ele voltava sem dono para sempre.
  if (lead.owner && lead.owner.trim().length > 0) return lead.owner;

  const users = await prisma.user.findMany({
    where: {
      organizationId,
      role: 'CLOSER',
      // Conta bloqueada não loga: atribuir a ela é lead parado sem dono real.
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
    },
    // Desempate por id: createdAt igual (seed/import em lote) não pode tornar
    // a ordem do rodízio dependente do plano de consulta do banco.
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    // Só o id: sem select, o Prisma traria a linha inteira do User
    // (incl. passwordHash) para a memória a cada atribuição.
    select: { id: true },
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

  // Escrita condicional sobre o valor EXATO observado (null, '' ou espaços):
  // só atribui se ninguém mexeu no dono desde a leitura. Se uma chamada
  // concorrente/retry já atribuiu, devolvemos o dono vigente sem
  // sobrescrever nem duplicar histórico.
  const updated = await prisma.lead.updateMany({
    where: { id: leadId, organizationId, owner: lead.owner, deletedAt: null },
    data: { owner: assignedUserId },
  });

  if (updated.count === 0) {
    const current = await prisma.lead.findFirst({
      where: { id: leadId, organizationId, deletedAt: null },
      select: { owner: true },
    });
    return current?.owner && current.owner.trim().length > 0 ? current.owner : null;
  }

  // A atribuição por round-robin só acontece em lead sem dono (null/vazio),
  // então o valor anterior é sempre vazio — registrado como atribuição de origem
  // 'round_robin' na Jornada (handoffs), distinguível de uma troca entre pessoas.
  try {
    await recordLeadFieldChanges(
      organizationId,
      leadId,
      { owner: lead.owner },
      { owner: assignedUserId },
      { source: 'round_robin' },
    );
  } catch (err) {
    // A atribuição já persistiu (updateMany acima) e é a verdade operacional.
    // Se o histórico falhar, propagar o erro faria o chamador tratar como
    // "não atribuído" e o retry idempotente devolveria o dono sem nunca
    // registrar a Jornada. Falha observável, atribuição mantida.
    logger.warn(
      { err, organizationId, leadId },
      'Round-robin: lead atribuído, mas registro de histórico falhou',
    );
  }

  return assignedUserId;
}
