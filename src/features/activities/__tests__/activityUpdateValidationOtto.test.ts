import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';

function makeUseCases() {
  const updateWithTimeline = vi.fn(async () => ({ id: 'act-1' }));
  return { updateWithTimeline, useCases: new ActivityUseCases({ updateWithTimeline } as never) };
}

describe('ActivityUseCases.updateActivity — validação fora da rota (FIX-AGENDA-27)', () => {
  it('rejeita owner só-espaços, time inválido e status/type fora do enum sem gravar', async () => {
    const { updateWithTimeline, useCases } = makeUseCases();
    await expect(useCases.updateActivity('org-1', 'act-1', { owner: '   ' })).rejects.toThrow();
    await expect(useCases.updateActivity('org-1', 'act-1', { time: '99:99' })).rejects.toThrow();
    await expect(
      useCases.updateActivity('org-1', 'act-1', { status: 'Feita' as never }),
    ).rejects.toThrow();
    await expect(useCases.updateActivity('org-1', 'act-1', { leadId: '   ' })).rejects.toThrow();
    expect(updateWithTimeline).not.toHaveBeenCalled();
  });

  it('apara owner/leadId com bordas e grava só o validado', async () => {
    const { updateWithTimeline, useCases } = makeUseCases();
    await useCases.updateActivity('org-1', 'act-1', {
      owner: '  Ana  ',
      leadId: '  lead-1  ',
    });
    expect(updateWithTimeline).toHaveBeenCalledWith('org-1', 'act-1', {
      owner: 'Ana',
      leadId: 'lead-1',
    });
  });

  it('campo desconhecido sozinho é nenhum campo (400), sem gravar', async () => {
    const { updateWithTimeline, useCases } = makeUseCases();
    await expect(
      useCases.updateActivity('org-1', 'act-1', { foo: 1 } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(updateWithTimeline).not.toHaveBeenCalled();
  });
});
