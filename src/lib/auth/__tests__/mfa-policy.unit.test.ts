import { describe, expect, it } from 'vitest';
import { mfaDecision, parseMfaEnforcement } from '../mfa-policy.js';

// Lote A1: MFA obrigatório ADMIN/GESTOR faseado (off → grace → required).
describe('mfa-policy (A1)', () => {
  it('parseia enforcement com default seguro off', () => {
    expect(parseMfaEnforcement(undefined)).toBe('off');
    expect(parseMfaEnforcement('grace')).toBe('grace');
    expect(parseMfaEnforcement('required')).toBe('required');
    expect(parseMfaEnforcement('qualquer')).toBe('off');
  });

  it('off nunca bloqueia', () => {
    expect(mfaDecision({ role: 'ADMIN', twoFactorEnabled: false }, 'off')).toBe('allow');
  });

  it('grace avisa papel privilegiado sem MFA, sem bloquear', () => {
    expect(mfaDecision({ role: 'GESTOR', twoFactorEnabled: false }, 'grace')).toBe('warn');
    expect(mfaDecision({ role: 'SDR', twoFactorEnabled: false }, 'grace')).toBe('allow');
  });

  it('required bloqueia ADMIN/GESTOR sem MFA e libera com MFA', () => {
    expect(mfaDecision({ role: 'ADMIN', twoFactorEnabled: false }, 'required')).toBe('block');
    expect(mfaDecision({ role: 'ADMIN', twoFactorEnabled: true }, 'required')).toBe('allow');
    expect(mfaDecision({ role: 'VISUALIZADOR', twoFactorEnabled: false }, 'required')).toBe(
      'allow',
    );
  });
});
