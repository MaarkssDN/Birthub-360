import { describe, expect, it } from 'vitest';
import { planCorrection } from '../correction.js';
import {
  assessSla,
  assertTransition,
  canTransition,
  dsrDeadline,
  isVerificationExpired,
} from '../lifecycle.js';
import { toPublicDsrStatus } from '../public-status.js';

const T0 = new Date('2027-01-02T12:00:00.000Z');
const days = (n: number) => new Date(T0.getTime() + n * 24 * 60 * 60 * 1000);

describe('planCorrection (art. 18, III)', () => {
  it('campo descritivo é auto-aplicável e normalizado', () => {
    const plan = planCorrection({
      changes: [{ field: 'displayName', newValue: '  Ana   Souza ' }],
    });
    expect(plan).toMatchObject({ ok: true, fullyAutoApplicable: true });
    if (plan.ok) expect(plan.changes[0].newValue).toBe('Ana Souza');
  });

  it('e-mail/telefone exigem revisão manual + reverificação', () => {
    const plan = planCorrection({
      changes: [
        { field: 'email', newValue: 'ANA@Exemplo.com' },
        { field: 'phone', newValue: '+55 (16) 99999-0000' },
      ],
    });
    expect(plan).toMatchObject({
      ok: true,
      fullyAutoApplicable: false,
      requiresReverification: true,
    });
    if (plan.ok) {
      expect(plan.changes[0]).toMatchObject({
        newValue: 'ana@exemplo.com',
        disposition: 'MANUAL_REVIEW',
      });
      expect(plan.changes[1].newValue).toBe('+5516999990000');
    }
  });

  it('campo sensível/fora da allowlist rejeita tudo (fail-closed), sem ecoar valor', () => {
    const plan = planCorrection({
      changes: [
        { field: 'displayName', newValue: 'Ana' },
        { field: 'tenantId', newValue: 'outro-tenant' },
      ],
    });
    expect(plan.ok).toBe(false);
    if (!plan.ok) {
      expect(plan.errors.join(' ')).toContain('tenantId');
      expect(plan.errors.join(' ')).not.toContain('outro-tenant');
    }
  });

  it('vazio, duplicado e valor inválido são recusados', () => {
    expect(planCorrection({ changes: [] }).ok).toBe(false);
    expect(
      planCorrection({
        changes: [
          { field: 'jobTitle', newValue: 'Gerente' },
          { field: 'jobTitle', newValue: 'Diretora' },
        ],
      }).ok,
    ).toBe(false);
    expect(
      planCorrection({ changes: [{ field: 'email', newValue: 'sem-arroba' }] }).ok,
    ).toBe(false);
    expect(
      planCorrection({ changes: [{ field: 'phone', newValue: '123' }] }).ok,
    ).toBe(false);
  });
});

describe('lifecycle + SLA art. 19', () => {
  it('transições válidas; terminal não reabre; salto inválido recusado', () => {
    expect(canTransition('PENDING_VERIFICATION', 'VERIFIED')).toBe(true);
    expect(canTransition('VERIFIED', 'IN_PROGRESS')).toBe(true);
    expect(canTransition('IN_PROGRESS', 'COMPLETED')).toBe(true);
    expect(canTransition('COMPLETED', 'IN_PROGRESS')).toBe(false);
    expect(canTransition('PENDING_VERIFICATION', 'COMPLETED')).toBe(false);
    expect(assertTransition('REJECTED', 'VERIFIED').ok).toBe(false);
  });

  it('prazo = solicitação + 15 dias; níveis ON_TRACK/DUE_SOON/OVERDUE/CLOSED', () => {
    expect(dsrDeadline(T0).toISOString()).toBe('2027-01-17T12:00:00.000Z');
    expect(assessSla({ status: 'VERIFIED', requestedAt: T0, now: days(1) }).level).toBe(
      'ON_TRACK',
    );
    expect(assessSla({ status: 'IN_PROGRESS', requestedAt: T0, now: days(13) }).level).toBe(
      'DUE_SOON',
    );
    const overdue = assessSla({ status: 'IN_PROGRESS', requestedAt: T0, now: days(16) });
    expect(overdue.level).toBe('OVERDUE');
    expect(overdue.daysRemaining).toBeLessThan(0);
    expect(assessSla({ status: 'COMPLETED', requestedAt: T0, now: days(30) }).level).toBe(
      'CLOSED',
    );
  });

  it('token de verificação expira após 72h', () => {
    expect(isVerificationExpired(T0, days(3))).toBe(false);
    expect(isVerificationExpired(T0, new Date(days(3).getTime() + 1))).toBe(true);
  });
});

describe('toPublicDsrStatus (anti-PII)', () => {
  it('só metadados atravessam — e-mail/detalhes/ids internos nunca', () => {
    const view = toPublicDsrStatus({
      protocol: 'DSR-123',
      rightType: 'CORRECTION',
      status: 'IN_PROGRESS',
      requestedAt: T0,
      now: days(1),
      email: 'ana@exemplo.com',
      detailsEncrypted: 'segredo',
      contactId: 'c1',
      tenantId: 't1',
    });
    expect(Object.keys(view).sort()).toEqual(
      ['deadline', 'protocol', 'rightType', 'slaLevel', 'status'].sort(),
    );
    expect(JSON.stringify(view)).not.toContain('ana@exemplo.com');
    expect(JSON.stringify(view)).not.toContain('segredo');
  });
});
