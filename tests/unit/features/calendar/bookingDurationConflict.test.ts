import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../../src/lib/prisma.js', () => ({ prisma: {} }));
vi.mock('../../../../src/config/env.js', () => ({ env: { SMTP_FROM: 'sdr@birthhub360.com.br' } }));
vi.mock('../../../../src/lib/email/mailer.js', () => ({
  sendEmail: vi.fn(),
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

import { existingActivityDurationMin } from '../../../../src/features/calendar/routes/booking.routes';

describe('existingActivityDurationMin (Nico 57)', () => {
  it('usa a duração gravada do booking (120 bloqueia slot seguinte)', () => {
    expect(existingActivityDurationMin({ observations: 'x\n[booking-duration-min:120]' })).toBe(120);
  });
  it('legado sem marcador mantém 45', () => {
    expect(existingActivityDurationMin({ observations: 'sem marcador' })).toBe(45);
    expect(existingActivityDurationMin({ observations: null })).toBe(45);
  });
  it('marcador fora de 15–120 é ignorado', () => {
    expect(existingActivityDurationMin({ observations: '[booking-duration-min:999]' })).toBe(45);
    expect(existingActivityDurationMin({ observations: '[booking-duration-min:5]' })).toBe(45);
  });
});
