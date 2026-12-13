import { describe, expect, it } from 'vitest';
import {
  acquireMissionSlot,
  getSwarmConcurrencyState,
  releaseMissionSlot,
} from '../swarmConcurrency.service.js';

/**
 * Prova de isolamento entre tenants (71 Clara, desenho runtime-enxame Lote 5):
 * o mesmo sessionId em organizações diferentes não colide — cada org tem seu
 * gate e seu thread_id prefixado (`${tenantId}:${sid}` no supervisor). Na
 * mesma organização, o mesmo sessionId em voo é duplicado (409 na rota).
 */
describe('swarmConcurrency — isolamento entre organizações', () => {
  it('mesmo sessionId em duas orgs: ambas adquirem; duplicado na mesma org é recusado', async () => {
    await expect(acquireMissionSlot('org-a', 'sess-compartilhada')).resolves.toBe('acquired');
    await expect(acquireMissionSlot('org-b', 'sess-compartilhada')).resolves.toBe('acquired');
    await expect(acquireMissionSlot('org-a', 'sess-compartilhada')).resolves.toBe('duplicate');

    expect(getSwarmConcurrencyState('org-a').active).toBe(1);
    expect(getSwarmConcurrencyState('org-b').active).toBe(1);

    // Liberar uma org não libera a outra.
    releaseMissionSlot('org-a', 'sess-compartilhada');
    expect(getSwarmConcurrencyState('org-a').active).toBe(0);
    expect(getSwarmConcurrencyState('org-b').active).toBe(1);
    await expect(acquireMissionSlot('org-b', 'sess-compartilhada')).resolves.toBe('duplicate');

    releaseMissionSlot('org-b', 'sess-compartilhada');
    expect(getSwarmConcurrencyState().active).toBe(0);
  });
});
