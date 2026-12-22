import { describe, expect, it } from 'vitest';
import {
  preloadRntrcTerritorialSnapshot,
  rntrcRiskByUf,
  rntrcTerritorialSnapshot,
} from '../../../src/shared/services/rntrcTerritorialRisk.service.js';

describe('preloadRntrcTerritorialSnapshot', () => {
  it('pré-carrega e o caminho síncrono reutiliza o mesmo cache', async () => {
    const [a, b] = await Promise.all([
      preloadRntrcTerritorialSnapshot(),
      preloadRntrcTerritorialSnapshot(),
    ]);
    expect(a).toBe(b);
    expect(a.rows.length).toBeGreaterThan(0);
    expect(rntrcTerritorialSnapshot()).toBe(a);
    expect(rntrcRiskByUf('SP').available).toBe(true);
  });
});
