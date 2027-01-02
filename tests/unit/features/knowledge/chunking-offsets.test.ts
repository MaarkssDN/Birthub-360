import { describe, expect, it } from 'vitest';
import { chunkTextWithOffsets, normalizeText } from '../../../../src/features/knowledge/chunking.js';

describe('chunkTextWithOffsets', () => {
  it('offsets resolvem para o conteúdo no texto normalizado', () => {
    const raw = `${'Primeiro parágrafo com conteúdo relevante. '.repeat(20)}\n\n${'Segundo parágrafo também relevante. '.repeat(20)}`;
    const normalized = normalizeText(raw);
    const chunks = chunkTextWithOffsets(raw);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(normalized.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.content);
    }
  });
});
