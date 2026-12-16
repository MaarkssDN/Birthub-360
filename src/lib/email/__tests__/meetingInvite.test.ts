import { describe, expect, it } from 'vitest';
import { buildMeetingInviteEmail } from '../meetingInvite.js';

const baseInput = {
  uid: 'evt-1@google.com',
  title: 'Reunião comercial — Empresa Exemplo',
  notes: 'Discutir proposta comercial',
  start: new Date('2026-09-10T14:00:00Z'),
  end: new Date('2026-09-10T15:00:00Z'),
  timeZone: 'America/Sao_Paulo',
  organizerEmail: 'sdr@birthhub360.com.br',
  attendeeEmails: ['lead@empresa.com'],
  meetUrl: 'https://meet.google.com/abc-defg-hij',
};

describe('buildMeetingInviteEmail', () => {
  it('monta um ICS válido com METHOD:REQUEST, UID estável e o link do Meet', () => {
    const invite = buildMeetingInviteEmail(baseInput);

    expect(invite.icalEvent.method).toBe('REQUEST');
    expect(invite.icalEvent.filename).toBe('convite.ics');
    expect(invite.icalEvent.content).toContain('BEGIN:VCALENDAR');
    expect(invite.icalEvent.content).toContain('METHOD:REQUEST');
    expect(invite.icalEvent.content).toContain('UID:evt-1@google.com');
    expect(invite.icalEvent.content).toContain('ORGANIZER:mailto:sdr@birthhub360.com.br');
    expect(invite.icalEvent.content).toContain(
      'ATTENDEE;RSVP=TRUE;ROLE=REQ-PARTICIPANT:mailto:lead@empresa.com',
    );
    expect(invite.icalEvent.content).toContain('STATUS:CONFIRMED');
    // Quebra de linha CRLF exigida pela RFC 5545
    expect(invite.icalEvent.content).toContain('\r\n');
  });

  it('escapa vírgula/ponto-e-vírgula/quebra de linha no ICS (RFC 5545)', () => {
    const invite = buildMeetingInviteEmail({
      ...baseInput,
      title: 'Reunião: Empresa, Filial; Matriz',
      notes: 'Linha 1\nLinha 2',
    });

    expect(invite.icalEvent.content).toContain('SUMMARY:Reunião: Empresa\\, Filial\\; Matriz');
    expect(invite.icalEvent.content).toContain('Linha 1\\nLinha 2');
  });

  it('inclui o link do Meet no texto simples e no HTML, escapado', () => {
    const invite = buildMeetingInviteEmail({
      ...baseInput,
      title: '<script>alert(1)</script>',
    });

    expect(invite.text).toContain('Google Meet: https://meet.google.com/abc-defg-hij');
    expect(invite.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(invite.html).not.toContain('<script>alert(1)</script>');
    expect(invite.html).toContain('https://meet.google.com/abc-defg-hij');
  });

  it('sem meetUrl: avisa que o link ainda será enviado, sem quebrar o convite', () => {
    const invite = buildMeetingInviteEmail({ ...baseInput, meetUrl: null });

    expect(invite.text).toContain('Link do Google Meet será enviado em breve.');
    expect(invite.icalEvent.content).not.toContain('undefined');
    expect(invite.icalEvent.content).toContain('LOCATION:Google Meet');
  });

  it('assunto sempre no formato "Convite: <título>"', () => {
    const invite = buildMeetingInviteEmail(baseInput);

    expect(invite.subject).toBe('Convite: Reunião comercial — Empresa Exemplo');
  });
});

describe('cancel/reschedule + validação (FIX-CALENDARIO-REUNIOES-5)', () => {
  const base = {
    uid: 'evt-1@google.com',
    title: 'Demo',
    notes: '',
    start: new Date('2027-03-01T14:00:00Z'),
    end: new Date('2027-03-01T15:00:00Z'),
    timeZone: 'America/Sao_Paulo',
    organizerEmail: 'org@birthhub360.com.br',
    attendeeEmails: ['lead@empresa.com', 'lead@empresa.com', 'org@birthhub360.com.br'],
    meetUrl: 'https://meet.google.com/abc-defg-hij',
  };

  it('cancel gera METHOD:CANCEL, STATUS:CANCELLED e SEQUENCE maior, sem duplicar attendee', () => {
    const email = buildMeetingInviteEmail({ ...base, kind: 'cancel', sequence: 2 });
    expect(email.subject).toContain('Cancelada:');
    expect(email.icalEvent.method).toBe('CANCEL');
    expect(email.icalEvent.content).toContain('METHOD:CANCEL');
    expect(email.icalEvent.content).toContain('STATUS:CANCELLED');
    expect(email.icalEvent.content).toContain('SEQUENCE:2');
    expect(email.icalEvent.content.match(/ATTENDEE/g)).toHaveLength(1);
  });

  it('rejeita e-mail inválido, intervalo invertido e sequence 0 em cancel', () => {
    expect(() =>
      buildMeetingInviteEmail({ ...base, attendeeEmails: ['invalido'] }),
    ).toThrow(/participante inválido/);
    expect(() => buildMeetingInviteEmail({ ...base, end: base.start })).toThrow(/intervalo/);
    expect(() => buildMeetingInviteEmail({ ...base, kind: 'cancel', sequence: 0 })).toThrow(
      /SEQUENCE/,
    );
  });

  it('descarta meetUrl fora de meet.google.com em vez de propagar link arbitrário', () => {
    const email = buildMeetingInviteEmail({ ...base, meetUrl: 'https://evil.example/x' });
    expect(email.icalEvent.content).not.toContain('evil.example');
    expect(email.text).not.toContain('evil.example');
  });
});
