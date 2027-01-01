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

describe('CuratedObjectionService — campo máquina cópia invisível/fullwidth (FIX-PLAYBOOKS-28)', () => {
  it('sourceType/detectedAt/retentionUntil de cópia normalizam e só-invisível é ausente', async () => {
    const service = new CuratedObjectionService({ create: async () => ({}) } as never);

    // Cópia de PDF/planilha/página: enum e datas em largura total ou com
    // zero-width eram rejeitados como inválidos, embora sejam o valor real.
    const item = await service.ingestDetectedObjection({
      ...base,
      sourceType: 'ＶＯＩＣＥ＿ＣＡＬＬ' as never,
      detectedAt: '２０２６-１２-１８Ｔ００:００:００.０００Ｚ',
      retentionUntil: '2999-01-01T00:00:00.000Z\u200B',
    });
    expect(item.sourceType).toBe('VOICE_CALL');
    expect(item.detectedAt).toBe('2026-12-18T00:00:00.000Z');
    expect(item.retentionUntil).toBe('2999-01-01T00:00:00.000Z');
    expect(await service.listEligibleForRoleplay('org-1')).toHaveLength(1);

    // Retenção só-invisível é ausente, não data inválida nem retenção fantasma.
    const semRetencao = await service.ingestDetectedObjection({
      ...base,
      sourceInteractionId: 'int-2',
      retentionUntil: '\u200B\uFEFF',
    });
    expect(semRetencao.retentionUntil).toBeUndefined();

    // Valor realmente inválido segue rejeitado após a limpeza.
    await expect(
      service.ingestDetectedObjection({ ...base, sourceType: 'TELEGRAM' as never }),
    ).rejects.toThrow('sourceType');
    await expect(
      service.ingestDetectedObjection({ ...base, detectedAt: 'ontem\u200B' }),
    ).rejects.toThrow('detectedAt');
    await expect(
      service.ingestDetectedObjection({ ...base, retentionUntil: 'nunca' }),
    ).rejects.toThrow('retentionUntil');
  });
});
