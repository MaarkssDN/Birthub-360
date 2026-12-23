import { describe, expect, it } from 'vitest';
import { automationSchema } from '../../../../../src/features/automations/application/AutomationUseCases.js';

const base = {
  name: 'Regra teste',
  trigger: 'Lead criado',
  action: 'Notificar equipe',
  actionConfig: { title: 'Novo lead', kind: 'Info' },
};

describe('automationSchema — actionConfig por ação (A5/G5)', () => {
  it('aceita config válida de cada ação', () => {
    expect(automationSchema.parse(base).action).toBe('Notificar equipe');
    expect(
      automationSchema.parse({
        ...base,
        action: 'Criar atividade',
        actionConfig: { dueInDays: 3, type: 'Follow_up' },
      }).action,
    ).toBe('Criar atividade');
    expect(
      automationSchema.parse({ ...base, action: 'Ligar via SDR de Voz', actionConfig: {} }).action,
    ).toBe('Ligar via SDR de Voz');
  });

  it('recusa chave desconhecida na config', () => {
    expect(() =>
      automationSchema.parse({ ...base, actionConfig: { title: 'x', organizationId: 'org-2' } }),
    ).toThrow();
  });

  it('recusa tipo errado e valor fora do teto', () => {
    expect(() =>
      automationSchema.parse({
        ...base,
        action: 'Criar atividade',
        actionConfig: { dueInDays: 'amanha' },
      }),
    ).toThrow();
    expect(() =>
      automationSchema.parse({
        ...base,
        action: 'Criar atividade',
        actionConfig: { dueInDays: 9999 },
      }),
    ).toThrow();
    expect(() =>
      automationSchema.parse({ ...base, actionConfig: { body: 'x'.repeat(2001) } }),
    ).toThrow();
  });

  it('recusa config de outra ação (cross-action)', () => {
    expect(() =>
      automationSchema.parse({ ...base, actionConfig: { dueInDays: 3 } }),
    ).toThrow();
  });

  it('recusa conditions acima do teto de chaves', () => {
    const conditions = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [`campo${i}`, 'valor']),
    );
    expect(() => automationSchema.parse({ ...base, conditions })).toThrow();
  });
});
