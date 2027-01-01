import { describe, expect, it } from 'vitest';
import { activitySchema } from '../../../lib/zod.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';

describe('activityUpdateSchema (PUT parcial)', () => {
  it('PUT sem status não injeta o default Pendente da criação', () => {
    // Regressão: activitySchema.partial() preserva o .default('Pendente') e
    // ressuscitava Concluída/Cancelada num PUT só de observations.
    expect(activitySchema.partial().parse({ observations: 'x' })).toEqual({
      observations: 'x',
      status: 'Pendente',
    });
    expect(activityUpdateSchema.parse({ observations: 'x' })).toEqual({ observations: 'x' });
  });

  it('PUT vazio continua vazio (400 de nenhum campo no use case)', () => {
    expect(activityUpdateSchema.parse({})).toEqual({});
  });

  it('status explícito é mantido e status inválido é rejeitado', () => {
    expect(activityUpdateSchema.parse({ status: 'Concluída' })).toEqual({ status: 'Concluída' });
    expect(() => activityUpdateSchema.parse({ status: 'Feita' })).toThrow();
  });

  it('demais campos parciais seguem validados como na criação', () => {
    expect(activityUpdateSchema.parse({ owner: '  Ana  ' })).toEqual({ owner: 'Ana' });
    expect(() => activityUpdateSchema.parse({ owner: '   ' })).toThrow();
    expect(() => activityUpdateSchema.parse({ time: '99:99' })).toThrow();
  });
});
