import { describe, expect, it } from 'vitest';
import {
  issueBookingManageToken,
  verifyBookingManageToken,
} from '../../../../src/features/calendar/booking-manage-token';

const SECRET = 'segredo-sintetico-de-teste';
const START = new Date('2026-12-14T13:00:00Z');
const BEFORE = new Date('2026-12-13T12:00:00Z');

describe('booking manage token (cancelar/reagendar)', () => {
  it('emite e verifica sem PII no payload', () => {
    const issued = issueBookingManageToken('activity-1', START, SECRET);
    expect(issued?.expiresAt).toBe(START.toISOString());
    expect(verifyBookingManageToken(issued!.token, SECRET, BEFORE)).toEqual({
      activityId: 'activity-1',
    });
    const payload = Buffer.from(issued!.token.split('.')[0], 'base64url').toString('utf8');
    expect(payload).not.toContain('@');
  });

  it('rejeita token adulterado, segredo errado e expirado', () => {
    const issued = issueBookingManageToken('activity-1', START, SECRET)!;
    const tampered = `${Buffer.from(JSON.stringify({ activityId: 'outra', exp: 9999999999 })).toString('base64url')}.${issued.token.split('.')[1]}`;
    expect(verifyBookingManageToken(tampered, SECRET, BEFORE)).toBeNull();
    expect(verifyBookingManageToken(issued.token, 'outro-segredo', BEFORE)).toBeNull();
    expect(verifyBookingManageToken(issued.token, SECRET, START)).toBeNull();
  });

  it('sem segredo configurado não emite nem verifica', () => {
    expect(issueBookingManageToken('activity-1', START, undefined)).toBeNull();
    expect(verifyBookingManageToken('a.b', undefined, BEFORE)).toBeNull();
  });
});
