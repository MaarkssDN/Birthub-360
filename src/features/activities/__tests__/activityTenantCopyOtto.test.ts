import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';

/**
 * FIX-AGENDA-45: tenant (`organizationId`) de cópia (PDF/planilha/página ou
 * chamador interno/IA direto no use case). Id/owner/filtros já limpam
 * (FIX-AGENDA-33/34/37), mas o tenant seguia cru: `ｏｒｇ-１\u200b`
 * consultava tenant fantasma (lista/lembretes/iCal vazios em silêncio,
 * update/snooze 404 falso) e só-invisível passava como tenant presente.
 */
describe('FIX-AGENDA-45 tenant de cópia invisível/fullwidth', () => {
  it('variante casa o tenant limpo em leitura e escrita; só-invisível é 400 sem consultar', async () => {
    const findAllWithFilters = vi.fn().mockResolvedValue([]);
    const findById = vi.fn().mockResolvedValue({ id: 'act-1', status: 'Pendente' });
    const updateWithTimeline = vi.fn().mockResolvedValue({ id: 'act-1' });
    const useCases = new ActivityUseCases({
      findAllWithFilters,
      findById,
      updateWithTimeline,
    } as never);

    await useCases.findActivities('ｏｒｇ-１\u200b');
    expect(findAllWithFilters).toHaveBeenCalledWith('org-1', undefined);

    await useCases.snoozeActivity('ｏｒｇ-１\ufeff', 'act-1', 'tomorrow');
    expect(findById).toHaveBeenCalledWith('org-1', 'act-1');
    expect(updateWithTimeline.mock.calls[0][0]).toBe('org-1');

    for (const organizationId of ['\u200b\ufeff', '   ']) {
      await expect(useCases.findActivities(organizationId)).rejects.toThrow(
        /organização inválida/i,
      );
    }
    expect(findAllWithFilters).toHaveBeenCalledTimes(1);
  });
});
