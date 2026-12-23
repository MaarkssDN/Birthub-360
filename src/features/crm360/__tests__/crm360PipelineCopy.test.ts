import { describe, expect, it } from 'vitest';
import { crmPipelineSchema, moveCrmRecordSchema } from '../crm360.schema.js';

/**
 * FIX-PIPELINES-59: pipeline/etapa/mover colados de planilha/IA em variante de
 * cópia (fullwidth/zero-width) reprovavam na rota ou gravavam id/status
 * incasáveis; só-invisível passava como etapa/status fantasma.
 */
describe('crm360 pipeline/mover — variante de cópia', () => {
  it('pipeline completo em variante casa a forma limpa', () => {
    const parsed = crmPipelineSchema.parse({
      name: 'Funil\u200b Vendas',
      entity: 'Ｌｅａｄ',
      currency: 'ｂｒｌ',
      stages: [
        {
          name: 'Ｎｏｖｏ',
          code: 'ｎｏｖｏ＿ｌｅａｄ',
          color: '＃６４７４８ｂ',
          leadStatus: 'ｎｅｗ',
          tunnelTargetStageId: 'ｅｔａｐａ－２',
        },
      ],
    });
    expect(parsed.name).toBe('Funil Vendas');
    expect(parsed.entity).toBe('Lead');
    expect(parsed.currency).toBe('brl');
    expect(parsed.stages[0]).toMatchObject({
      name: 'Novo',
      code: 'novo_lead',
      color: '#64748b',
      leadStatus: 'new',
      tunnelTargetStageId: 'etapa-2',
    });
  });

  it('obrigatório só-invisível rejeita; opcional só-invisível vale ausente/default', () => {
    const base = { entity: 'Lead', stages: [{ name: 'Novo', code: 'novo' }] };
    expect(crmPipelineSchema.safeParse({ ...base, name: '\u200b\ufeff' }).success).toBe(false);
    expect(
      crmPipelineSchema.safeParse({
        entity: 'Lead',
        name: 'Funil',
        stages: [{ name: '\u200b', code: 'novo' }],
      }).success,
    ).toBe(false);
    expect(
      crmPipelineSchema.safeParse({
        entity: 'Lead',
        name: 'Funil',
        stages: [{ name: 'Novo', code: '\u200d' }],
      }).success,
    ).toBe(false);

    const parsed = crmPipelineSchema.parse({
      entity: 'Lead',
      name: 'Funil',
      currency: '\u200b',
      stages: [
        {
          name: 'Novo',
          code: 'novo',
          color: '\u200b',
          leadStatus: '\u200b',
          tunnelTargetStageId: '\ufeff',
        },
      ],
    });
    expect(parsed.currency).toBe('BRL');
    expect(parsed.stages[0].color).toBe('#64748b');
    expect(parsed.stages[0].leadStatus).toBeNull();
    expect(parsed.stages[0].tunnelTargetStageId).toBeNull();
  });

  it('mover casa stageId/data em variante e rejeita stageId só-invisível', () => {
    expect(
      moveCrmRecordSchema.parse({
        stageId: 'ｅｔａｐａ－１\u200b',
        expectedCloseDate: '２０２７-０１-０４',
      }),
    ).toEqual({ stageId: 'etapa-1', expectedCloseDate: '2027-01-04' });
    expect(moveCrmRecordSchema.safeParse({ stageId: '\u200b\ufeff' }).success).toBe(false);
    expect(
      moveCrmRecordSchema.safeParse({ stageId: 'etapa-1', expectedCloseDate: '\u200b' }).success,
    ).toBe(false);
    // timestamp numérico segue aceito como antes
    expect(
      moveCrmRecordSchema.parse({ stageId: 'etapa-1', expectedCloseDate: 1798761600000 }),
    ).toEqual({
      stageId: 'etapa-1',
      expectedCloseDate: 1798761600000,
    });
  });

  it('inválido real segue rejeitado e defaults documentados intactos', () => {
    expect(
      crmPipelineSchema.safeParse({
        name: 'Funil',
        entity: 'Ｃｏｎｔａｔｏ',
        stages: [{ name: 'Novo', code: 'novo' }],
      }).success,
    ).toBe(false);
    expect(
      crmPipelineSchema.safeParse({
        name: 'Funil',
        entity: 'Lead',
        stages: [{ name: 'Novo', code: 'ｃｏｄｅ ｉｎｖａｌｉｄｏ' }],
      }).success,
    ).toBe(false);
    expect(
      crmPipelineSchema.safeParse({
        name: 'Funil',
        entity: 'Lead',
        stages: [{ name: 'Novo', code: 'novo', color: 'ｖｅｒｍｅｌｈｏ' }],
      }).success,
    ).toBe(false);

    const parsed = crmPipelineSchema.parse({
      name: 'Funil',
      entity: 'Negocio',
      stages: [{ name: 'Novo', code: 'novo' }],
    });
    expect(parsed).toMatchObject({ isDefault: false, active: true, sortOrder: 0, currency: 'BRL' });
    expect(parsed.stages[0]).toMatchObject({
      color: '#64748b',
      sortOrder: 0,
      probability: 0,
      isWon: false,
      isLost: false,
    });
  });
});
