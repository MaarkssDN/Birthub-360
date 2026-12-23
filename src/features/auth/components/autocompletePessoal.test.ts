import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// WCAG 1.3.5 (Identify Input Purpose): campos que coletam dado da própria
// pessoa que preenche declaram autoComplete com o token da finalidade.
// Lista do levantamento H30 id4140: 19 campos pessoais + 3 organization.
const CASES: Array<[string, Array<[string, string]>]> = [
  [
    'src/features/auth/components/ChangePasswordGate.tsx',
    [
      ['id="change-password-current"', 'current-password'],
      ['id="change-password-new"', 'new-password'],
      ['id="change-password-confirm"', 'new-password'],
    ],
  ],
  [
    'src/features/auth/components/ResetPasswordScreen.tsx',
    [
      ['id="reset-new-password"', 'new-password'],
      ['id="reset-confirm-password"', 'new-password'],
    ],
  ],
  [
    'src/features/calendar/components/PublicBookingPage.tsx',
    [
      ['id="booking-name"', 'name'],
      ['id="booking-email"', 'email'],
      ['id="booking-phone"', 'tel'],
      ['id="booking-company"', 'organization'],
    ],
  ],
  [
    'src/features/landing/luxury/components/Act6PrivatePortal.tsx',
    [
      ['id="portal-name"', 'name'],
      ['id="portal-email"', 'email'],
      ['id="portal-whatsapp"', 'tel'],
      ['id="portal-company"', 'organization'],
    ],
  ],
  [
    'src/features/landing/pages/landing360/Landing360PublicPage.tsx',
    [
      ['id="lead-nome"', 'name'],
      ['id="lead-email"', 'email'],
      ['id="lead-whatsapp"', 'tel'],
    ],
  ],
  ['src/features/settings/components/Settings.tsx', [['id="settings-profile-name"', 'name']]],
  [
    'src/features/voice-hub/pages/Login.tsx',
    [
      ['id={emailId}', 'email'],
      ['id={passwordId}', 'current-password'],
    ],
  ],
  [
    'src/features/voice-hub/pages/Register.tsx',
    [
      ['id={companyNameId}', 'organization'],
      ['id={emailId}', 'email'],
      ['id={passwordId}', 'new-password'],
    ],
  ],
];

describe('autoComplete em campos pessoais (id4140)', () => {
  it.each(CASES)('%s declara o token de cada campo', (file, fields) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    for (const [idAttr, token] of fields) {
      const pattern = new RegExp(
        `${idAttr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\n\\s*autoComplete="${token}"`,
      );
      expect(source, `${file} ${idAttr}`).toMatch(pattern);
    }
  });

  it('cobre 22 campos no total (19 pessoais + 3 organization)', () => {
    const total = CASES.reduce((sum, [, fields]) => sum + fields.length, 0);
    const organization = CASES.flatMap(([, fields]) => fields).filter(
      ([, token]) => token === 'organization',
    ).length;
    expect(total).toBe(22);
    expect(organization).toBe(3);
  });
});
