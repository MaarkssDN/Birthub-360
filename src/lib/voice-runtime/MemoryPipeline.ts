import type { ConversationTurn, MemoryNode, MemoryLevel } from './types.js';
import { observability } from './Observability.js';

// Per-level caps (Ester 108, reposição 13:32): 'session' received a copy of every turn
// with no trim, so getContext() handed the LLM an ever-growing context (cost/latency)
// and the store grew for the whole call. Keep the most recent nodes per level.
export const MAX_MEMORY_NODES_PER_LEVEL: Record<MemoryLevel, number> = {
  immediate: 20,
  session: 200,
  persistent: 50,
  historical: 50,
};

export class MemoryPipeline {
  constructor(
    private readonly maxNodesPerLevel: Record<MemoryLevel, number> = MAX_MEMORY_NODES_PER_LEVEL,
  ) {}
  private memoryStore: Map<
    string,
    {
      immediate: MemoryNode[];
      session: MemoryNode[];
      persistent: MemoryNode[];
      historical: MemoryNode[];
    }
  > = new Map();

  public initialize(sessionId: string, initialContext: Record<string, unknown> = {}) {
    this.memoryStore.set(sessionId, {
      immediate: [],
      session: [],
      persistent: [],
      historical: [],
    });

    // Add initial context to persistent memory
    if (Object.keys(initialContext).length > 0) {
      this.addMemoryNode(sessionId, 'persistent', initialContext, null, 100);
    }
  }

  private addMemoryNode(
    sessionId: string,
    level: MemoryLevel,
    content: unknown,
    ttl: number | null = null,
    priority: number = 50,
    relationships: string[] = [],
  ): MemoryNode {
    const memory = this.memoryStore.get(sessionId);
    if (!memory) throw new Error('Session memory not initialized');

    const node: MemoryNode = {
      id: `mem_${crypto.randomUUID()}`,
      level,
      content,
      ttl,
      priority,
      compressed: false,
      version: 1,
      relationships,
      timestamp: Date.now(),
    };

    memory[level].push(node);
    const cap = this.maxNodesPerLevel[level];
    if (memory[level].length > cap) {
      memory[level].splice(0, memory[level].length - cap);
    }
    return node;
  }

  public addTurn(sessionId: string, rawTurn: ConversationTurn) {
    const memory = this.memoryStore.get(sessionId);
    if (!memory) return;

    // 1. Immediate Memory (TTL: very short, highly contextual)
    const turnNode = this.addMemoryNode(sessionId, 'immediate', rawTurn, 60000, 90);

    observability.logEvent(sessionId, 'MEMORY_IMMEDIATE_UPDATED', {
      role: rawTurn.role,
      nodeId: turnNode.id,
    });

    // 2. Session Memory (TTL: session duration)
    // We clone it to session memory as well
    this.addMemoryNode(sessionId, 'session', rawTurn, null, 70, [turnNode.id]);

    // Cleanup immediate memory based on length (simulate TTL for immediate)
    if (memory.immediate.length > 5) {
      this.compressAndShiftImmediate(sessionId);
    }
  }

  private compressAndShiftImmediate(sessionId: string) {
    const memory = this.memoryStore.get(sessionId);
    if (!memory) return;

    const spanId = `memory-compression-${sessionId}-${crypto.randomUUID()}`;
    observability.startSpan(spanId);

    // Move older immediate memories to compressed session summaries if needed
    const oldImmediate = memory.immediate.shift();
    if (oldImmediate) {
      oldImmediate.compressed = true;
      oldImmediate.version += 1;
      // In a real scenario, this would trigger an LLM compression task
    }

    observability.endSpan(
      spanId,
      sessionId,
      'MEMORY_COMPRESSION_COMPLETED',
    );
  }

  public updatePersistentSummary(sessionId: string, summary: string) {
    // 3. Persistent Summary
    this.addMemoryNode(sessionId, 'persistent', { summary }, null, 100);
    observability.logEvent(sessionId, 'MEMORY_PERSISTENT_UPDATED', {
      summaryLength: summary.length,
    });
  }

  public getContext(sessionId: string) {
    const memory = this.memoryStore.get(sessionId);
    if (!memory) return null;

    // Filter out expired TTLs (Mocking TTL check)
    const now = Date.now();
    const activeImmediate = memory.immediate.filter(
      (m) => m.ttl === null || now - m.timestamp < m.ttl,
    );

    return {
      immediate: activeImmediate.map((m) => m.content),
      session: memory.session.map((m) => m.content),
      persistent: memory.persistent.map((m) => m.content),
      historical: memory.historical.map((m) => m.content),
    };
  }

  public clear(sessionId: string) {
    this.memoryStore.delete(sessionId);
  }
}

export const memoryPipeline = new MemoryPipeline();
