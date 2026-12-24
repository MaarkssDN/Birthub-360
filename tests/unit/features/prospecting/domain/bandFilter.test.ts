import { describe, expect, it } from 'vitest';
import { filterByBand } from '@/features/prospecting/domain/bandFilter.js';

describe('filterByBand', () => {
  it('filtra faixas, sem score só se pedido', () => {
    const list = [
      { name: 'A', fitScoreEstimate: 90 },
      { name: 'B', fitScoreEstimate: 50 },
      { name: 'C' },
    ];
    expect(filterByBand(list, ['quente']).map((c) => c.name)).toEqual(['A']);
    expect(filterByBand(list, ['quente', 'sem_score']).map((c) => c.name)).toEqual(['A', 'C']);
  });

  it('sem faixa válida = intacta', () => {
    const list = [{ fitScoreEstimate: 90 }, {}];
    expect(filterByBand(list, [])).toEqual(list);
    expect(filterByBand(list, ['inexistente'])).toEqual(list);
  });
});
