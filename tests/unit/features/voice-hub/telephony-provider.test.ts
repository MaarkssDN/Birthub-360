import { describe, it, expect } from 'vitest';
import { TelephonyProviderService } from '../../../../src/features/voice-hub/services/telephonyProvider.service.js';

describe('TelephonyProviderService (61 Nando)', () => {
  const service = new TelephonyProviderService();

  it('não fabrica chamada IN_PROGRESS sem provedor integrado', async () => {
    await expect(service.initiateCall('org-1', '+5511999999999', '+551133333333')).rejects.toThrow(
      /não integrado/,
    );
  });

  it('exige tenant e números para iniciar chamada', async () => {
    await expect(service.initiateCall('', '+5511999999999', '+551133333333')).rejects.toThrow(
      /obrigatórios/,
    );
  });

  it('tarifa com organizationId/callId reais, sem current-org fabricado', () => {
    const event = service.calculateBilling(61, 'twilio', {
      organizationId: 'org-1',
      callId: 'call-real-1',
    });
    expect(event).toMatchObject({
      organizationId: 'org-1',
      callId: 'call-real-1',
      costInCents: 30,
    });
  });

  it('rejeita tarifação sem contexto real ou duração inválida', () => {
    expect(() =>
      service.calculateBilling(60, '3cx', { organizationId: '', callId: '' }),
    ).toThrow(/obrigatórios/);
    expect(() =>
      service.calculateBilling(-1, '3cx', { organizationId: 'org-1', callId: 'c1' }),
    ).toThrow(/não negativo/);
  });
});
