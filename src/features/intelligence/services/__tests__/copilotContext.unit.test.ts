import { describe, expect, it } from 'vitest';
import { canUseCopilotContext, resolveCopilotContext } from '../copilotContext.service.js';

describe('copilotContext — gate MANAGEMENT', () => {
  it('SDR/CLOSER não usam MANAGEMENT; GESTOR/ADMIN usam', () => {
    expect(canUseCopilotContext('SDR', 'MANAGEMENT')).toBe(false);
    expect(canUseCopilotContext('CLOSER', 'MANAGEMENT')).toBe(false);
    expect(canUseCopilotContext(undefined, 'MANAGEMENT')).toBe(false);
    expect(canUseCopilotContext('GESTOR', 'MANAGEMENT')).toBe(true);
    expect(canUseCopilotContext('ADMIN', 'MANAGEMENT')).toBe(true);
  });

  it('CRM/PROSPECTING/sem contexto liberados para papéis operacionais', () => {
    expect(canUseCopilotContext('SDR', 'CRM')).toBe(true);
    expect(canUseCopilotContext('SDR', 'PROSPECTING')).toBe(true);
    expect(canUseCopilotContext('SDR', undefined)).toBe(true);
  });

  it('resolve contexto do campo estruturado e do prefixo legado', () => {
    expect(resolveCopilotContext('CRM', '[Contexto: MANAGEMENT] x')).toBe('MANAGEMENT');
    expect(
      canUseCopilotContext('SDR', resolveCopilotContext('CRM', '[Contexto: MANAGEMENT] x')),
    ).toBe(false);
    expect(resolveCopilotContext(undefined, '[Contexto: MANAGEMENT] forecast')).toBe('MANAGEMENT');
    expect(resolveCopilotContext(undefined, 'missão livre')).toBeUndefined();
  });
});
