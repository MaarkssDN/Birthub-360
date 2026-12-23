export interface OmnichannelOperatorLoad {
  operatorId: string;
  /** Tenant (organização) do operador — roteamento nunca cruza tenant. */
  organizationId: string;
  online: boolean;
  /**
   * Último heartbeat de presença. `online: true` sem heartbeat recente é
   * snapshot velho (aba fechada, queda de rede): atribuir para esse operador
   * deixa a conversa sem dono na prática. Ausente = presença não rastreada
   * (comportamento legado, só o booleano conta).
   */
  lastSeenAt?: Date | null;
  /**
   * Última atribuição recebida. Desempate de justiça: entre operadores com a
   * mesma ocupação, quem está há mais tempo sem receber ganha — sem isto o
   * desempate alfabético entrega sempre ao mesmo operador quando o snapshot
   * de carga está velho (rajada de conversas).
   */
  lastAssignedAt?: Date | null;
  /** Canais que o operador atende (ex.: 'whatsapp', 'email', 'voz'). */
  channels?: readonly string[];
  /** Habilidades/idiomas do operador (ex.: 'suporte', 'vendas', 'en', 'es'). */
  skills?: readonly string[];
  activeChatsCount: number;
  maxConcurrentChats: number;
}

function hasValidLoad(op: OmnichannelOperatorLoad): boolean {
  // Carga inválida (negativa, fracionária, NaN/Infinity, capacidade <= 0) nunca
  // pode "vencer" o roteamento: um activeChatsCount negativo, por exemplo,
  // teria a menor razão de ocupação e atrairia conversas sem limite real.
  return (
    op.operatorId.trim().length > 0 &&
    Number.isInteger(op.activeChatsCount) &&
    op.activeChatsCount >= 0 &&
    Number.isInteger(op.maxConcurrentChats) &&
    op.maxConcurrentChats > 0
  );
}

/**
 * Escolhe o operador que recebe a próxima conversa do Inbox Unificado.
 *
 * Garantias:
 * - Tenant: só operadores da mesma `organizationId` da conversa são elegíveis,
 *   mesmo que o chamador passe uma lista misturada de organizações.
 * - Atribuição honesta: sem operador elegível lança erro — nunca retorna um
 *   operador offline, lotado, de outro tenant ou com carga inválida (falso
 *   sucesso de atribuição).
 * - Idempotência da decisão: desempate final determinístico por `operatorId`,
 *   então o mesmo conjunto de operadores, em qualquer ordem de entrada,
 *   produz sempre o mesmo vencedor para a mesma conversa reprocessada.
 *
 * Limite conhecido: esta função é pura e não reserva capacidade. Quem chama
 * precisa persistir a atribuição de forma atômica (claim condicional/lock)
 * para duas conversas simultâneas não excederem `maxConcurrentChats`.
 */
export interface RouteConversationOptions {
  /** Relógio injetável para presença determinística em teste. */
  now?: Date;
  /** Idade máxima do heartbeat para `online` ser confiável (padrão 90s). */
  maxPresenceAgeMs?: number;
  /** Canal da conversa: só operador que atende o canal é elegível. */
  channel?: string;
  /**
   * Habilidades/idiomas exigidos pela conversa: operador precisa ter TODAS.
   * Sem isto, conversa em inglês/suporte técnico cai em quem não atende —
   * atribuição "com sucesso" que na prática volta para a fila.
   */
  requiredSkills?: readonly string[];
}

export const DEFAULT_MAX_PRESENCE_AGE_MS = 90_000;

export function hasFreshPresence(op: OmnichannelOperatorLoad, now: Date, maxAgeMs: number): boolean {
  if (op.lastSeenAt == null) return true;
  const seenMs = op.lastSeenAt instanceof Date ? op.lastSeenAt.getTime() : Number.NaN;
  if (Number.isNaN(seenMs)) return false;
  // Heartbeat no futuro é skew de relógio entre réplicas, não ausência.
  return now.getTime() - seenMs <= maxAgeMs;
}

export function routeConversationByActiveCapacity(
  organizationId: string,
  operators: readonly OmnichannelOperatorLoad[],
  options: RouteConversationOptions = {},
): OmnichannelOperatorLoad {
  const now = options.now ?? new Date();
  const maxPresenceAgeMs = options.maxPresenceAgeMs ?? DEFAULT_MAX_PRESENCE_AGE_MS;
  if (!organizationId || organizationId.trim().length === 0) {
    throw new Error('Roteamento do Inbox Unificado exige organizationId (tenant) da conversa.');
  }

  const seen = new Set<string>();
  const eligible = operators.filter((op) => {
    if (op.organizationId !== organizationId) return false;
    if (!op.online || !hasValidLoad(op)) return false;
    if (!hasFreshPresence(op, now, maxPresenceAgeMs)) return false;
    if (options.channel && !(op.channels ?? []).includes(options.channel)) return false;
    if (
      options.requiredSkills?.length &&
      !options.requiredSkills.every((skill) => (op.skills ?? []).includes(skill))
    )
      return false;
    if (op.activeChatsCount >= op.maxConcurrentChats) return false;
    // Mesmo operador duplicado na lista (ex.: merge de canais) conta uma vez,
    // pela primeira ocorrência — duplicata não pode distorcer a escolha.
    if (seen.has(op.operatorId)) return false;
    seen.add(op.operatorId);
    return true;
  });
  if (eligible.length === 0) {
    throw new Error('Nenhum operador online com capacidade disponível na fila do Inbox Unificado.');
  }

  // Ordena pelo menor índice de ocupação relativa (activeChatsCount / maxConcurrentChats)
  const sorted = [...eligible].sort((a, b) => {
    const ratioA = a.activeChatsCount / a.maxConcurrentChats;
    const ratioB = b.activeChatsCount / b.maxConcurrentChats;
    const lastA = a.lastAssignedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    const lastB = b.lastAssignedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
    return (
      ratioA - ratioB ||
      a.activeChatsCount - b.activeChatsCount ||
      (lastA === lastB ? 0 : lastA - lastB) ||
      a.operatorId.localeCompare(b.operatorId)
    );
  });

  return sorted[0];
}
