import { describe, expect, it } from 'vitest';
import { MemoryPipeline } from '../../../../src/lib/voice-runtime/MemoryPipeline.js';
import type { ConversationTurn } from '../../../../src/lib/voice-runtime/types.js';

function turn(i: number): ConversationTurn {
  return { id: `t${i}`, role: 'user', content: `msg ${i}`, timestamp: Date.now() };
}

// Ester 108 (reposição 13:32): 'session' crescia sem teto e o contexto do LLM idem.
describe('MemoryPipeline bounds', () => {
  it('caps session nodes keeping the most recent turns', () => {
    const pipeline = new MemoryPipeline({
      immediate: 20,
      session: 3,
      persistent: 50,
      historical: 50,
    });
    pipeline.initialize('s1');
    for (let i = 0; i < 6; i += 1) pipeline.addTurn('s1', turn(i));
    const context = pipeline.getContext('s1');
    expect(context?.session).toHaveLength(3);
    expect((context?.session as ConversationTurn[]).map((t) => t.id)).toEqual([
      't3',
      't4',
      't5',
    ]);
  });
});
