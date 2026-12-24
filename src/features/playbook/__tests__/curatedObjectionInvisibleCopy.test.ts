import { describe, expect, it } from 'vitest';
import { CuratedObjectionService } from '../services/curatedObjection.service.js';

const repo = { create: async () => ({}) } as never;

const base = {
  organizationId: 'org-1',
  sourceInteractionId: 'int-1',
  sourceType: 'VOICE_CALL' as const,
  category: 'Preço',
  commercialContext: 'Diretor Comercial',
  segment: 'Saúde Suplementar',
  detectedAt: '2026-12-18T00:00:00.000Z',
  confidenceScore: 0.95,
  anonymizedEvidence: 'evidência anonimizada',
};

describe('CuratedObjectionService — cópia invisível/fullwidth (FIX-PLAYBOOKS-26)', () => {
  it('segmento com zero-width/fullwidth casa no roleplay e invisível sozinho é rejeitado', async () => {
    const service = new CuratedObjectionService(repo);
    await service.ingestDetectedObjection(base);
    // Cópia de PDF/página: zero-width no meio e forma fullwidth sem ASCII.
    expect(await service.listEligibleForRoleplay('org-1', 'Sa\u200Búde Suplementar')).toHaveLength(
      1,
    );
    expect(
      await service.listEligibleForRoleplay('org-1', 'Ｓａｕｄｅ　Ｓｕｐｌｅｍｅｎｔａｒ'),
    ).toHaveLength(1);
    expect(await service.listEligibleForRoleplay('org-1', 'varejo')).toHaveLength(0);
    // Campo obrigatório só com caractere invisível é branco visual: rejeita.
    await expect(
      service.ingestDetectedObjection({ ...base, category: '\u200B\uFEFF' }),
    ).rejects.toThrow('category inválido');
    await expect(service.ingestDetectedObjection({ ...base, segment: '\u00AD' })).rejects.toThrow(
      'segment inválido',
    );
    // Invisível dentro de texto real é removido, não fragmenta o gravado.
    const item = await service.ingestDetectedObjection({
      ...base,
      sourceInteractionId: 'int-2',
      category: 'Pr\u200Beço',
    });
    expect(item.category).toBe('Preço');
  });
});
