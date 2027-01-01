import { describe, expect, it } from 'vitest';
import { CuratedObjectionService } from '../services/curatedObjection.service.js';

describe('CuratedObjectionService — tenant/id com bordas (FIX-PLAYBOOKS-23)', () => {
  it('promoção/listagem/getById casam tenant aparado e promotor em branco é rejeitado', async () => {
    const repo = { create: async () => ({}) } as never;
    const service = new CuratedObjectionService(repo);
    const item = await service.ingestDetectedObjection({
      organizationId: ' org-1 ',
      sourceInteractionId: 'int-1',
      sourceType: 'VOICE_CALL',
      category: 'Preço',
      commercialContext: 'Diretor Comercial',
      segment: 'Saúde',
      detectedAt: '2026-12-18T00:00:00.000Z',
      confidenceScore: 0.95,
      anonymizedEvidence: 'evidência anonimizada',
    });

    expect(service.getById(' org-1 ', ` ${item.id} `)?.id).toBe(item.id);
    expect(await service.listEligibleForRoleplay(' org-1 ')).toHaveLength(1);
    await expect(service.promoteObjection('org-1', item.id, '   ')).rejects.toThrow('userId');
    const promoted = await service.promoteObjection(' org-1 ', ` ${item.id} `, ' user-1 ');
    expect(promoted.curationStatus).toBe('PROMOTED');
    expect(promoted.promotedByUserId).toBe('user-1');
    // Outro tenant segue sem enxergar, mesmo com bordas.
    expect(service.getById(' org-2 ', item.id)).toBeNull();
    await expect(service.retractObjection(' org-1 ', item.id, '   ')).rejects.toThrow('reason');
    const retracted = await service.retractObjection(' org-1 ', item.id, ' LGPD ');
    expect(retracted.reviewNotes).toBe('Retratado: LGPD');
  });
});
