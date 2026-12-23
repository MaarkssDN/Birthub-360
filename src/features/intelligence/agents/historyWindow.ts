/**
 * Janela deslizante compartilhada pelos grafos do enxame com checkpointer.
 *
 * O system prompt é sempre fresco por chamada e nunca faz parte do histórico
 * conversacional persistido. O corte também descarta resultados de tool que
 * ficariam órfãos no início da janela (sem a AIMessage que os solicitou).
 */
export const AGENT_HISTORY_WINDOW = 20;

function windowHistory<T>(messages: readonly T[], roleOf: (message: T) => string): T[] {
  const windowed = messages
    .filter((message) => roleOf(message) !== 'system')
    .slice(-AGENT_HISTORY_WINDOW);

  let firstKept = 0;
  while (firstKept < windowed.length && roleOf(windowed[firstKept]) === 'tool') {
    firstKept++;
  }
  return windowed.slice(firstKept);
}

export function windowAgentHistory<T extends { type: string }>(messages: readonly T[]): T[] {
  return windowHistory(messages, (message) => message.type);
}
