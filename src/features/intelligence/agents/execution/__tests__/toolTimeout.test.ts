import { tool } from '@langchain/core/tools';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  AGENT_RECURSION_LIMIT,
  LANGCHAIN_TOOL_TIMEOUT_MS,
  LangChainToolTimeoutError,
  wrapToolWithTimeout,
} from '../toolTimeout.js';

describe('wrapToolWithTimeout (bound do caminho LangChain)', () => {
  it('preserva nome/descrição/schema e devolve o resultado dentro do prazo', async () => {
    const original = tool(async ({ leadId }: { leadId: string }) => `score:${leadId}`, {
      name: 'lookup_score',
      description: 'Consulta score',
      schema: z.object({ leadId: z.string() }),
    });
    const wrapped = wrapToolWithTimeout(original as never, 1000);
    expect(wrapped.name).toBe('lookup_score');
    expect(wrapped.description).toBe('Consulta score');
    await expect(wrapped.invoke({ leadId: 'l1' } as never)).resolves.toBe('score:l1');
  });

  it('aborta tool travada com LangChainToolTimeoutError no teto', async () => {
    const original = tool(() => new Promise<string>(() => undefined), {
      name: 'stalled_tool',
      description: 'Trava para sempre',
      schema: z.object({}),
    });
    const wrapped = wrapToolWithTimeout(original as never, 50);
    await expect(wrapped.invoke({} as never)).rejects.toThrow(LangChainToolTimeoutError);
  });

  it('repassa signal que aborta no timeout para a tool original', async () => {
    let seenSignal: AbortSignal | undefined;
    const original = tool(
      async (_input: Record<string, never>, config?: { signal?: AbortSignal }) => {
        seenSignal = config?.signal;
        return await new Promise<string>((_resolve, reject) => {
          config?.signal?.addEventListener('abort', () => reject(new Error('aborted-by-signal')));
        });
      },
      { name: 'cooperative_tool', description: 'Respeita signal', schema: z.object({}) },
    );
    const wrapped = wrapToolWithTimeout(original as never, 50);
    await expect(wrapped.invoke({} as never)).rejects.toThrow();
    expect(seenSignal).toBeInstanceOf(AbortSignal);
    expect(seenSignal?.aborted).toBe(true);
  });

  it('expõe tetos sãos e limitados', () => {
    expect(LANGCHAIN_TOOL_TIMEOUT_MS).toBe(15_000);
    expect(AGENT_RECURSION_LIMIT).toBe(25);
    const spy = vi.fn(async () => 'ok');
    const original = tool(spy, {
      name: 'clamp_tool',
      description: 'd',
      schema: z.object({}),
    });
    // timeout absurdo é limitado ao teto, sem quebrar a invocação normal
    const wrapped = wrapToolWithTimeout(original as never, 10 * 60 * 1000);
    return expect(wrapped.invoke({} as never)).resolves.toBe('ok');
  });
});
