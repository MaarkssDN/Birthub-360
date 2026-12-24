import { describe, expect, it, vi } from 'vitest';
import { activitySnoozeSchema } from '../domain/activitySnoozeSchema.js';
import { ActivityController } from '../presentation/ActivityController.js';

/**
 * FIX-AGENDA-17: POST /activities/:id/snooze era a única escrita sem
 * validateRequest e o controller fazia `duration || 'tomorrow'` — body
 * ausente/vazio adiava para amanhã às 09:00 com sucesso, default silencioso
 * que o use case já rejeita para duração desconhecida.
 */
describe('activitySnoozeSchema', () => {
  it('aceita as três durações do contrato', () => {
    for (const duration of ['2h', 'tomorrow', 'next_week'] as const) {
      expect(activitySnoozeSchema.parse({ duration })).toEqual({ duration });
    }
  });

  it('duration ausente/vazia/nula é rejeitada, sem default para tomorrow', () => {
    for (const body of [{}, { duration: '' }, { duration: null }, { duration: undefined }]) {
      expect(() => activitySnoozeSchema.parse(body)).toThrow();
    }
    expect(() => activitySnoozeSchema.parse(undefined)).toThrow();
    expect(() => activitySnoozeSchema.parse(null)).toThrow();
  });

  it('duração fora do enum ou não-string é rejeitada', () => {
    for (const duration of ['next_year', 'TOMORROW', 2, true, ['2h']]) {
      expect(() => activitySnoozeSchema.parse({ duration })).toThrow();
    }
  });
});

describe('ActivityController.snoozeActivity sem default silencioso', () => {
  function makeController() {
    const useCases = {
      snoozeActivity: vi.fn().mockResolvedValue({ id: 'act-1' }),
    };
    return { useCases, controller: new ActivityController(useCases as never) };
  }

  async function call(controller: ActivityController, body: unknown) {
    const req = {
      user: { organizationId: 'org-1' },
      params: { id: 'act-1' },
      body,
    } as never;
    const res = { json: vi.fn() } as never;
    const next = vi.fn();
    await controller.snoozeActivity(req, res, next);
    return { res, next };
  }

  it('body sem duration não vira tomorrow no controller', async () => {
    const { useCases, controller } = makeController();
    await call(controller, {});
    // Quem rejeita é o schema da rota (e, em profundidade, o use case com
    // duração desconhecida = 400) — nunca um default inventado aqui.
    expect(useCases.snoozeActivity).toHaveBeenCalledWith('org-1', 'act-1', undefined);
    expect(useCases.snoozeActivity).not.toHaveBeenCalledWith('org-1', 'act-1', 'tomorrow');
  });

  it('body ausente não derruba o controller com TypeError', async () => {
    const { useCases, controller } = makeController();
    const { next } = await call(controller, undefined);
    expect(next).not.toHaveBeenCalled();
    expect(useCases.snoozeActivity).toHaveBeenCalledWith('org-1', 'act-1', undefined);
  });

  it('duration explícita segue intacta para o use case', async () => {
    const { useCases, controller } = makeController();
    const { next } = await call(controller, { duration: 'next_week' });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.snoozeActivity).toHaveBeenCalledWith('org-1', 'act-1', 'next_week');
  });
});
