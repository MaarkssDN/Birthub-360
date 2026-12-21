// src/lib/auth/mfa-policy.ts
//
// Política de obrigatoriedade de MFA (lote A1, decisão de Marcelo em
// 2026-12-12): ADMIN/GESTOR com MFA TOTP, implantação faseada por
// AUTH_MFA_ENFORCEMENT=off|grace|required (default off = kill switch).
// O plugin twoFactor do Better Auth cuida de enrollment/desafio/backup;
// esta política só decide allow/warn/block para um usuário já autenticado.

export type MfaEnforcement = 'off' | 'grace' | 'required';
export type MfaDecision = 'allow' | 'warn' | 'block';

export const MFA_REQUIRED_ROLES = ['ADMIN', 'GESTOR'] as const;

export function parseMfaEnforcement(value: string | undefined): MfaEnforcement {
  return value === 'grace' || value === 'required' ? value : 'off';
}

export function currentMfaEnforcement(): MfaEnforcement {
  return parseMfaEnforcement(process.env.AUTH_MFA_ENFORCEMENT);
}

export function mfaDecision(
  user: { role: string; twoFactorEnabled: boolean },
  enforcement: MfaEnforcement,
): MfaDecision {
  if (enforcement === 'off' || user.twoFactorEnabled) return 'allow';
  if (!(MFA_REQUIRED_ROLES as readonly string[]).includes(user.role)) return 'allow';
  return enforcement === 'required' ? 'block' : 'warn';
}
