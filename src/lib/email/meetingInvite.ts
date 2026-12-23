import { BRAND } from '../../config/brand.js';

/**
 * Convite de reunião (ICS + e-mail HTML) — só o caminho de CRIAÇÃO existe hoje porque nenhum dos
 * dois pontos reais que chamam isto (`schedule-meeting` da Cadência e o agendamento público em
 * `booking.routes.ts`) tem fluxo de reagendamento/cancelamento; adicionar `kind: 'reschedule' |
 * 'cancel'` aqui seria construir para um caller que ainda não existe.
 *
 * Achado real (porta pro app principal do protótipo standalone `ATLAS_MEETING_HUB`, que já resolveu
 * isso): sem `METHOD:REQUEST` e um `UID` estável, a maioria dos clientes de e-mail mostra o `.ics`
 * como anexo solto em vez de oferecer "Adicionar ao calendário" — por isso o ICS é montado à mão
 * (RFC 5545: `fold` quebra linhas em 75 octets, `esc` escapa vírgula/ponto-e-vírgula/quebra de
 * linha), não só um texto livre passado pro nodemailer.
 */

function htmlEscape(value: string): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

function icsEscape(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function icsStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z/, 'Z');
}

/** Quebra uma linha ICS em continuações de até 75 octets, como exige a RFC 5545. */
function foldLine(line: string): string {
  let result = '';
  let part = '';
  for (const char of line) {
    if (Buffer.byteLength(part + char) > 73) {
      result += `${part}\r\n`;
      part = ' ';
    }
    part += char;
  }
  return result + part;
}

export interface MeetingInviteInput {
  /** UID estável do evento — usa o `iCalUID` real do Google quando disponível (garante que o
   * cliente de e-mail reconhece o mesmo evento que já está no Google Calendar do organizador). */
  uid: string;
  title: string;
  /** Texto livre (observações/contexto da reunião) — aparece no corpo do e-mail e na DESCRIPTION do ICS. */
  notes: string;
  start: Date;
  end: Date;
  /** Fuso IANA para a data legível no e-mail (ex.: `America/Sao_Paulo`). O ICS em si usa UTC. */
  timeZone: string;
  organizerEmail: string;
  /** Destinatários do convite (participantes) — nunca inclui o organizador. */
  attendeeEmails: string[];
  /** Link do Google Meet, quando a videochamada foi criada com sucesso. */
  meetUrl: string | null;
  /** FIX-CALENDARIO-REUNIOES-5: cancel/reschedule reusam o mesmo UID com SEQUENCE maior —
   * sem isto o cliente de e-mail ignorava a atualização e mantinha a reunião antiga. */
  kind?: 'request' | 'reschedule' | 'cancel';
  sequence?: number;
}

const EMAIL_RE = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/;

function validateInvite(input: MeetingInviteInput): {
  kind: 'request' | 'reschedule' | 'cancel';
  sequence: number;
  attendees: string[];
  meetUrl: string | null;
} {
  if (!input.uid?.trim() || !input.title?.trim()) {
    throw new Error('Convite de reunião exige uid e título.');
  }
  if (
    !(input.start instanceof Date) ||
    !(input.end instanceof Date) ||
    Number.isNaN(input.start.getTime()) ||
    Number.isNaN(input.end.getTime()) ||
    input.end <= input.start
  ) {
    throw new Error('Convite de reunião com intervalo inválido (fim deve ser após o início).');
  }
  if (!EMAIL_RE.test(input.organizerEmail?.trim() ?? '')) {
    throw new Error('Convite de reunião com e-mail de organizador inválido.');
  }
  const attendees = [
    ...new Set(
      (input.attendeeEmails ?? [])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e && e !== input.organizerEmail.trim().toLowerCase()),
    ),
  ];
  if (attendees.some((e) => !EMAIL_RE.test(e))) {
    throw new Error('Convite de reunião com e-mail de participante inválido.');
  }
  const kind = input.kind ?? 'request';
  const sequence = input.sequence ?? (kind === 'request' ? 0 : 1);
  if (!Number.isInteger(sequence) || sequence < 0 || (kind !== 'request' && sequence < 1)) {
    throw new Error('SEQUENCE do convite inválida para o tipo de atualização.');
  }
  let meetUrl: string | null = null;
  if (input.meetUrl) {
    try {
      const url = new URL(input.meetUrl);
      if (url.protocol === 'https:' && url.hostname === 'meet.google.com') {
        meetUrl = input.meetUrl;
      }
    } catch {
      meetUrl = null;
    }
  }
  return { kind, sequence, attendees, meetUrl };
}

function buildIcs(
  input: MeetingInviteInput,
  validated: ReturnType<typeof validateInvite>,
): string {
  const { kind, sequence, attendees, meetUrl } = validated;
/** Só http(s) vira link clicável/LOCATION — `javascript:`/`data:` nunca entram no e-mail. */
function safeMeetUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
function buildIcs(input: MeetingInviteInput, meetUrl: string | null): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Birth Hub 360//Central de Inteligencia Comercial//PT-BR',
    'CALSCALE:GREGORIAN',
    `METHOD:${kind === 'cancel' ? 'CANCEL' : 'REQUEST'}`,
    'BEGIN:VEVENT',
    `UID:${icsEscape(input.uid)}`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(input.start)}`,
    `DTEND:${icsStamp(input.end)}`,
    `SUMMARY:${icsEscape(input.title)}`,
    `DESCRIPTION:${icsEscape(`${input.notes}\n${meetUrl || ''}`.trim())}`,
    `LOCATION:${icsEscape(meetUrl || 'Google Meet')}`,
    `ORGANIZER:mailto:${input.organizerEmail.trim().toLowerCase()}`,
    ...attendees.map(
      (email) => `ATTENDEE;RSVP=TRUE;ROLE=REQ-PARTICIPANT:mailto:${email}`,
    ),
    `STATUS:${kind === 'cancel' ? 'CANCELLED' : 'CONFIRMED'}`,
    ...(EMAIL_RE.test(input.organizerEmail?.trim() ?? '')
      ? [`ORGANIZER:mailto:${input.organizerEmail.trim()}`]
      : []),
    ...input.attendeeEmails
      .map((email) => email?.trim() ?? '')
      .filter((email) => EMAIL_RE.test(email))
      .map((email) => `ATTENDEE;RSVP=TRUE;ROLE=REQ-PARTICIPANT:mailto:${email}`),
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

export interface MeetingInviteEmail {
  subject: string;
  text: string;
  html: string;
  icalEvent: { filename: string; method: 'REQUEST' | 'CANCEL'; content: string };
}

/** Monta o convite completo (assunto, texto, HTML com logo/paleta Birth Hub 360, e o anexo .ics) para um
 * destinatário do agendamento — chame uma vez por destinatário (organizador nunca é destinatário). */
export function buildMeetingInviteEmail(input: MeetingInviteInput): MeetingInviteEmail {
  const validated = validateInvite(input);
  const formattedTime = new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: input.timeZone,
  }).format(input.start);

  const meetLine = validated.meetUrl
    ? `Google Meet: ${validated.meetUrl}`
  const meetUrl = safeMeetUrl(input.meetUrl);
  const meetLine = meetUrl
    ? `Google Meet: ${meetUrl}`
    : 'Link do Google Meet será enviado em breve.';
  // Assunto é cabeçalho: título com CRLF derrubaria o envio (mailer rejeita).
  const subjectTitle = input.title.replace(/[\r\n]+/g, ' ').trim();

  const subjectTitle = input.title.replace(/[\r\n]+/g, ' ').trim();
  return {
    subject:
      validated.kind === 'cancel'
        ? `Cancelada: ${subjectTitle}`
        : validated.kind === 'reschedule'
          ? `Reagendada: ${subjectTitle}`
          : `Convite: ${subjectTitle}`,
    subject: `Convite: ${subjectTitle}`,
    text: [
      `Convite de reunião: ${input.title}`,
      `${formattedTime} (${input.timeZone})`,
      input.notes,
      meetLine,
    ]
      .filter(Boolean)
      .join('\n'),
    html: `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f1ea;font-family:system-ui,sans-serif;color:#333333"><div style="max-width:560px;margin:0 auto;padding:32px 24px"><div style="background:#ffffff;border-radius:8px;padding:28px"><p style="margin:0 0 16px;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:${BRAND.colors.brand}">Convite de reunião</p><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${htmlEscape(input.title)}</h1><p style="margin:0 0 4px;font-weight:700">${htmlEscape(formattedTime)}</p><p style="margin:0 0 20px;color:#666666">${htmlEscape(input.timeZone)}</p>${input.notes ? `<p style="margin:0 0 20px;white-space:pre-line">${htmlEscape(input.notes)}</p>` : ''}${
      validated.meetUrl
        ? `<p style="margin:0"><a href="${htmlEscape(validated.meetUrl)}" style="display:inline-block;background:${BRAND.colors.brand};color:${BRAND.colors.obsidian};font-weight:700;text-decoration:none;padding:12px 20px;border-radius:6px">Acessar Google Meet</a></p>`
      meetUrl
        ? `<p style="margin:0"><a href="${htmlEscape(meetUrl)}" style="display:inline-block;background:${BRAND.colors.brand};color:${BRAND.colors.obsidian};font-weight:700;text-decoration:none;padding:12px 20px;border-radius:6px">Acessar Google Meet</a></p>`
        : `<p style="margin:0;color:#666666">${htmlEscape(meetLine)}</p>`
    }<hr style="margin:28px 0 16px;border:none;border-top:1px solid #eeeeee"><p style="margin:0;font-size:12px;color:#999999">Birth Hub 360º · Central de Comando Inteligente</p></div></div></body></html>`,
    icalEvent: {
      filename: 'convite.ics',
      method: validated.kind === 'cancel' ? 'CANCEL' : 'REQUEST',
      content: buildIcs(input, validated),
      method: 'REQUEST',
      content: buildIcs(input, meetUrl),
    },
  };
}
