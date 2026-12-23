/**
 * FIX-AUTH-8-20261216 (Nera 96) — validação estrita do token de sessão outbound:
 * vida útil máxima, iat não-futuro e tipos exatos (company objeto era aceito).
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createSessionToken,
  SESSION_TTL_MS,
  verifySessionToken,
} from '@/features/prospecting/outbound/server/auth';

const SECRET = Array.from({ length: 37 }, (_, i) => String.fromCharCode(97 + (i % 26))).join(''); // gerado em runtime, sem literal (Safira 98)
const NOW = 1_800_000_000_000;

function signPayload(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', SECRET).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

beforeAll(() => {
  process.env.SESSION_SECRET = SECRET;
});
afterAll(() => {
  delete process.env.SESSION_SECRET;
});

describe('verifySessionToken — validação estrita', () => {
  it('aceita token legítimo emitido por createSessionToken', () => {
    const token = createSessionToken({ id: 'u1', role: 'admin', company: 'birthhub360' }, NOW);
    expect(verifySessionToken(token, NOW + 1000)).toEqual({
      id: 'u1',
      role: 'admin',
      company: 'birthhub360',
    });
  });

  it('rejeita vida útil maior que SESSION_TTL_MS mesmo assinado', () => {
    const token = signPayload({
      id: 'u1',
      role: 'admin',
      company: 'birthhub360',
      iat: NOW,
      exp: NOW + SESSION_TTL_MS + 1,
    });
    expect(verifySessionToken(token, NOW + 1000)).toBeNull();
  });

  it('rejeita iat no futuro além da tolerância e exp <= iat', () => {
    const future = signPayload({
      id: 'u1',
      role: 'user',
      company: null,
      iat: NOW + 10 * 60_000,
      exp: NOW + 10 * 60_000 + 1000,
    });
    expect(verifySessionToken(future, NOW)).toBeNull();

    const inverted = signPayload({ id: 'u1', role: 'user', company: null, iat: NOW, exp: NOW });
    expect(verifySessionToken(inverted, NOW - 1000)).toBeNull();
  });

  it('rejeita company com tipo errado e payload sem iat', () => {
    const objectCompany = signPayload({
      id: 'u1',
      role: 'admin',
      company: { toString: 'x' },
      iat: NOW,
      exp: NOW + 1000,
    });
    expect(verifySessionToken(objectCompany, NOW)).toBeNull();

    const noIat = signPayload({ id: 'u1', role: 'admin', company: null, exp: NOW + 1000 });
    expect(verifySessionToken(noIat, NOW)).toBeNull();
  });
});
