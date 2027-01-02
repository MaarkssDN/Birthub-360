import { type StructuredToolInterface, tool } from '@langchain/core/tools';

/** Mesmo teto por tool do engine de runtime (MAX_RUNTIME_TOOL_TIMEOUT_MS). */
export const LANGCHAIN_TOOL_TIMEOUT_MS = 15_000;
/** Teto de passos do loop ReAct (mesmo valor já usado no supervisor). */
export const AGENT_RECURSION_LIMIT = 25;
/** Deadline global de uma execução com tools. */
export const AGENT_EXECUTION_DEADLINE_MS = 180_000;

export class LangChainToolTimeoutError extends Error {
  constructor(toolName: string, timeoutMs: number) {
    super(`Tool '${toolName}' execution timed out after ${timeoutMs}ms`);
    this.name = 'LangChainToolTimeoutError';
  }
}

/**
 * Envolve uma tool do catálogo LangChain com timeout rígido por invocação.
 * O signal de timeout é repassado à tool original (combinado com o signal do
 * chamador, se houver) para que trabalho cooperativo cancele de verdade; a
 * corrida com o timer garante o teto mesmo para tool que ignora o signal —
 * nesse caso o efeito subjacente pode concluir após o timeout, limitação
 * declarada igual à do engine de runtime antes do AbortSignal.
 */
export function wrapToolWithTimeout(
  original: StructuredToolInterface,
  timeoutMs: number = LANGCHAIN_TOOL_TIMEOUT_MS,
): StructuredToolInterface {
  const effectiveTimeoutMs = Math.min(
    Math.max(1, Number.isFinite(timeoutMs) ? timeoutMs : LANGCHAIN_TOOL_TIMEOUT_MS),
    LANGCHAIN_TOOL_TIMEOUT_MS,
  );
  return tool(
    async (input: unknown, config?: { signal?: AbortSignal }) => {
      const timeoutSignal = AbortSignal.timeout(effectiveTimeoutMs);
      const signal = config?.signal
        ? AbortSignal.any([config.signal, timeoutSignal])
        : timeoutSignal;
      let timer: NodeJS.Timeout | undefined;
      try {
        return await Promise.race([
          original.invoke(input as never, { ...config, signal } as never),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new LangChainToolTimeoutError(original.name, effectiveTimeoutMs)),
              effectiveTimeoutMs,
            );
          }),
        ]);
      } catch (error) {
        // O invoke do LangChain também respeita o signal e pode rejeitar com
        // TimeoutError genérico antes da corrida — normaliza para o erro da tool.
        if (
          timeoutSignal.aborted &&
          error instanceof Error &&
          (error.name === 'TimeoutError' || error.name === 'AbortError')
        ) {
          throw new LangChainToolTimeoutError(original.name, effectiveTimeoutMs);
        }
        throw error;
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    {
      name: original.name,
      description: original.description,
      schema: original.schema as never,
    },
  ) as unknown as StructuredToolInterface;
}

export function wrapToolsWithTimeout(
  tools: StructuredToolInterface[],
  timeoutMs: number = LANGCHAIN_TOOL_TIMEOUT_MS,
): StructuredToolInterface[] {
  return tools.map((t) => wrapToolWithTimeout(t, timeoutMs));
}
