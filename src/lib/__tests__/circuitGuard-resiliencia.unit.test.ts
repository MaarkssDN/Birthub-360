import { describe, expect, it } from 'vitest';
import { CircuitGuardRegistry, CircuitOpenError } from '../circuitGuard.js';

describe('CircuitGuard — janela, half-open e config (FIX-SERVICOS-2-20261215)', () => {
  it('falhas fora da janela deslizante não abrem o circuito', () => {
    const guard = new CircuitGuardRegistry([]);
    const t0 = 1_000_000;
    guard.recordFailure('svc', new Error('x'), t0);
    guard.recordFailure('svc', new Error('x'), t0 + 1_000);
    // 61s depois: as duas falhas expiraram (janela default 60s)
    const state = guard.recordFailure('svc', new Error('x'), t0 + 62_000);
    expect(state).toBe('CLOSED');
    expect(guard.getSnapshot(t0 + 62_000).svc.failures).toBe(1);
  });

  it('HALF_OPEN admite um único probe; concorrente recebe CircuitOpenError', async () => {
    const guard = new CircuitGuardRegistry([]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    // abre o circuito
    for (let i = 0; i < 3; i++) {
      await expect(
        guard.execute('svc', async () => {
          throw new Error('down');
        }),
      ).rejects.toThrow('down');
    }
    expect(guard.getState('svc')).toBe('OPEN');
    // força half-open via snapshot com now futuro + execute com nowMs futuro
    const future = Date.now() + 31_000;
    const probe = guard.execute(
      'svc',
      async () => {
        await gate;
        return 'recovered';
      },
      { nowMs: future },
    );
    await expect(
      guard.execute('svc', async () => 'second', { nowMs: future }),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    release();
    await expect(probe).resolves.toBe('recovered');
    expect(guard.getState('svc')).toBe('CLOSED');
  });

  it('config é imutável após a criação da entrada', async () => {
    const guard = new CircuitGuardRegistry([]);
    await guard.execute('svc', async () => 'ok', { failureThreshold: 5, cooldownMs: 1_000 });
    await guard.execute('svc', async () => 'ok', { failureThreshold: 1, cooldownMs: 999_000 });
    const snap = guard.getSnapshot().svc;
    expect(snap.failureThreshold).toBe(5);
    expect(snap.cooldownMs).toBe(1_000);
  });
});
