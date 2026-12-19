import { describe, expect, it } from 'vitest';
import { bookingLockKey } from '../../../../src/features/calendar/booking-lock';

describe('bookingLockKey', () => {
  it('determinística por org+host+dia e distinta entre hosts/dias/orgs', () => {
    expect(bookingLockKey('org-1', 'host-1', '2026-12-14')).toBe(
      'booking:org-1:host-1:2026-12-14',
    );
    expect(bookingLockKey('org-1', 'host-2', '2026-12-14')).not.toBe(
      bookingLockKey('org-1', 'host-1', '2026-12-14'),
    );
    expect(bookingLockKey('org-1', 'host-1', '2026-12-15')).not.toBe(
      bookingLockKey('org-1', 'host-1', '2026-12-14'),
    );
    expect(bookingLockKey('org-2', 'host-1', '2026-12-14')).not.toBe(
      bookingLockKey('org-1', 'host-1', '2026-12-14'),
    );
  });
});
