/**
 * Chave interna de checkpoint/memória: tenant + usuário autenticado + sessionId do cliente.
 *
 * O sessionId cru nunca é chave: outro usuário (ou tenant) que reutilize/adivinhe o mesmo
 * valor não herda histórico nem sobrescreve a memória alheia. Sem tenant falha fechado;
 * sem usuário (job interno/scheduler) cai no namespace `system`, inalcançável via HTTP
 * porque o userId vem sempre da sessão autenticada (AsyncLocalStorage), nunca do corpo.
 */
export function buildAgentSessionKey(
  organizationId: string | null | undefined,
  userId: string | null | undefined,
  sessionId: string,
): string {
  const tenant = organizationId?.trim();
  if (!tenant) throw new Error('Tenant obrigatório para executar agente.');
  const user = userId?.trim() || 'system';
  const session = sessionId?.trim();
  if (!session) throw new Error('sessionId obrigatório para executar agente.');
  return `${tenant}:${user}:${session}`;
}

/**
 * Tenant autenticado (contexto) vence qualquer organizationId explícito do chamador:
 * divergência é rejeitada e o explícito só vale fora de requisição (worker/job que sabe
 * o tenant na criação). Retorna undefined quando nenhum dos dois existe.
 */
export function resolveAgentOrganizationId(
  explicitOrganizationId: string | null | undefined,
  contextOrganizationId: string | null | undefined,
): string | undefined {
  const explicit = explicitOrganizationId?.trim() || undefined;
  const context = contextOrganizationId?.trim() || undefined;
  if (context && explicit && explicit !== context) {
    throw new Error('organizationId divergente do tenant autenticado');
  }
  return context ?? explicit;
}

/**
 * Variante para registro de falha ANTES do gate de consentimento bloquear a execução:
 * sem tenant, a chave cai em `system:usuário:session` para não colidir no bucket sem
 * tenant de outro chamador. Nunca autoriza executar grafo/modelo sem tenant — quem
 * chama mantém o gate fail-closed logo em seguida (Ops/SDR/AgentExecutor). Com tenant,
 * é exatamente `buildAgentSessionKey` (fonte única da chave tenant:user:session).
 */
export function buildScopedAgentSessionKey(
  organizationId: string | null | undefined,
  userId: string | null | undefined,
  sessionId: string,
): string {
  if (organizationId?.trim()) return buildAgentSessionKey(organizationId, userId, sessionId);
  const session = sessionId?.trim();
  if (!session) throw new Error('sessionId obrigatório para executar agente.');
  return `system:${userId?.trim() || 'system'}:${session}`;
}
