import { describe, expect, it } from 'vitest';
import { scheduleMeetingIfConfirmed } from '../domain/scheduling.js';

// Auditoria Lola 44 (2027-01-02): provedor devolvendo googleEventId null
// (falha honesta, ONDA-021 P0-03) resultava em scheduled:true — a rota
// respondia 201 e o vendedor confiava numa reunião que não existe no Google.
describe('scheduleMeetingIfConfirmed — falha do provedor', () => {
  const now = new Date('2027-01-02T12:00:00Z');
  const confirmation = {
    organizationId: 'org-1',
    leadId: 'lead-1',
    evidenceType: 'manual-verified',
    evidenceRef: 'note-1',
    proposedStart: new Date(now.getTime() + 3_600_000),
    proposedEnd: new Date(now.getTime() + 7_200_000),
  };
  const context = {
    leadTitle: 'Lead',
    leadEmail: 'lead@example.com',
    ownerEmail: 'owner@example.com',
    ownerUserId: 'user-1',
  };

  it('googleEventId null não é agendamento', async () => {
    const result = await scheduleMeetingIfConfirmed(
      confirmation,
      context,
      { async createEvent() { return { googleEventId: null, meetUrl: null }; } },
      now,
    );
    expect(result).toEqual({
      scheduled: false,
      googleEventId: null,
      meetUrl: null,
      rejectedReason: 'provider-failed',
    });
  });

  it('evento criado continua scheduled', async () => {
    const result = await scheduleMeetingIfConfirmed(
      confirmation,
      context,
      { async createEvent() { return { googleEventId: 'evt-1', meetUrl: 'https://meet.example/1' }; } },
      now,
    );
    expect(result.scheduled).toBe(true);
    expect(result.googleEventId).toBe('evt-1');
    expect(result.rejectedReason).toBeNull();
  });
});
