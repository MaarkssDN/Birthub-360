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

  it('descarta attendee/organizer invalidos ou com CRLF (injecao no ICS)', () => {
    const invite = buildMeetingInviteEmail({
      ...baseInput,
      organizerEmail: 'sdr@empresa.com\r\nX-Injetado: 1',
      attendeeEmails: ['lead@empresa.com', 'mal\r\nBEGIN:VEVENT', 'sem-arroba', ''],
    });
    expect(invite.icalEvent.content).not.toContain('ORGANIZER');
    expect(invite.icalEvent.content).not.toContain('X-Injetado');
    expect(invite.icalEvent.content.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(invite.icalEvent.content).toContain('mailto:lead@empresa.com');
  });

  it('meetUrl nao-http(s) nao vira link nem LOCATION', () => {
    const invite = buildMeetingInviteEmail({ ...baseInput, meetUrl: 'javascript:alert(1)' });
    expect(invite.html).not.toContain('javascript:');
    expect(invite.text).toContain('Link do Google Meet será enviado em breve.');
    expect(invite.icalEvent.content).toContain('LOCATION:Google Meet');
  });

  it('titulo com CRLF vira assunto de uma linha so', () => {
    const invite = buildMeetingInviteEmail({ ...baseInput, title: 'Oi\r\nBcc: x@y.com' });
    expect(invite.subject).toBe('Convite: Oi Bcc: x@y.com');
    expect(invite.subject).not.toMatch(/[\r\n]/);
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

describe('resolução Ícaro×Nico — fail-closed (DSP-H50-MEETING-TESTES-EXEC-20261217)', () => {
  const base = { ...baseInput, title: 'Demo', notes: '' };

  it('cancel com meetUrl javascript: descarta link em html/text/ICS', () => {
    const email = buildMeetingInviteEmail({ ...base, kind: 'cancel', sequence: 1, meetUrl: 'javascript:alert(1)' });
    expect(email.icalEvent.content).toContain('METHOD:CANCEL');
    expect(email.icalEvent.content).toContain('STATUS:CANCELLED');
    expect(email.icalEvent.content).toContain('LOCATION:Google Meet');
    for (const out of [email.html, email.text, email.icalEvent.content]) {
      expect(out).not.toContain('javascript:');
    }
  });

  it.each(['cancel', 'reschedule'] as const)('%s com meetUrl data:/host arbitrário descarta link', (kind) => {
    for (const meetUrl of ['data:text/html;base64,PHNjcmlwdD4=', 'https://evil.example/x']) {
      const email = buildMeetingInviteEmail({ ...base, kind, sequence: 1, meetUrl });
      expect(email.text).toContain('será enviado em breve');
      expect(email.html).not.toContain('evil.example');
      expect(email.html).not.toContain('data:text/html');
      expect(email.icalEvent.content).not.toContain('evil.example');
    }
  });

  it.each([undefined, 'cancel'] as const)('attendee inválido/CRLF lança (kind=%s), nunca ICS parcial', (kind) => {
    for (const bad of ['sem-arroba', 'mal\r\nBEGIN:VEVENT', '<lead@empresa.com>']) {
      expect(() =>
        buildMeetingInviteEmail({ ...base, kind, sequence: kind ? 1 : undefined, attendeeEmails: [bad] }),
      ).toThrow(/participante inválido/);
    }
  });

  it('organizer com CRLF lança, sem injeção', () => {
    expect(() =>
      buildMeetingInviteEmail({ ...base, organizerEmail: 'sdr@empresa.com\r\nX-Injetado: 1' }),
    ).toThrow(/organizador inválido/);
  });

  it('título com CRLF em cancel: subject em uma linha', () => {
    const email = buildMeetingInviteEmail({ ...base, kind: 'cancel', sequence: 1, title: 'Oi\r\nBcc: x@y.com' });
    expect(email.subject).toBe('Cancelada: Oi Bcc: x@y.com');
    expect(email.subject).not.toMatch(/[\r\n]/);
  });

  it('reschedule: METHOD:REQUEST, SEQUENCE≥1, subject Reagendada, dedupe+organizer fora', () => {
    const email = buildMeetingInviteEmail({
      ...base, kind: 'reschedule', sequence: 3,
      attendeeEmails: ['lead@empresa.com', 'lead@empresa.com', base.organizerEmail],
    });
    expect(email.subject).toBe('Reagendada: Demo');
    expect(email.icalEvent.content).toContain('METHOD:REQUEST');
    expect(email.icalEvent.content).toContain('SEQUENCE:3');
    expect(email.icalEvent.content.match(/ATTENDEE/g)).toHaveLength(1);
  });

  it('meetUrl válida em cancel preserva LOCATION e METHOD:CANCEL', () => {
    const email = buildMeetingInviteEmail({ ...base, kind: 'cancel', sequence: 1 });
    expect(email.icalEvent.content).toContain('LOCATION:https://meet.google.com/abc-defg-hij');
    expect(email.icalEvent.content).toContain('METHOD:CANCEL');
  });
});
