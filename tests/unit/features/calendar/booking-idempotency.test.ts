import { describe, expect, it } from 'vitest';
import {
  bookingPayloadFingerprint,
  decideIdempotency,
  idempotencyScope,
  isValidIdempotencyKey,
} from '../../../../src/features/calendar/booking-idempotency.js';

describe('booking-idempotency (R7)', () => {
  it('valida formato da chave', () => {
    expect(isValidIdempotencyKey('abcDEF123_-xyz7890')).toBe(true);
    expect(isValidIdempotencyKey('curta')).toBe(false);
    expect(isValidIdempotencyKey('tem espaço aqui dentro')).toBe(false);
    expect(isValidIdempotencyKey(undefined)).toBe(false);
  });

  it('escopo separa org/link e é estável', () => {
    const a = idempotencyScope('org-1', 'reuniao', 'chave-1234567890ab');
    expect(a).toBe(idempotencyScope('org-1', 'reuniao', 'chave-1234567890ab'));
    expect(a).not.toBe(idempotencyScope('org-2', 'reuniao', 'chave-1234567890ab'));
    expect(a).not.toContain('chave-1234567890ab');
  });

  it('fingerprint normaliza e-mail/nome e muda com o horário', () => {
    const base = { date: '2026-12-14', time: '10:00', email: 'Lead@Empresa.com', name: ' Ana ' };
    expect(bookingPayloadFingerprint(base)).toBe(
      bookingPayloadFingerprint({ ...base, email: 'lead@empresa.com', name: 'ana' }),
    );
    expect(bookingPayloadFingerprint(base)).not.toBe(
      bookingPayloadFingerprint({ ...base, time: '11:00' }),
    );
  });

  it('decide proceed/replay/conflict', () => {
    expect(decideIdempotency(null, 'fp')).toBe('proceed');
    expect(decideIdempotency('fp', 'fp')).toBe('replay');
    expect(decideIdempotency('fp', 'outro')).toBe('conflict');
  });
});
