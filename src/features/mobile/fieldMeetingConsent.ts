/**
 * Contrato compartilhado (cliente mobile + servidor) do consentimento e dos
 * limites da gravação de reunião de campo. Módulo puro, sem imports de
 * browser/servidor, para poder ser usado dos dois lados sem arrastar o
 * cliente HTTP para o bundle do servidor.
 */

export const FIELD_MEETING_CONSENT_METHODS = ['FIELD_VERBAL_CONSENT'] as const;
export type FieldMeetingConsentMethod = (typeof FIELD_MEETING_CONSENT_METHODS)[number];

export const FIELD_MEETING_CONSENT_TEXT_VERSIONS = ['v1.0'] as const;
export type FieldMeetingConsentTextVersion = (typeof FIELD_MEETING_CONSENT_TEXT_VERSIONS)[number];

export const FIELD_MEETING_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
] as const;
export type FieldMeetingAudioMimeType = (typeof FIELD_MEETING_AUDIO_MIME_TYPES)[number];

/** Teto do áudio de campo: base64 em JSON + fila offline cifrada no aparelho. */
export const MAX_FIELD_MEETING_AUDIO_BYTES = 50 * 1024 * 1024;
export const MAX_FIELD_MEETING_DURATION_MS = 4 * 60 * 60 * 1000;
/** Abaixo disso é toque acidental, não reunião: não enfileira nem sincroniza. */
export const MIN_FIELD_MEETING_DURATION_MS = 1000;
/** Tetos de texto: nota/título sem limite incham fila cifrada e segmento. */
export const MAX_FIELD_MEETING_TITLE_CHARS = 200;
export const MAX_FIELD_MEETING_NOTES_CHARS = 5000;

export function isFieldMeetingConsentMethod(value: unknown): value is FieldMeetingConsentMethod {
  return (
    typeof value === 'string' &&
    (FIELD_MEETING_CONSENT_METHODS as readonly string[]).includes(value)
  );
}

export function isFieldMeetingConsentTextVersion(
  value: unknown,
): value is FieldMeetingConsentTextVersion {
  return (
    typeof value === 'string' &&
    (FIELD_MEETING_CONSENT_TEXT_VERSIONS as readonly string[]).includes(value)
  );
}

/** Normaliza `audio/webm;codecs=opus` → `audio/webm`; fora da allowlist → null. */
export function normalizeFieldMeetingAudioMimeType(
  value: unknown,
): FieldMeetingAudioMimeType | null {
  if (typeof value !== 'string') return null;
  const base = value.split(';')[0]?.trim().toLowerCase();
  return (FIELD_MEETING_AUDIO_MIME_TYPES as readonly string[]).includes(base)
    ? (base as FieldMeetingAudioMimeType)
    : null;
}

export function fieldMeetingAudioExtension(mimeType: FieldMeetingAudioMimeType): string {
  switch (mimeType) {
    case 'audio/mp4':
      return 'm4a';
    case 'audio/ogg':
      return 'ogg';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    default:
      return 'webm';
  }
}

/** Parse estrito de timestamp ISO; inválido/ausente → null. */
export function parseFieldMeetingTimestamp(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Participantes identificados no consentimento: 1–20 nomes, 2–120 chars. */
export function normalizeFieldMeetingParticipantNames(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) return null;
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const name = item.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 120) return null;
    if (!names.includes(name)) names.push(name);
  }
  return names.length > 0 ? names : null;
}
