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

describe('CuratedObjectionService — retenção vencida (FIX-PLAYBOOKS-24)', () => {
  it('retentionUntil vencido sai do roleplay e bloqueia promoção; futuro segue elegível', async () => {
    const repo = { create: async () => ({}) } as never;
    const service = new CuratedObjectionService(repo);
    const expired = await service.ingestDetectedObjection({
      ...base,
      retentionUntil: '2020-01-01T00:00:00.000Z',
    });
    const valid = await service.ingestDetectedObjection({
      ...base,
      category: 'Prazo',
      retentionUntil: '2999-01-01T00:00:00.000Z',
    });

    const eligible = await service.listEligibleForRoleplay('org-1');
    expect(eligible.map((o) => o.id)).toEqual([valid.id]);
    await expect(service.promoteObjection('org-1', expired.id, 'user-1')).rejects.toThrow(
      'retenção vencida',
    );
    const promoted = await service.promoteObjection('org-1', valid.id, 'user-1');
    expect(promoted.curationStatus).toBe('PROMOTED');
  });

  it('retentionUntil inválido é rejeitado na ingestão', async () => {
    const repo = { create: async () => ({}) } as never;
    const service = new CuratedObjectionService(repo);
    await expect(
      service.ingestDetectedObjection({ ...base, retentionUntil: 'lixo' }),
    ).rejects.toThrow('retentionUntil');
  });
});
