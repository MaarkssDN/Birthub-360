import { describe, expect, it } from 'vitest';
import { isEnrichmentProcessing } from '../../../src/lib/enrichmentResponse.js';

describe('isEnrichmentProcessing', () => {
  it('reconhece o corpo do 202 desembrulhado pelo apiFetch', () => {
    expect(isEnrichmentProcessing({ status: 'processing' })).toBe(true);
  });

  it('não confunde entidade enriquecida com processamento em andamento', () => {
    expect(isEnrichmentProcessing({ id: 'c1', status: 'processing' })).toBe(false);
    expect(isEnrichmentProcessing({ id: 'c1', status: 'Ativo' })).toBe(false);
    expect(isEnrichmentProcessing({ contact: { id: 'x' }, fit: 80 })).toBe(false);
    expect(isEnrichmentProcessing(undefined)).toBe(false);
    expect(isEnrichmentProcessing(null)).toBe(false);
    expect(isEnrichmentProcessing('processing')).toBe(false);
  });
});
