import { describe, expect, it, vi } from 'vitest';
import { ActivityController } from '../presentation/ActivityController.js';

/** FIX-TAREFAS-AGENDAS-12: filtros da listagem validados, sem falso sucesso. */
function makeController() {
  const useCases = {
    findActivitiesRange: vi.fn().mockResolvedValue([]),
    findActivitiesPaginated: vi.fn().mockResolvedValue({ data: [], meta: {} }),
  };
  return { useCases, controller: new ActivityController(useCases as never) };
}

async function call(controller: ActivityController, query: Record<string, unknown>) {
  const req = { user: { organizationId: 'org-1' }, query } as never;
  const res = { json: vi.fn() } as never;
  const next = vi.fn();
  await controller.getActivities(req, res, next);
  return { res, next };
}

describe('getActivities query guard', () => {
  it('from sem to é 400 sem consultar', async () => {
    const { useCases, controller } = makeController();
    const { next } = await call(controller, { from: '2026-12-01' });
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    expect(useCases.findActivitiesRange).not.toHaveBeenCalled();
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('status/type fora do enum é 400 sem consultar', async () => {
    const { useCases, controller } = makeController();
    const a = await call(controller, { status: 'Feita' });
    expect(a.next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    const b = await call(controller, { type: 'SMS' });
    expect(b.next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('FIX-AGENDA-15: leadId/status/type valem também no intervalo from/to', async () => {
    const { useCases, controller } = makeController();
    const { next } = await call(controller, {
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-31T00:00:00Z',
      leadId: 'lead-1',
      status: 'Pendente',
      type: 'Tarefa',
    });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findActivitiesRange).toHaveBeenCalledWith(
      'org-1',
      '2026-12-01T00:00:00Z',
      '2026-12-31T00:00:00Z',
      { leadId: 'lead-1', status: 'Pendente', type: 'Tarefa' },
    );
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('FIX-AGENDA-15: date/page/limit com from/to é 400 sem consultar', async () => {
    for (const extra of [{ date: '2026-12-10' }, { page: '2' }, { limit: '10' }]) {
      const { useCases, controller } = makeController();
      const { next } = await call(controller, {
        from: '2026-12-01T00:00:00Z',
        to: '2026-12-31T00:00:00Z',
        ...extra,
      });
      expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
      expect(useCases.findActivitiesRange).not.toHaveBeenCalled();
      expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
    }
  });

  it('FIX-AGENDA-19: parâmetro repetido (array) é 400 sem consultar', async () => {
    const { useCases, controller } = makeController();
    for (const query of [
      { leadId: ['lead-1', 'lead-2'] },
      { status: ['Pendente', 'Concluída'] },
      { page: ['2', '3'] },
      { from: ['2026-12-01', '2026-12-02'], to: '2026-12-31' },
    ]) {
      const { next } = await call(controller, query);
      expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    }
    expect(useCases.findActivitiesRange).not.toHaveBeenCalled();
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('FIX-AGENDA-19: parâmetro presente mas vazio é 400, não filtro ignorado', async () => {
    const { useCases, controller } = makeController();
    for (const query of [{ status: '' }, { leadId: '   ' }, { date: '' }, { limit: '' }]) {
      const { next } = await call(controller, query);
      expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    }
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('FIX-AGENDA-19: page/limit não-inteiros são 400, sem coerção de prefixo', async () => {
    const { useCases, controller } = makeController();
    for (const query of [{ page: '2abc' }, { limit: '1.9' }, { page: '1e3' }]) {
      const { next } = await call(controller, query);
      expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    }
    expect(useCases.findActivitiesPaginated).not.toHaveBeenCalled();
  });

  it('FIX-AGENDA-19: leadId com bordas é aparado antes da consulta', async () => {
    const { useCases, controller } = makeController();
    const { next } = await call(controller, { leadId: '  lead-1  ', page: '2', limit: '10' });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findActivitiesPaginated).toHaveBeenCalledWith('org-1', undefined, 2, 10, {
      leadId: 'lead-1',
      status: undefined,
      type: undefined,
    });
  });

  it('filtros válidos seguem para a consulta paginada', async () => {
    const { useCases, controller } = makeController();
    const { next } = await call(controller, { status: 'Pendente', type: 'Tarefa' });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findActivitiesPaginated).toHaveBeenCalledWith(
      'org-1',
      undefined,
      undefined,
      undefined,
      { leadId: undefined, status: 'Pendente', type: 'Tarefa' },
    );
  });
});
