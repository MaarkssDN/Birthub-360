import { describe, expect, it } from 'vitest';
import { activitySchema } from '../../../lib/zod.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';

/**
 * FIX-AGENDA-38: `observations` era o único campo de texto da escrita
 * sem limpeza de artefato de cópia — só-invisível gravava observação
 * fantasma (truthy na UI/iCal, visualmente vazia), invisível dentro do
 * texto fragmentava busca e NBSP/fullwidth colavam a cópia. Texto livre:
 * invisível sai e bordas aparam, só-invisível vira null (ausente), e o
 * conteúdo real (acento, pontuação, largura) é preservado.
 */
const base = {
  type: 'Tarefa',
  owner: 'Maria Silva',
  date: '2026-12-19',
  leadId: 'lead-1',
};

describe('activitySchema — observations com artefato de cópia (FIX-AGENDA-38)', () => {
  it('só-invisível/só-branco vira null na criação e no PUT', () => {
    expect(activitySchema.parse({ ...base, observations: '\u200b\ufeff' }).observations).toBeNull();
    expect(activitySchema.parse({ ...base, observations: '   ' }).observations).toBeNull();
    expect(activityUpdateSchema.parse({ observations: '\u200b' }).observations).toBeNull();
  });

  it('remove invisível e apara bordas preservando o texto real', () => {
    const parsed = activitySchema.parse({
      ...base,
      observations: '  Ligar\u200b amanhã\ufeff às 14h — proposta nº 3  ',
    });
    expect(parsed.observations).toBe('Ligar amanhã às 14h — proposta nº 3');
    expect(
      activityUpdateSchema.parse({ observations: '\ufeffRetornar\u00ad ligação' }).observations,
    ).toBe('Retornar ligação');
  });

  it('ausente/null seguem ausentes e teto de 5000 continua valendo', () => {
    expect(activitySchema.parse(base).observations).toBeUndefined();
    expect(activitySchema.parse({ ...base, observations: null }).observations).toBeNull();
    expect(activityUpdateSchema.parse({})).toEqual({});
    expect(activitySchema.safeParse({ ...base, observations: 'a'.repeat(5001) }).success).toBe(
      false,
    );
  });
});
