import { describe, expect, it } from 'vitest';
import { consumeToken } from '../../../../src/features/calendar/booking-rate-limit.js';

const CONFIG = { capacity: 3, refillPerSecond: 1 };

describe('booking-rate-limit (R7)', () => {
  it('permite até a capacidade e bloqueia o excedente com retryAfter', () => {
    let state = null as Parameters<typeof consumeToken>[0];
    for (let i = 0; i < 3; i++) {
      const decision = consumeToken(state, CONFIG, 0);
      expect(decision.allowed).toBe(true);
      state = decision.state;
    }
    const blocked = consumeToken(state, CONFIG, 0);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);
  });

  it('recarrega com o tempo, sem passar da capacidade', () => {
    const drained = { tokens: 0, updatedAtMs: 0 };
    expect(consumeToken(drained, CONFIG, 2000).state.tokens).toBe(1);
    expect(consumeToken(drained, CONFIG, 60_000).state.tokens).toBe(2);
  });

  it('relógio para trás não gera token', () => {
    const decision = consumeToken({ tokens: 0, updatedAtMs: 10_000 }, CONFIG, 0);
    expect(decision.allowed).toBe(false);
  });
});
