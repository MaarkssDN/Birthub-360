import { describe, expect, it } from 'vitest';
import {
  BiometricGate,
  createUnavailableBiometricPort,
  shouldHideSensitiveScreen,
  shouldRequireUnlockOnResume,
  type BiometricAuthResult,
  type BiometricAuthenticatorPort,
  type BiometricAvailability,
} from '../../../src/mobile/security/biometricGate.js';
import { InMemorySecureBackend } from '../../../src/mobile/security/storage.js';

const USER = { userId: 'user-1', tenantId: 'tenant-1' };

function fakePort(
  results: BiometricAuthResult[],
  availability: BiometricAvailability = { available: true, biometryType: 'face' },
): BiometricAuthenticatorPort {
  const queue = [...results];
  return {
    async isAvailable() {
      return availability;
    },
    async authenticate() {
      return queue.shift() ?? { success: true };
    },
  };
}

describe('Gate biométrico mobile (N79 — Agente 88 Sasha)', () => {
  it('cadastra após senha recente + prova, e desbloqueia o mesmo dono', async () => {
    let now = 1_000_000;
    const gate = new BiometricGate(fakePort([{ success: true }, { success: true }]), new InMemorySecureBackend(), {}, () => now);
    expect(await gate.enroll({ ...USER, passwordAuthenticatedAt: now })).toEqual({ status: 'cadastrado' });
    now += 60_000;
    expect(await gate.unlock(USER)).toEqual({ status: 'desbloqueado' });
  });

  it('recusa cadastro sem senha recente ou sem biometria disponível', async () => {
    const now = 1_000_000;
    const gate = new BiometricGate(fakePort([]), new InMemorySecureBackend(), {}, () => now);
    expect(await gate.enroll({ ...USER, passwordAuthenticatedAt: now - 10 * 60_000 })).toEqual({
      status: 'recusado',
      motivo: 'senha-nao-recente',
    });
    const semPlugin = new BiometricGate(createUnavailableBiometricPort(), new InMemorySecureBackend(), {}, () => now);
    expect(await semPlugin.enroll({ ...USER, passwordAuthenticatedAt: now })).toEqual({
      status: 'recusado',
      motivo: 'indisponivel',
    });
    expect(await semPlugin.unlock(USER)).toMatchObject({ status: 'senha-necessaria', fallbackSenha: true });
  });

  it('biometria de outro usuário/tenant não abre: apaga cadastro e pede senha', async () => {
    const now = 1_000_000;
    const gate = new BiometricGate(fakePort([{ success: true }]), new InMemorySecureBackend(), {}, () => now);
    await gate.enroll({ ...USER, passwordAuthenticatedAt: now });
    expect(await gate.unlock({ userId: 'user-2', tenantId: 'tenant-1' })).toMatchObject({
      status: 'senha-necessaria',
      motivo: 'outro-usuario-ou-tenant',
    });
    expect(await gate.isEnrolledFor(USER.userId, USER.tenantId)).toBe(false);
  });

  it('falhas bloqueiam temporariamente; cancelamento não conta; senha renova', async () => {
    let now = 1_000_000;
    const gate = new BiometricGate(
      fakePort([
        { success: true },
        { success: false, errorCode: 'user-cancel' },
        { success: false, errorCode: 'auth-failed' },
        { success: false, errorCode: 'auth-failed' },
        { success: false, errorCode: 'auth-failed' },
      ]),
      new InMemorySecureBackend(),
      {},
      () => now,
    );
    await gate.enroll({ ...USER, passwordAuthenticatedAt: now });
    expect(await gate.unlock(USER)).toMatchObject({ status: 'cancelado' });
    expect(await gate.unlock(USER)).toMatchObject({ status: 'falha', tentativasRestantes: 2 });
    expect(await gate.unlock(USER)).toMatchObject({ status: 'falha', tentativasRestantes: 1 });
    expect(await gate.unlock(USER)).toMatchObject({ status: 'bloqueado-temporariamente', fallbackSenha: true });
    expect(await gate.unlock(USER)).toMatchObject({ status: 'bloqueado-temporariamente' });
    await gate.markPasswordAuthenticated(USER.userId, USER.tenantId);
    now += 1;
    expect(await gate.unlock(USER)).toEqual({ status: 'desbloqueado' });
  });

  it('biometria alterada e expiração invalidam o cadastro', async () => {
    let now = 1_000_000;
    const backend = new InMemorySecureBackend();
    const gate = new BiometricGate(
      fakePort([{ success: true }, { success: false, errorCode: 'biometria-alterada' }]),
      backend,
      {},
      () => now,
    );
    await gate.enroll({ ...USER, passwordAuthenticatedAt: now });
    expect(await gate.unlock(USER)).toMatchObject({ status: 'senha-necessaria', motivo: 'biometria-alterada' });
    expect(await gate.isEnrolledFor(USER.userId, USER.tenantId)).toBe(false);

    const gate2 = new BiometricGate(fakePort([{ success: true }]), backend, {}, () => now);
    await gate2.enroll({ ...USER, passwordAuthenticatedAt: now });
    now += 8 * 24 * 60 * 60 * 1000;
    expect(await gate2.unlock(USER)).toMatchObject({ status: 'senha-necessaria', motivo: 'cadastro-expirado' });
  });

  it('logout/troca de senha (disable) apaga; background além da carência relocka', async () => {
    const now = 1_000_000;
    const gate = new BiometricGate(fakePort([{ success: true }]), new InMemorySecureBackend(), {}, () => now);
    await gate.enroll({ ...USER, passwordAuthenticatedAt: now });
    await gate.disable();
    expect(await gate.unlock(USER)).toMatchObject({ status: 'senha-necessaria', motivo: 'nao-cadastrado' });
    expect(shouldRequireUnlockOnResume({ backgroundedAt: now, resumedAt: now + 10_000 })).toBe(false);
    expect(shouldRequireUnlockOnResume({ backgroundedAt: now, resumedAt: now + 60_000 })).toBe(true);
    expect(shouldHideSensitiveScreen('background')).toBe(true);
    expect(shouldHideSensitiveScreen('active')).toBe(false);
  });
});
