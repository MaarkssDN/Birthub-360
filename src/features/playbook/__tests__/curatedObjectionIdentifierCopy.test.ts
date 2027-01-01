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

describe('CuratedObjectionService — identificador/opcional cópia invisível (FIX-PLAYBOOKS-27)', () => {
  it('tenant/id/promotor fullwidth/invisível casam, só-invisível rejeita e opcional vira ausente', async () => {
    const created: Array<Record<string, unknown>> = [];
    const repo = {
      create: async (_tenant: string, data: Record<string, unknown>) => {
        created.push(data);
        return {};
      },
    } as never;
    const service = new CuratedObjectionService(repo);

    // Tenant/promotor/origem só-invisíveis são branco visual: rejeita.
    await expect(
      service.ingestDetectedObjection({ ...base, organizationId: '\u200B\uFEFF' }),
    ).rejects.toThrow('organizationId');

    const item = await service.ingestDetectedObjection({
      ...base,
      organizationId: 'ｏｒｇ\u200B-１',
      sourceInteractionId: 'ｉｎｔ-１',
      suggestedResponse: '\u200B\u00AD',
      reviewNotes: '\uFEFF',
    });
    expect(item.organizationId).toBe('org-1');
    expect(item.sourceInteractionId).toBe('int-1');
    expect(item.suggestedResponse).toBeUndefined();
    expect(item.reviewNotes).toBeUndefined();

    expect(service.getById('org\u200B-1', ` ${item.id} `)?.id).toBe(item.id);
    expect(await service.listEligibleForRoleplay('ｏｒｇ-１')).toHaveLength(1);
    await expect(service.promoteObjection('org-1', item.id, '\u200B')).rejects.toThrow('userId');

    const promoted = await service.promoteObjection('ｏｒｇ-１', ` ${item.id} `, 'ｕｓｅｒ-１');
    expect(promoted.promotedByUserId).toBe('user-1');
    // Sem suggestedResponse real, a Matriz recebe o fallback, não branco.
    expect(created[0]?.responseScript).toContain('Validar dor');
    // Promoção com id aparado não duplica a entrada na listagem.
    expect(await service.listEligibleForRoleplay('org-1')).toHaveLength(1);

    await expect(service.retractObjection('org-1', item.id, '\u200B\uFEFF')).rejects.toThrow(
      'reason',
    );
    const retracted = await service.retractObjection('org-1', item.id, ' LG\u200BPD ');
    expect(retracted.reviewNotes).toBe('Retratado: LGPD');
    expect(await service.listEligibleForRoleplay('org-1')).toHaveLength(0);
  });
});
