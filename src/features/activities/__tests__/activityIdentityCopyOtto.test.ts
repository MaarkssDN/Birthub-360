import { describe, expect, it, vi } from 'vitest';

/**
 * FIX-AGENDA-42: nome do usuário autenticado só-invisível (cadastro
 * importado/cópia) sobrevivia ao trim() e vencia o fallback de e-mail —
 * lembretes e feed iCal do próprio dono voltavam vazios em silêncio.
 * No formulário, owner/leadId só-invisível passava na validação local e
 * só falhava no servidor (submit sem tratamento = falha silenciosa).
 */
vi.mock('../../../lib/prisma.js', () => ({
  prisma: { activity: { findMany: vi.fn(), count: vi.fn() }, $transaction: vi.fn() },
  runInTransaction: vi.fn(),
}));
vi.mock('../../automations/automation.engine.js', () => ({
  automationEngine: { handle: vi.fn() },
}));

const { ActivityController } = await import('../presentation/ActivityController.js');
const { validateActivityForm } = await import('../domain/activityFormDate.js');

describe('identidade/responsável só-invisível de cópia', () => {
  it('lembretes caem para o e-mail quando o nome é só-invisível', async () => {
    const useCases = { findDueReminders: vi.fn().mockResolvedValue([]) };
    const controller = new ActivityController(useCases as never);
    const next = vi.fn();
    await controller.getReminders(
      {
        user: { organizationId: 'org-1', name: '\u200b\ufeff', email: 'maria@x.com' },
        query: {},
      } as never,
      { json: vi.fn() } as never,
      next,
    );
    expect(next).not.toHaveBeenCalled();
    expect(useCases.findDueReminders).toHaveBeenCalledWith('org-1', 'maria@x.com', 24);
  });

  it('iCal usa o e-mail quando o nome é só-invisível e rejeita sem identidade real', async () => {
    const useCases = { generateIcalFeed: vi.fn().mockResolvedValue('BEGIN:VCALENDAR') };
    const controller = new ActivityController(useCases as never);
    const res = {
      setHeader: vi.fn(),
      send: vi.fn(),
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    await controller.getIcalFeed(
      { user: { organizationId: 'org-1', name: '\u00ad', email: 'maria@x.com' } } as never,
      res as never,
      vi.fn(),
    );
    expect(useCases.generateIcalFeed).toHaveBeenCalledWith('org-1', 'maria@x.com');
    expect(res.send).toHaveBeenCalled();

    await controller.getIcalFeed(
      { user: { organizationId: 'org-1', name: '\u200b', email: '\ufeff' } } as never,
      res as never,
      vi.fn(),
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(useCases.generateIcalFeed).toHaveBeenCalledTimes(1);
  });

  it('formulário rejeita owner/leadId só-invisível antes do POST', () => {
    const base = { leadId: 'lead-1', owner: 'Maria', observations: '', date: '2026-12-20' };
    expect(validateActivityForm({ ...base, owner: '\u200b\ufeff' })).toMatch(/responsável/i);
    expect(validateActivityForm({ ...base, leadId: '\u200b' })).toMatch(/negócio/i);
    expect(validateActivityForm({ ...base, owner: ' Maria\u200b ' })).toBeNull();
  });
});
