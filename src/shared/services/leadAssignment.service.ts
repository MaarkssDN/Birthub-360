import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { connection } from '../../lib/queue/redis.js';
import { logger } from '../../lib/logger.js';
import { selectTenantRoundRobinDeterministic } from '../domain/leadRouting.js';
import { recordLeadFieldChanges } from './leadFieldChangeHistory.service.js';

// FIX-LEADS-56: cópia de PDF/planilha/página traz fullwidth/zero-width —
// organização/lead em variante consultavam fantasma (lead sem dono em
// silêncio), a chave do round-robin fragmentava por grafia, closer legado
// com role em variante ficava fora da rotação e owner em variante gravava
// incasável. Só-invisível vale ausente: sem consultar nem atribuir.
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCounter(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(cleanCopyText(String(value ?? '')));
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 1;
}

/**
 * Tempo máximo de espera pelo contador no Redis antes de cair para o fallback
 * no Postgres. Curto de propósito: o Redis é otimização de distribuição, nunca
 * pode segurar (nem derrubar) a criação/atribuição do lead — ressalva B2-11.
 */
const REDIS_COUNTER_TIMEOUT_MS = 250;

/**
 * FIX-LEADS-56: cópia de PDF/planilha/página traz fullwidth/zero-width —
 * organização/lead em variante consultavam fantasma (lead sem dono em
 * silêncio), a chave do round-robin fragmentava por grafia, closer legado
 * com id/role em variante ficava fora da rotação e owner em variante gravava
 * incasável. Só-invisível vale ausente: sem consultar nem atribuir.
 */
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRedisCounter(value: unknown): number {
  if (typeof value === 'number') return value;
  const cleaned = cleanCopyText(value);
  return cleaned ? Number(cleaned) : Number.NaN;
}

/**
 * Cursor rotativo via Redis (`INCR roundrobin:<org>:cursor`, chave versionada da
 * Fatia 1). Lança em erro/timeout/resposta inválida para o chamador usar o
 * fallback no Postgres — nunca inventa índice silenciosamente.
 */
async function nextCursorFromRedis(organizationId: string): Promise<number> {
  const key = `roundrobin:${organizationId}:cursor`;

  // INCR cria a chave começando em 1 se ela não existir; subtraímos 1 para a
  // primeira atribuição usar cursor 0, sem corrida entre requisições.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rawCounter = await Promise.race([
 * Artefato de cópia (fullwidth/zero-width) em id/owner: NFKC dobra
 * fullwidth/NBSP e invisíveis (zero-width/BOM/hífen suave) saem — só-invisível
 * vale ausente (''), nunca um tenant/dono fantasma.
function cleanCopyId(value: string): string {
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
 * Índice rotativo via Redis (INCR atômico por tenant). Lança em erro/timeout/
 * resposta inválida para o chamador usar o fallback — nunca retorna índice
 * inventado silenciosamente.
async function nextIndexFromRedis(organizationId: string, totalClosers: number): Promise<number> {
  const key = `roundrobin:${organizationId}:last_assigned_index`;
  // primeira atribuição usar o índice 0, sem corrida entre requisições.
    const counter = await Promise.race([
      connection.incr(key),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Redis INCR timeout após ${REDIS_COUNTER_TIMEOUT_MS}ms`)),
          REDIS_COUNTER_TIMEOUT_MS,
        );
      }),
    ]);
    const counter = parseRedisCounter(rawCounter);
    // INCR saudável retorna inteiro >= 1. Zero/negativo/fracionário/fora do
    // inteiro seguro = chave corrompida ou escrita externa na chave do
    // tenant: não inventar índice — lança e o chamador usa o fallback no Postgres.
    if (!Number.isSafeInteger(counter) || counter < 1) {
      throw new Error(`Redis INCR retornou valor inválido: ${rawCounter}`);
    }
    return counter - 1;
    // tenant: não inventar índice com Math.abs (enviesava a distribuição
    // em silêncio) — lança e o chamador usa o fallback no Postgres.
      throw new Error(`Redis INCR retornou valor inválido: ${counter}`);
    return (counter - 1) % totalClosers;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fallback sem Redis (B2-11): deriva o cursor da contagem de leads já
 * atribuídos aos CLOSERs atuais do tenant, no Postgres — a fonte de verdade.
 * Escopado por `organizationId` na consulta, então nenhum contador cruza
 * tenant. Soft-deleted não conta.
 */
async function nextCursorFromDatabase(
  organizationId: string,
  closerIds: string[],
): Promise<number> {
  return prisma.lead.count({
    where: { organizationId, owner: { in: closerIds }, deletedAt: null },
  });
}

/**
 * Atribui um lead sem dono ao próximo CLOSER elegível da organização (Fatia 1 do
 * roteamento — Agente 47 Dante + resiliência B2-11/B2-12 + normalização FIX-LEADS-56).
 *
 * Semântica única de produção: seletor determinístico por tenant
 * (`selectTenantRoundRobinDeterministic`, ordem canônica `createdAt,id`) com
 * cursor atômico no Redis (`INCR roundrobin:<org>:cursor`) e fallback no
 * Postgres quando Redis falha ou estoura timeout.
 *
 * Garantias:
 * - Isolamento: lead só é tocado se pertencer à organização e não estiver
 *   deletado; org divergente/lead inexistente retorna `null` sem escrever.
 * - Idempotência/sem sobrescrita: lead que já tem dono retorna o dono atual
 *   (normalizado) sem consumir cursor; a escrita é um claim condicional
 *   (`updateMany` sobre o valor exato observado), então corrida com atribuição
 *   manual ou com outro rodízio nunca sobrescreve.
 * - Disponibilidade real (parcial B2-12): CLOSER com conta bloqueada
 *   (`lockedUntil` futuro) ou e-mail não verificado (`emailVerified: false`)
 *   não entra no rodízio; `select` nunca carrega `passwordHash`.
 * - Auditoria só após claim vencido (origem `round_robin`), sem desfazer nem
 *   mascarar a atribuição se o histórico falhar; trilha da decisão (cursor/
 *   offset/elegíveis/estratégia, sem PII) vai no log estruturado.
 * Fallback sem Redis (B2-11): deriva o índice da contagem de leads já
 * tenant. Não é um segundo contador persistido (sem dual-counter para
 * reconciliar): é uma leitura do estado real de atribuições. Sob concorrência
 * extrema dois leads podem cair no mesmo closer; isso é preferível a lead sem
 * dono, e o caminho Redis continua sendo o distribuidor fino quando saudável.
async function nextIndexFromDatabase(organizationId: string, closerIds: string[]): Promise<number> {
  const assignedCount = await prisma.lead.count({
    // Soft-deleted não conta: lead excluído não é carga atual de ninguém e
    // enviesaria o índice do fallback para sempre.
  return assignedCount % closerIds.length;
 * Assigns a lead to the next available CLOSER in the organization using a
 * round-robin strategy.
 * Garantias (B2-11):
 * - Tenant: o lead é localizado por `{ id, organizationId }`; lead de outro
 *   tenant (ou inexistente) retorna `null` sem tocar em nada.
 * - Idempotência: lead que já tem dono retorna o dono atual sem incrementar
 *   contador nem gravar histórico; a escrita usa `updateMany` com
 *   `owner: null`, então uma corrida/retry nunca troca um dono já atribuído.
 * - Redis fora do ar (erro ou timeout) não impede a atribuição: cai para o
 *   fallback no Postgres e registra `logger.warn` observável (sem PII).
 * - Disponibilidade real (parcial B2-12, sem schema novo): CLOSER com conta
 *   bloqueada (`lockedUntil` futuro, não consegue logar) ou e-mail não
 *   verificado (`requireEmailVerification` em src/lib/auth.ts barra o login
 *   por senha; conta provisionada por ADMIN já nasce verificada) não recebe
 *   lead; lead soft-deleted nunca é atribuído nem conta no fallback.
 *   Férias/peso seguem sem campo persistido — fatia de schema/UI de outros
 *   donos.
 */
export async function assignLeadRoundRobin(
  rawOrganizationId: string,
  rawLeadId: string,
): Promise<string | null> {
  // Espaços de borda e artefatos de cópia (fullwidth/zero-width) passavam na
  // validação, mas quebravam tenant/chave Redis/histórico depois.
  const organizationId = cleanCopyText(rawOrganizationId);
  const leadId = cleanCopyText(rawLeadId);
  // Espaços de borda (payload/import) passavam na validação, mas quebravam
  // tudo depois: consulta por tenant não casava, a chave Redis virava um
  // contador paralelo por variante e o lead voltava sem dono em silêncio.
  const organizationId = cleanCopyId(rawOrganizationId);
  const leadId = cleanCopyId(rawLeadId);
  if (organizationId.length === 0 || leadId.length === 0) {
    throw new Error('organizationId e leadId são obrigatórios para atribuição round-robin.');
  }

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

  // owner é String? livre (import/Bitrix): '' ou só espaços/invisíveis é "sem dono",
  // não um dono. Antes, esse lead passava daqui, mas a escrita condicional com
  // owner: null não casava e ele voltava sem dono para sempre.
  const normalizedExistingOwner = cleanCopyText(lead.owner);
  if (normalizedExistingOwner.length > 0) {
    if (normalizedExistingOwner !== lead.owner) {
      // ' user-a ' ou variante fullwidth não casa posse/contagem/histórico:
      // normaliza persistindo sobre o valor exato observado.
      const normalized = await prisma.lead.updateMany({
        where: { id: leadId, organizationId, owner: lead.owner, deletedAt: null },
        data: { owner: normalizedExistingOwner },
      });
      if (normalized.count === 0) {
  if (!lead) return null;
  // owner é String? livre (import/Bitrix): '' ou só espaços é "sem dono",
  // não um dono. Antes, esse lead passava daqui, mas a escrita condicional
  // com owner: null não casava e ele voltava sem dono para sempre.
  if (lead.owner && cleanCopyId(lead.owner).length > 0) {
    const normalizedOwner = cleanCopyId(lead.owner);
    if (normalizedOwner !== lead.owner) {
      // ' user-a ' não é o user-a: posse, contagem do fallback e histórico
      // comparam o valor exato, então o dono com espaços de borda é um dono
      // fantasma. Normaliza persistindo sobre o valor exato observado.
        data: { owner: normalizedOwner },
        // Corrida: o dono mudou entre a leitura e a normalização. Devolver
        // o dono lido (obsoleto) faria o chamador tratar o lead como do
        // vendedor errado — relê e devolve o dono vigente, já sem espaços.
        const current = await prisma.lead.findFirst({
          where: { id: leadId, organizationId, deletedAt: null },
          select: { owner: true },
        });
        const currentOwner = cleanCopyText(current?.owner);
        return currentOwner.length > 0 ? currentOwner : null;
      }
    }
    logger.info(
      { organizationId, leadId, reason: 'already_owned', owner: normalizedExistingOwner },
      'Round-robin não atribuiu: lead já tem dono',
    );
    return normalizedExistingOwner;
        return current?.owner && cleanCopyId(current.owner).length > 0
          ? cleanCopyId(current.owner)
          : null;
    return normalizedOwner;
  }

  const users = await prisma.user.findMany({
    where: {
      organizationId,
      role: 'CLOSER',
      // Conta bloqueada não loga: atribuir a ela é lead parado sem dono real.
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
      // E-mail não verificado também não loga (requireEmailVerification).
      // E-mail não verificado também não loga (requireEmailVerification):
      // auto-registro que nunca confirmou o link recebia lead no rodízio e
      // o lead ficava parado com dono que nunca entra. Conta provisionada
      // por ADMIN nasce emailVerified=true (team.service.ts), então nenhum
      // closer operacional é excluído por este filtro.
      emailVerified: true,
    },
    // Desempate por id: createdAt igual (seed/import em lote) não pode tornar
    // a ordem do rodízio dependente do plano de consulta do banco.
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    // Nunca carregar passwordHash; apenas campos necessários ao seletor canônico.
    select: { id: true, createdAt: true },
    // Só o id: sem select, o Prisma traria a linha inteira do User
    // (incl. passwordHash) para a memória a cada atribuição.
    select: { id: true },
  });

  // Limpa artefatos de cópia nos ids/roles legados e deduplica antes do seletor.
  const seenCloserIds = new Set<string>();
  const candidates: Array<{
    id: string;
    name: string;
    active: boolean;
    onVacation: boolean;
    createdAt?: Date | string | null;
  }> = [];
  for (const user of users as Array<{
    id: string;
    name?: string | null;
    role?: string | null;
    createdAt?: Date | string | null;
  }>) {
    if (user.role != null && cleanCopyText(user.role).toUpperCase() !== 'CLOSER') continue;
    const id = cleanCopyText(user.id);
    if (!id || seenCloserIds.has(id)) continue;
    seenCloserIds.add(id);
    candidates.push({
      id,
      name: cleanCopyText(user.name),
      active: true,
      onVacation: false,
      createdAt: user.createdAt,
    });
  }

  if (candidates.length === 0) {
    logger.warn(
      { organizationId, leadId, reason: 'no_eligible_closer' },
      'Round-robin não atribuiu: nenhum CLOSER na organização',
    );
    return null;
  }

  let cursor: number;
  try {
    cursor = await nextCursorFromRedis(organizationId);
  let nextIndex: number;
    nextIndex = await nextIndexFromRedis(organizationId, users.length);
  } catch (err) {
    logger.warn(
      { err, organizationId },
      'Round-robin: Redis indisponível, usando fallback de contagem no Postgres',
    );
    cursor = await nextCursorFromDatabase(
      organizationId,
      candidates.map((c) => c.id),
    nextIndex = await nextIndexFromDatabase(
      users.map((user) => user.id),
    );
  }

  const decision = selectTenantRoundRobinDeterministic({
    tenantId: organizationId,
    candidates,
    cursor,
    canonicalOrder: 'createdAt-id',
  });
  const assignedUserId = decision.assignedRepId;

  // Escrita condicional sobre o valor EXATO observado (null, '' ou espaços/invisíveis):
  // só atribui se ninguém mexeu no dono desde a leitura.
  const claim = await prisma.lead.updateMany({
    where: { id: leadId, organizationId, owner: lead.owner, deletedAt: null },
    data: { owner: assignedUserId },
  });
  if (claim.count === 0) {
  // Escrita condicional sobre o valor EXATO observado (null, '' ou espaços):
  // só atribui se ninguém mexeu no dono desde a leitura. Se uma chamada
  // concorrente/retry já atribuiu, devolvemos o dono vigente sem
  // sobrescrever nem duplicar histórico.
  const updated = await prisma.lead.updateMany({

  if (updated.count === 0) {
    const current = await prisma.lead.findFirst({
      where: { id: leadId, organizationId, deletedAt: null },
      select: { owner: true },
    });
    const currentOwner = cleanCopyText(current?.owner);
    logger.warn(
      {
        organizationId,
        leadId,
        reason: currentOwner ? 'claim_lost_already_owned' : 'lead_not_found_in_org',
        assignedRepId: assignedUserId,
        cursor,
        strategy: decision.strategy,
      },
      'Round-robin não atribuiu: claim perdido, dono existente preservado',
    );
    return currentOwner.length > 0 ? currentOwner : null;
  }

  // A atribuição por round-robin só acontece em lead sem dono (null/vazio),
  // registrado como atribuição de origem 'round_robin' na Jornada (handoffs).
    // Dono vigente pode vir com espaços de borda (import concorrente):
    // devolver com trim, como nos demais caminhos — ' user-b ' não é o
    // user-b para posse/contagem/histórico.
    return current?.owner && cleanCopyId(current.owner).length > 0
      ? cleanCopyId(current.owner)
      : null;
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

  logger.info(
    {
      organizationId,
      leadId,
      assignedRepId: assignedUserId,
      cursor,
      tenantOffset: decision.tenantOffset,
      eligibleRepIds: decision.eligibleRepIds,
      strategy: decision.strategy,
    },
    'Lead atribuído via round-robin',
  const cleanOrganizationId = cleanCopyText(organizationId);
  const cleanLeadId = cleanCopyText(leadId);
  if (!cleanOrganizationId || !cleanLeadId) return null;
    where: { organizationId: cleanOrganizationId },
    orderBy: { createdAt: 'asc' },
  // Role legado em variante não casa o filtro exato do banco; o reconhecimento
  // é na leitura, sem renomear o registro. Mesmo closer nas duas grafias
  // entra uma vez só na rotação.
  const seen = new Set<string>();
  const closers: string[] = [];
  for (const user of users) {
    if (cleanCopyText(user.role).toUpperCase() !== 'CLOSER') continue;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    closers.push(id);
  if (closers.length === 0) return null;
  const key = `roundrobin:${cleanOrganizationId}:last_assigned_index`;
  // We use a simple INCR command. Since INCR creates the key starting at 1 if it doesn't exist,
  // we subtract 1 so that the first assignment uses index 0.
  // This avoids race conditions between concurrent requests.
  const counter = cleanCounter(await connection.incr(key));
  const nextIndex = Math.abs(counter - 1) % closers.length;
  const assignedUserId = closers[nextIndex];
  await prisma.lead.update({
    where: { id: cleanLeadId },
  // A atribuição por round-robin só acontece em lead recém-criado sem dono (ver
  // LeadUseCases.createLead), então o valor anterior é sempre vazio — registrado como atribuição
  // de origem 'round_robin' na Jornada (handoffs), distinguível de uma troca entre pessoas.
  await recordLeadFieldChanges(
    cleanOrganizationId,
    cleanLeadId,
    { owner: null },
    { owner: assignedUserId },
    { source: 'round_robin' },
  );

  return assignedUserId;
}
