import { describe, expect, it } from 'vitest';
import {
  leadPreconditionError,
  meetingPreconditionError,
  requiredLeadVariables,
  requiredMeetingVariables,
} from '../application/meetingPrecondition.js';

/**
 * 47 DANTE — pré-condição de reunião do playbook "Passagem de Bastão
 * SDR/Closer": toques com {{meeting_url}}/{{meeting_time}} sem fallback só
 * iniciam com reunião futura do lead, senão os toques de confirmação morrem
 * no render strict do dispatcher (etapa morta).
 */

const NOW = new Date('2027-01-01T21:00:00.000Z');
const FUTURE = new Date('2027-01-02T14:00:00.000Z');
const PAST = new Date('2026-12-31T14:00:00.000Z');

const HANDOFF_TOUCHES = [
  { templateRef: 'Olá {{contact_name}}! Reunião agendada com sucesso!' },
  { templateRef: 'Link da reunião: {{meeting_url}}' },
  {
    templateRef:
      'Oi {{contact_name}}, confirmando nossa reunião hoje às {{meeting_time}}. Link: {{meeting_url}}',
  },
];

describe('requiredMeetingVariables', () => {
  it('detecta meeting_url e meeting_time sem fallback nos toques do playbook', () => {
    expect(requiredMeetingVariables(HANDOFF_TOUCHES).sort()).toEqual([
      'meeting_time',
      'meeting_url',
    ]);
  });

  it('sequência sem variáveis de reunião não exige pré-condição', () => {
    expect(
      requiredMeetingVariables([
        { templateRef: 'Olá {{contact_name}} da {{company_name}}' },
        { templateRef: null },
        {},
      ]),
    ).toEqual([]);
  });

  it('variável com fallback default não é exigida (renderer strict não bloqueia)', () => {
    expect(
      requiredMeetingVariables([
        { templateRef: 'Link: {{meeting_url | default: "https://app.birthub360.com.br"}}' },
      ]),
    ).toEqual([]);
  });

  it('não confunde variável parecida nem placeholder malformado', () => {
    expect(
      requiredMeetingVariables([
        { templateRef: '{{meeting_url_extra}} {{meeting-url}} {{ meeting_time }' },
      ]),
    ).toEqual([]);
  });
});

describe('meetingPreconditionError', () => {
  it('sem exigência, sem reunião, sem erro', () => {
    expect(meetingPreconditionError([], null, NOW)).toBeNull();
  });

  it('exige reunião e não há reunião: bloqueia na largada', () => {
    const error = meetingPreconditionError(['meeting_url', 'meeting_time'], null, NOW);
    expect(error).toContain('não tem reunião futura agendada');
  });

  it('reunião passada não satisfaz a pré-condição', () => {
    const error = meetingPreconditionError(
      ['meeting_url'],
      { meetUrl: 'https://meet.example/abc', scheduledStart: PAST },
      NOW,
    );
    expect(error).toContain('não tem reunião futura agendada');
  });

  it('reunião futura sem link bloqueia quando meeting_url é exigido', () => {
    const error = meetingPreconditionError(
      ['meeting_url', 'meeting_time'],
      { meetUrl: '   ', scheduledStart: FUTURE },
      NOW,
    );
    expect(error).toContain('não tem link (meetUrl)');
  });

  it('reunião futura com link satisfaz url e horário', () => {
    expect(
      meetingPreconditionError(
        ['meeting_url', 'meeting_time'],
        { meetUrl: 'https://meet.example/abc', scheduledStart: FUTURE },
        NOW,
      ),
    ).toBeNull();
  });

  it('só meeting_time exigido não pede link', () => {
    expect(
      meetingPreconditionError(
        ['meeting_time'],
        { meetUrl: null, scheduledStart: FUTURE.toISOString() },
        NOW,
      ),
    ).toBeNull();
  });
});

describe('requiredLeadVariables + leadPreconditionError', () => {
  const touches = [
    { templateRef: 'Olá {{contact_name}}, da {{company_name}}!' },
    { templateRef: 'Oi {{contact_name | default: "tudo bem"}}' },
  ];

  it('detecta contact_name/company_name sem fallback e ignora default', () => {
    expect(requiredLeadVariables(touches).sort()).toEqual(['company_name', 'contact_name']);
    expect(requiredLeadVariables([touches[1]])).toEqual([]);
  });

  it('lead sem nome de contato bloqueia na largada', () => {
    expect(
      leadPreconditionError(['contact_name', 'company_name'], {
        contactName: '  ',
        companyName: 'ACME',
      }),
    ).toContain('não tem contato com nome');
  });

  it('lead sem empresa bloqueia quando company_name é exigido', () => {
    expect(
      leadPreconditionError(['company_name'], { contactName: 'Ana', companyName: null }),
    ).toContain('não tem empresa com nome');
  });

  it('lead completo satisfaz; sem exigência não bloqueia', () => {
    expect(
      leadPreconditionError(['contact_name', 'company_name'], {
        contactName: 'Ana',
        companyName: 'ACME',
      }),
    ).toBeNull();
    expect(leadPreconditionError([], { contactName: null, companyName: null })).toBeNull();
  });
});
