import { describe, expect, it } from 'vitest';
import { createBookingToken, verifyBookingToken } from '../../../../src/features/calendar/booking-token.js';

const SECRET = 'segredo-sintetico-de-teste';
const NOW = new Date('2026-09-10T12:00:00Z');

describe('booking-token (Fatia 3, R7)', () => {
  it('cria e verifica token válido com booking/org/expiração/nonce', () => {
    const token = createBookingToken(
      {
        bookingId: 'act-1',
        organizationId: 'org-1',
        expiresAt: new Date('2026-09-11T12:00:00Z'),
        nonce: 'nonce-1',
      },
      SECRET,
    );
    expect(verifyBookingToken(token, SECRET, NOW)).toEqual({
      bookingId: 'act-1',
      organizationId: 'org-1',
      expiresAt: new Date('2026-09-11T12:00:00Z'),
      nonce: 'nonce-1',
    });
  });

  it('rejeita token adulterado, segredo errado e malformado', () => {
    const token = createBookingToken(
      { bookingId: 'act-1', organizationId: 'org-1', expiresAt: new Date('2026-09-11T12:00:00Z') },
      SECRET,
    );
    const [payload, signature] = token.split('.');
    expect(verifyBookingToken(`${payload}.${signature}x`, SECRET, NOW)).toBeNull();
    expect(verifyBookingToken(token, 'outro-segredo', NOW)).toBeNull();
    expect(verifyBookingToken('sem-ponto', SECRET, NOW)).toBeNull();
    expect(verifyBookingToken('', SECRET, NOW)).toBeNull();
    expect(verifyBookingToken(`${token}.extra`, SECRET, NOW)).toBeNull();
  });

  it('rejeita token expirado', () => {
    const token = createBookingToken(
      { bookingId: 'act-1', organizationId: 'org-1', expiresAt: new Date('2026-09-10T11:00:00Z') },
      SECRET,
    );
    expect(verifyBookingToken(token, SECRET, NOW)).toBeNull();
  });

  it('nonces distintos geram tokens distintos (rotação)', () => {
    const base = {
      bookingId: 'act-1',
      organizationId: 'org-1',
      expiresAt: new Date('2026-09-11T12:00:00Z'),
    };
    expect(createBookingToken({ ...base, nonce: 'a' }, SECRET)).not.toBe(
      createBookingToken({ ...base, nonce: 'b' }, SECRET),
    );
  });
});
