import { describe, expect, it } from 'vitest';
import { CuratedObjectionService } from '../services/curatedObjection.service.js';

const base = {
  organizationId: ' org-1 ',
  sourceInteractionId: 'int-1',
  sourceType: 'VOICE_CALL' as const,
  category: 'Preço',
  commercialContext: 'Diretor Comercial',
  segment: 'Saúde',
  detectedAt: '2026-12-18T00:00:00.000Z',
  anonymizedEvidence: 'evidência anonimizada',
};

describe('CuratedObjectionService — ingestão válida (FIX-PLAYBOOKS-22)', () => {
  it('apara organizationId e rejeita confidenceScore fora de 0–1 sem gravar', async () => {
    const service = new CuratedObjectionService({ create: async () => ({}) } as never);

    const item = await service.ingestDetectedObjection({ ...base, confidenceScore: 0.95 });
    expect(item.organizationId).toBe('org-1');
    expect(item.curationStatus).toBe('VERIFIED');
    expect(service.getById('org-1', item.id)?.id).toBe(item.id);

    for (const confidenceScore of [1.5, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(service.ingestDetectedObjection({ ...base, confidenceScore })).rejects.toThrow(
        'confidenceScore inválido',
      );
    }
    expect(await service.listEligibleForRoleplay('org-1')).toHaveLength(1);
  });
});
