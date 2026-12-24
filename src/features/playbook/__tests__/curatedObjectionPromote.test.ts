import { describe, expect, it } from 'vitest';
import { CuratedObjectionService } from '../services/curatedObjection.service.js';

describe('CuratedObjectionService — promoção idempotente (FIX-PLAYBOOKS-21)', () => {
  it('promover de novo não duplica item na matriz nem infla a versão', async () => {
    let creates = 0;
    const repo = {
      create: async () => {
        creates += 1;
        return {};
      },
    } as never;
    const service = new CuratedObjectionService(repo);
    const item = await service.ingestDetectedObjection({
      organizationId: 'org-1',
      sourceInteractionId: 'int-1',
      sourceType: 'VOICE_CALL',
      category: 'Preço',
      commercialContext: 'Diretor Comercial',
      segment: 'Saúde',
      detectedAt: '2026-12-18T00:00:00.000Z',
      confidenceScore: 0.95,
      anonymizedEvidence: 'evidência anonimizada',
    });

    const first = await service.promoteObjection('org-1', item.id, 'user-1');
    const second = await service.promoteObjection('org-1', item.id, 'user-2');

    expect(first.curationStatus).toBe('PROMOTED');
    expect(second.curationStatus).toBe('PROMOTED');
    expect(second.version).toBe(first.version);
    expect(second.promotedByUserId).toBe('user-1');
    expect(creates).toBe(1);
    // Outro tenant segue sem enxergar o item.
    await expect(service.promoteObjection('org-2', item.id, 'user-1')).rejects.toThrow(
      'não encontrada',
    );
  });
});
