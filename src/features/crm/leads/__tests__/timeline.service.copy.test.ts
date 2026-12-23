import { describe, expect, it, vi } from 'vitest';
import { LeadTimelineService } from '../timeline.service.js';

// FIX-LEADS-42: tenant/lead/cursor copiados de PDF/planilha/página traz
// largura total ou zero-width — nunca casavam o registro limpo (timeline
// vazia em silêncio) e só-invisível passava pelo trim() como presente.
describe('FIX-LEADS-42 timeline do lead com cópia invisível/fullwidth', () => {
  it('normaliza tenantId/leadId/cursor para a forma limpa antes de consultar', async () => {
    const findManyByCursor = vi.fn(async () => []);
    const service = new LeadTimelineService({ findManyByCursor });

    await service.getLeadTimelinePage({
      tenantId: 'ｔｅｎａｎｔ-１',
      leadId: 'lead\u200b-100',
      cursor: 'ｅｖｔ-５\ufeff',
    });

    expect(findManyByCursor).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', leadId: 'lead-100', cursorId: 'evt-5' }),
    );
  });

  it('tenant/lead só-invisível é obrigatório ausente, sem consultar', async () => {
    const findManyByCursor = vi.fn(async () => []);
    const service = new LeadTimelineService({ findManyByCursor });

    await expect(
      service.getLeadTimelinePage({ tenantId: '\u200b\ufeff', leadId: 'lead-100' }),
    ).rejects.toThrow(/tenantId é obrigatório/);
    await expect(
      service.getLeadTimelinePage({ tenantId: 'tenant-1', leadId: '\u200b\ufeff' }),
    ).rejects.toThrow(/leadId é obrigatório/);
    expect(findManyByCursor).not.toHaveBeenCalled();
  });

  it('cursor só-invisível vale como ausente (primeira página)', async () => {
    const findManyByCursor = vi.fn(async () => []);
    const service = new LeadTimelineService({ findManyByCursor });

    await service.getLeadTimelinePage({
      tenantId: 'tenant-1',
      leadId: 'lead-100',
      cursor: '\u200b\ufeff',
    });

    expect(findManyByCursor).toHaveBeenCalledWith(expect.objectContaining({ cursorId: undefined }));
  it('cursor só-invisível é rejeitado sem consultar (sem silenciar paginação)', async () => {
    await expect(
      service.getLeadTimelinePage({
        tenantId: 'tenant-1',
        leadId: 'lead-100',
        cursor: '\u200b\ufeff',
      }),
    ).rejects.toThrow(/cursor/);
    expect(findManyByCursor).not.toHaveBeenCalled();
  });
});
