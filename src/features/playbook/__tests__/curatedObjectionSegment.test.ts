import { describe, expect, it } from 'vitest';
import { CuratedObjectionService } from '../services/curatedObjection.service.js';

const repo = { create: async () => ({}) } as never;

async function seed() {
  const service = new CuratedObjectionService(repo);
  await service.ingestDetectedObjection({
    organizationId: 'org-1',
    sourceInteractionId: 'int-1',
    sourceType: 'VOICE_CALL',
    category: 'Preço',
    commercialContext: 'Diretor Comercial',
    segment: 'Saúde  Suplementar',
    detectedAt: '2026-12-18T00:00:00.000Z',
    confidenceScore: 0.95,
    anonymizedEvidence: 'evidência anonimizada',
  });
  return service;
}

describe('CuratedObjectionService — segmento sem caixa/acento/espaçamento (FIX-PLAYBOOKS-19)', () => {
  it('filtro de roleplay casa grafia divergente e segmento só-espaços é ausente', async () => {
    const service = await seed();
    expect(await service.listEligibleForRoleplay('org-1', ' saude suplementar ')).toHaveLength(1);
    expect(await service.listEligibleForRoleplay('org-1', '   ')).toHaveLength(1);
    expect(await service.listEligibleForRoleplay('org-1', 'varejo')).toHaveLength(0);
    expect(await service.listEligibleForRoleplay('org-2', 'saude suplementar')).toHaveLength(0);
  });
});
