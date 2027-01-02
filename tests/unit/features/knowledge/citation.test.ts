import { describe, expect, it } from 'vitest';
import { citationStatus, parseCitationId } from '../../../../src/features/knowledge/citation.js';

describe('citationId', () => {
  it('parseia formato emitido pela busca', () => {
    expect(parseCitationId(`doc-1:v3:2:${'a'.repeat(64)}`)).toEqual({
      documentId: 'doc-1',
      documentVersion: 3,
      chunkIndex: 2,
      contentHash: 'a'.repeat(64),
    });
  });
  it('rejeita formato inválido e classifica superseded', () => {
    expect(parseCitationId('doc-1:v3:2:xyz')).toBeNull();
    const parsed = parseCitationId(`doc-1:v3:2:${'a'.repeat(64)}`)!;
    expect(citationStatus(parsed, { documentVersion: 4, contentHash: 'a'.repeat(64) })).toBe('superseded');
    expect(citationStatus(parsed, null)).toBe('not_found');
  });
});
