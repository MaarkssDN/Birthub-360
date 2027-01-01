import { describe, expect, it } from 'vitest';
import { CuratedObjectionService } from '../services/curatedObjection.service.js';

const base = {
  organizationId: 'org-1',
  sourceInteractionId: 'int-1',
  sourceType: 'VOICE_CALL' as const,
  category: 'Preço',
  commercialContext: 'Diretor Comercial',
  segment: 'Saúde',
  detectedAt: '2026-12-18T00:00:00.000Z',
  confidenceScore: 0.95,
  anonymizedEvidence: 'evidência anonimizada',
};

describe('CuratedObjectionService — campos obrigatórios (FIX-PLAYBOOKS-25)', () => {
  it('apara campos e rejeita obrigatórios em branco sem gravar', async () => {
    const service = new CuratedObjectionService({ create: async () => ({}) } as never);
    const item = await service.ingestDetectedObjection({
      ...base,
      sourceInteractionId: ' int-1 ',
      category: ' Preço ',
      commercialContext: ' Diretor Comercial ',
      segment: ' Saúde ',
      anonymizedEvidence: ' evidência anonimizada ',
      suggestedResponse: '   ',
    });
    expect(item).toMatchObject({
      sourceInteractionId: 'int-1',
      category: 'Preço',
      commercialContext: 'Diretor Comercial',
      segment: 'Saúde',
      anonymizedEvidence: 'evidência anonimizada',
      suggestedResponse: undefined,
    });

    for (const field of [
      'sourceInteractionId',
      'category',
      'commercialContext',
      'segment',
      'anonymizedEvidence',
    ] as const) {
      await expect(service.ingestDetectedObjection({ ...base, [field]: '   ' })).rejects.toThrow(
        field,
      );
    }
    await expect(service.ingestDetectedObjection({ ...base, detectedAt: 'lixo' })).rejects.toThrow(
      'detectedAt',
    );
    await expect(
      service.ingestDetectedObjection({ ...base, sourceType: 'EMAIL' as never }),
    ).rejects.toThrow('sourceType');
    expect(await service.listEligibleForRoleplay('org-1')).toHaveLength(1);
  });
});
