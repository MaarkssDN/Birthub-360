import { describe, expect, it } from 'vitest';
import { isModuleNotReadyPayload, readModuleAvailabilityError } from './moduleNotReady.js';

const gateBody = {
  success: false,
  code: 'MODULE_NOT_READY',
  module: 'voice-hub',
  error: 'Módulo indisponível.',
};

describe('isModuleNotReadyPayload', () => {
  it('aceita o payload real do gate legado', () => {
    expect(isModuleNotReadyPayload(gateBody)).toBe(true);
  });

  it.each([null, undefined, 'x', {}, { ...gateBody, success: true }, { ...gateBody, code: 'X' }])(
    'rejeita payload fora do contrato: %j',
    (body) => {
      expect(isModuleNotReadyPayload(body)).toBe(false);
    },
  );
});

describe('readModuleAvailabilityError', () => {
  it('gate fechado devolve o motivo do backend', async () => {
    await expect(
      readModuleAvailabilityError(new Response(null, { status: 503 }), gateBody),
    ).resolves.toBe('Módulo indisponível.');
  });

  it('503 sem payload do gate não inventa métrica', async () => {
    await expect(
      readModuleAvailabilityError(new Response(null, { status: 503 }), null),
    ).resolves.toMatch(/503/);
  });

  it('erro HTTP vira motivo honesto; 2xx devolve null', async () => {
    await expect(
      readModuleAvailabilityError(new Response(null, { status: 500 }), null),
    ).resolves.toMatch(/500/);
    await expect(
      readModuleAvailabilityError(new Response(null, { status: 200 }), { data: [] }),
    ).resolves.toBeNull();
  });
});
