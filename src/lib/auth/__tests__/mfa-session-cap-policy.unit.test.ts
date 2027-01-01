/**
 * ITEM-11-20261219 (Nera 96) — MFA ADMIN/GESTOR + teto absoluto:
 * preparação atrás de flag desligada (decisão Marcelo 19/12/2026 11:31
 * BRT, "preparar e testar antes de ativar"). Testes sintéticos da política
 * pura: flag desligada preserva o comportamento vigente para todos os
 * papéis e idades; flag ligada (config injetada, nunca a vigente) exige
 * MFA só de ADMIN/GESTOR e expira sessão no teto absoluto.
 */
import { describe, expect, it } from 'vitest';

import type { Role } from '../authorization.js';
import {
  MFA_ENABLED,
  MFA_REQUIRED_ROLES,
  MFA_SESSION_CAP_CONFIG,
  SESSION_ABSOLUTE_CAP_ENABLED,
  SESSION_ABSOLUTE_CAP_SECONDS,
  isMfaRequired,
  isSessionPastAbsoluteCap,
  type MfaSessionCapConfig,
} from '../mfa-session-cap-policy.js';

const ALL_ROLES: Role[] = ['ADMIN', 'GESTOR', 'CLOSER', 'SDR', 'VISUALIZADOR'];
const NOW = new Date('2026-12-19T12:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const ENABLED: MfaSessionCapConfig = {
  mfaEnabled: true,
  sessionAbsoluteCapEnabled: true,
  sessionAbsoluteCapSeconds: SESSION_ABSOLUTE_CAP_SECONDS,
};

describe('mfa-session-cap-policy — preparação item 11', () => {
  it('flags vigentes desligadas: ativação não autorizada nesta frente', () => {
    expect(MFA_ENABLED).toBe(false);
    expect(SESSION_ABSOLUTE_CAP_ENABLED).toBe(false);
    expect(MFA_SESSION_CAP_CONFIG.mfaEnabled).toBe(false);
    expect(MFA_SESSION_CAP_CONFIG.sessionAbsoluteCapEnabled).toBe(false);
  });

  it('papéis obrigados a MFA são só ADMIN e GESTOR', () => {
    expect([...MFA_REQUIRED_ROLES]).toEqual(['ADMIN', 'GESTOR']);
  });

  it('teto absoluto proposto é 30 dias (proposta não ativada)', () => {
    expect(SESSION_ABSOLUTE_CAP_SECONDS).toBe(30 * 24 * 60 * 60);
  });

  it('flag desligada: MFA não exigido de nenhum papel', () => {
    for (const role of ALL_ROLES) {
      expect(isMfaRequired(role)).toBe(false);
    }
  });

  it('flag ligada: MFA exigido só de ADMIN/GESTOR', () => {
    expect(isMfaRequired('ADMIN', ENABLED)).toBe(true);
    expect(isMfaRequired('GESTOR', ENABLED)).toBe(true);
    expect(isMfaRequired('CLOSER', ENABLED)).toBe(false);
    expect(isMfaRequired('SDR', ENABLED)).toBe(false);
    expect(isMfaRequired('VISUALIZADOR', ENABLED)).toBe(false);
  });

  it('flag desligada: sessão antiga não expira por teto', () => {
    const created = new Date(NOW.getTime() - 365 * DAY_MS);
    expect(isSessionPastAbsoluteCap(created, NOW)).toBe(false);
  });

  it('flag ligada: dentro do teto não expira, no teto e além expira', () => {
    const inside = new Date(NOW.getTime() - 29 * DAY_MS);
    const atCap = new Date(NOW.getTime() - 30 * DAY_MS);
    const past = new Date(NOW.getTime() - 31 * DAY_MS);
    expect(isSessionPastAbsoluteCap(inside, NOW, ENABLED)).toBe(false);
    expect(isSessionPastAbsoluteCap(atCap, NOW, ENABLED)).toBe(true);
    expect(isSessionPastAbsoluteCap(past, NOW, ENABLED)).toBe(true);
  });

  it('flag ligada: teto configurável menor expira antes', () => {
    const config: MfaSessionCapConfig = {
      ...ENABLED,
      sessionAbsoluteCapSeconds: 60 * 60 * 24, // 1 dia
    };
    const created = new Date(NOW.getTime() - 2 * DAY_MS);
    expect(isSessionPastAbsoluteCap(created, NOW, config)).toBe(true);
    expect(isSessionPastAbsoluteCap(created, NOW, ENABLED)).toBe(false);
  });

  it('flag ligada: data futura ou inválida não expira por teto', () => {
    const future = new Date(NOW.getTime() + DAY_MS);
    expect(isSessionPastAbsoluteCap(future, NOW, ENABLED)).toBe(false);
    expect(isSessionPastAbsoluteCap(new Date(NaN), NOW, ENABLED)).toBe(false);
  });
});
