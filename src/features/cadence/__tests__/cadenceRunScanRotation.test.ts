import { describe, expect, it } from 'vitest';
import { nextScanOffset } from '../jobs/cadenceRun.worker.js';

describe('nextScanOffset — rotação justa do scan de runs ativos', () => {
  it('sem rotação quando tudo cabe num tick', () => {
    expect(nextScanOffset(500, 0, 500)).toBe(0);
    expect(nextScanOffset(120, 0, 500)).toBe(0);
  });

  it('avança página a página e dá a volta, visitando todos os runs', () => {
    const seen: number[] = [];
    let offset = 0;
    for (let tick = 0; tick < 4; tick++) {
      seen.push(offset);
      offset = nextScanOffset(1300, offset, 500);
    }
    expect(seen).toEqual([0, 500, 1000, 0]);
  });
});
