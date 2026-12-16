import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-LEADS-TENANT-6: port recebia organizationId e ignorava na escrita da Note. */
const prismaMock = {
  lead: { findFirst: vi.fn() },
  note: { create: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const { prismaMeetingConfirmationNotePort } = await import(
  '../PrismaMeetingConfirmationNotePort.js'
);

const INPUT = {
  organizationId: 'org-1',
  leadId: 'lead-1',
  authorUserId: 'user-1',
  scheduledStart: new Date('2026-12-17T13:00:00Z'),
  scheduledEnd: new Date('2026-12-17T14:00:00Z'),
};

afterEach(() => {
  vi.clearAllMocks();
});

describe('prismaMeetingConfirmationNotePort — tenant', () => {
  it('lead estrangeiro/soft-deletado → 404 sem gravar Note', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null);

    await expect(
      prismaMeetingConfirmationNotePort.createConfirmationNote(INPUT),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1', deletedAt: null },
      select: { id: true },
    });
    expect(prismaMock.note.create).not.toHaveBeenCalled();
  });

  it('lead do tenant grava a Note', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    prismaMock.note.create.mockResolvedValue({ id: 'note-1' });

    await expect(prismaMeetingConfirmationNotePort.createConfirmationNote(INPUT)).resolves.toEqual({
      id: 'note-1',
    });
  });
});
