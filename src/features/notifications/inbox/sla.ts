/**
 * SLA de primeira resposta do Inbox Unificado.
 *
 * Não existia nenhuma noção de SLA no inbox: fila sem prazo significa
 * conversa antiga esperando atrás de conversa nova sem ninguém perceber o
 * estouro. Este módulo é puro/determinístico (relógio injetado) para a
 * ordenação da fila e o alerta de estouro serem testáveis sem timer real.
 */

export interface InboxConversationSla {
  conversationId: string;
  organizationId: string;
  /** Quando a conversa entrou na fila (primeira mensagem do cliente). */
  receivedAt: Date;
  /** Prazo de primeira resposta em minutos, definido pela política do tenant. */
  firstResponseSlaMinutes: number;
  /** Preenchido quando um atendente responde pela primeira vez. */
  firstRespondedAt?: Date | null;
  /**
   * Intervalos em que o relógio do SLA estava pausado (aguardando o cliente,
   * fora do horário de atendimento). Sem descontar a pausa, conversa que
   * esperou o cliente a noite inteira "estoura" sem ninguém ter falhado —
   * e o alerta perde credibilidade. `endedAt` ausente = pausa em curso.
   */
  pausedIntervals?: readonly { startedAt: Date; endedAt?: Date | null }[];
}

/** Total pausado até `until`, com intervalos sobrepostos mesclados. */
export function pausedDurationMs(conversation: InboxConversationSla, until: Date): number {
  const receivedMs = conversation.receivedAt.getTime();
  const untilMs = until.getTime();
  if ((conversation.pausedIntervals?.length ?? 0) > 1000) {
    throw new Error('SLA do Inbox exige no máximo 1000 intervalos de pausa.');
  }
  const spans = (conversation.pausedIntervals ?? [])
    .map((interval) => {
      const start = Math.max(interval.startedAt?.getTime() ?? Number.NaN, receivedMs);
      const end = Math.min(interval.endedAt?.getTime() ?? untilMs, untilMs);
      return { start, end };
    })
    .filter((span) => Number.isFinite(span.start) && Number.isFinite(span.end) && span.end > span.start)
    .sort((a, b) => a.start - b.start);

  let total = 0;
  let mergedEnd = Number.NEGATIVE_INFINITY;
  for (const span of spans) {
    const start = Math.max(span.start, mergedEnd);
    if (span.end > start) total += span.end - start;
    mergedEnd = Math.max(mergedEnd, span.end);
  }
  return total;
}

export type InboxSlaState = 'responded' | 'within' | 'at-risk' | 'breached';

export function firstResponseDeadline(conversation: InboxConversationSla): Date {
  const { receivedAt, firstResponseSlaMinutes } = conversation;
  if (!(receivedAt instanceof Date) || Number.isNaN(receivedAt.getTime())) {
    throw new Error('SLA do Inbox exige receivedAt válido.');
  }
  if (!Number.isInteger(firstResponseSlaMinutes) || firstResponseSlaMinutes <= 0 || firstResponseSlaMinutes > 525_600) {
    throw new Error('SLA do Inbox exige firstResponseSlaMinutes positivo.');
  }
  return new Date(receivedAt.getTime() + firstResponseSlaMinutes * 60_000);
}

/**
 * `at-risk` quando resta no máximo `atRiskFraction` (padrão 20%) do prazo —
 * janela para escalar antes do estouro, não depois.
 */
export function evaluateInboxSla(
  conversation: InboxConversationSla,
  now: Date,
  atRiskFraction = 0.2,
): InboxSlaState {
  // Fração fora de 0–1 distorce o estado: >1 marca at-risk desde o início,
  // negativa/NaN nunca marca. Contrato inválido falha, não vira estado.
  if (!Number.isFinite(atRiskFraction) || atRiskFraction < 0 || atRiskFraction > 1) {
    throw new Error('SLA do Inbox exige atRiskFraction entre 0 e 1.');
  }
  // now inválido faz toda comparação dar falso e declara 'within' para
  // conversa talvez estourada: relógio inválido falha, não vira estado.
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new Error('SLA do Inbox exige now válido.');
  }
  // Timestamp de resposta inválido/anterior à chegada não marca respondido:
  // dado corrompido não pode encerrar SLA de conversa ainda esperando.
  const respondedMs = conversation.firstRespondedAt?.getTime();
  if (
    respondedMs !== undefined &&
    Number.isFinite(respondedMs) &&
    respondedMs >= conversation.receivedAt.getTime()
  )
    return 'responded';
  const deadline = firstResponseDeadline(conversation).getTime() + pausedDurationMs(conversation, now);
  const nowMs = now.getTime();
  if (nowMs >= deadline) return 'breached';
  const totalMs = conversation.firstResponseSlaMinutes * 60_000;
  return deadline - nowMs <= totalMs * atRiskFraction ? 'at-risk' : 'within';
}

/**
 * Ordena a fila de um tenant por urgência de SLA: estouradas primeiro
 * (prazo mais antigo antes), depois menor prazo restante; desempate
 * determinístico por conversationId. Conversas de outro tenant e já
 * respondidas ficam fora — fila nunca mistura tenant nem reapresenta
 * conversa encerrada como pendente.
 */
export function orderInboxQueueBySla(
  organizationId: string,
  conversations: readonly InboxConversationSla[],
  now: Date,
): InboxConversationSla[] {
  if (conversations.length > 10_000) {
    throw new Error('Fila do Inbox Unificado exige no máximo 10000 conversas.');
  }
  if (!organizationId?.trim() || organizationId.length > 200) {
    throw new Error('Fila do Inbox Unificado exige organizationId (tenant).');
  }
  return conversations
    .filter((c) => c.organizationId === organizationId && evaluateInboxSla(c, now) !== 'responded')
    .map((c) => ({
      conversation: c,
      deadline: firstResponseDeadline(c).getTime() + pausedDurationMs(c, now),
    }))
    .sort(
      (a, b) =>
        a.deadline - b.deadline ||
        a.conversation.conversationId.localeCompare(b.conversation.conversationId),
    )
    .map(({ conversation }) => conversation);
}
