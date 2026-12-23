import { describe, expect, it } from 'vitest';
import { buildBookingAuditEvent } from '../../../../src/features/calendar/booking-audit.js';

describe('booking-audit (Fatia 5 prep)', () => {
  it('monta evento de reagendamento sem PII', () => {
    const event = buildBookingAuditEvent({
      action: 'rescheduled',
      actor: 'visitor',
      organizationId: 'org-1',
      linkId: 'link-1',
      activityId: 'act-1',
      leadId: 'lead-1',
      previousStart: new Date('2026-12-14T13:00:00Z'),
      newStart: new Date('2026-12-15T13:00:00Z'),
      googleSynced: true,
      at: new Date('2026-12-13T12:00:00Z'),
    });
    expect(event).toEqual({
      action: 'rescheduled',
      actor: 'visitor',
      organizationId: 'org-1',
      linkId: 'link-1',
      activityId: 'act-1',
      leadId: 'lead-1',
      previousStart: '2026-12-14T13:00:00.000Z',
      newStart: '2026-12-15T13:00:00.000Z',
      googleSynced: true,
      at: '2026-12-13T12:00:00.000Z',
    });
    expect(JSON.stringify(event)).not.toMatch(/@|telefone|email/i);
  });

  it('cancelamento tem newStart null e defaults seguros', () => {
    const event = buildBookingAuditEvent({
      action: 'cancelled',
      actor: 'host',
      organizationId: 'org-1',
      linkId: 'link-1',
      activityId: 'act-1',
      at: new Date('2026-12-13T12:00:00Z'),
    });
    expect(event.newStart).toBeNull();
    expect(event.leadId).toBeNull();
    expect(event.googleSynced).toBeNull();
  });
});
