// @vitest-environment node
/**
 * FIX-CALENDARIO-REUNIOES-20261215 — contrato meeting.schedule × google.service.ts.
 * Antes o executor chamava {title,startTime,endTime} e lia result.id; o serviço real exige
 * {summary,start:Date,end:Date} e devolve {googleEventId,meetUrl,iCalUID}.
 */
import { describe, expect, it, vi } from 'vitest';
import { TOOL_EXECUTORS, type ToolExecutionContext } from '@/features/job-roles/services/toolExecutors.js';
import { container } from '@/shared/di/container.js';

const ctx = (resource: Record<string, unknown>): ToolExecutionContext =>
  ({
    organizationId: 'org-1',
    actorId: 'user-1',
    resource,
    agentCode: 'test',
    agentVersion: null,
  }) as ToolExecutionContext;

describe('meeting.schedule — contrato com GoogleCalendarService', () => {
  it('chama o serviço no formato real e devolve googleEventId/meetUrl', async () => {
    const createCalendarEvent = vi.fn().mockResolvedValue({
      googleEventId: 'evt-real-1',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      iCalUID: 'uid-1',
    });
    container.register('GoogleCalendarService', { createCalendarEvent });

    const out = await TOOL_EXECUTORS['meeting.schedule'](
      ctx({
        title: 'Demo',
        startTime: '2027-01-10T14:00:00.000Z',
        endTime: '2027-01-10T14:30:00.000Z',
        attendeeEmails: ['lead@empresa.com', 'invalido'],
      }),
    );

    expect(createCalendarEvent).toHaveBeenCalledWith('org-1', {
      summary: 'Demo',
      start: new Date('2027-01-10T14:00:00.000Z'),
      end: new Date('2027-01-10T14:30:00.000Z'),
      attendees: ['lead@empresa.com'],
    });
    expect(out.evidence).toEqual(['CalendarEvent.id=evt-real-1']);
    expect(out.facts).toContainEqual({
      label: 'meetUrl',
      value: 'https://meet.google.com/abc-defg-hij',
      source: 'createCalendarEvent',
    });
  });

  it('rejeita fim anterior ao início sem chamar o serviço', async () => {
    const createCalendarEvent = vi.fn();
    container.register('GoogleCalendarService', { createCalendarEvent });
    await expect(
      TOOL_EXECUTORS['meeting.schedule'](
        ctx({
          title: 'Demo',
          startTime: '2027-01-10T15:00:00.000Z',
          endTime: '2027-01-10T14:00:00.000Z',
        }),
      ),
    ).rejects.toThrow(/fim deve ser posterior/);
    expect(createCalendarEvent).not.toHaveBeenCalled();
  });
});
