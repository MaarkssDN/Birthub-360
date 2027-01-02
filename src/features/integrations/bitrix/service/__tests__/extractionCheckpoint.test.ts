import { describe, expect, it } from 'vitest';
import { validateExtractionFilters } from '../extractionCheckpoint.js';

describe('validateExtractionFilters — FIX-BATCH-10', () => {
  it('aceita filtros válidos e ausência de filtros', () => {
    expect(() => validateExtractionFilters(undefined)).not.toThrow();
    expect(() =>
      validateExtractionFilters({ categoryId: '12', assignedById: '7', stageId: 'C1:NEW', search: 'ana' }),
    ).not.toThrow();
  });

  it('rejeita id não numérico, stage malformado e busca gigante', () => {
    expect(() => validateExtractionFilters({ categoryId: 'abc' })).toThrow(/categoryId/);
    expect(() => validateExtractionFilters({ assignedById: '1;drop' })).toThrow(/assignedById/);
    expect(() => validateExtractionFilters({ stageId: 'a b!' })).toThrow(/stageId/);
    expect(() => validateExtractionFilters({ search: 'x'.repeat(201) })).toThrow(/search/);
  });
});
