import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    cadenceRun: { findMany: vi.fn() },
    cadenceSequence: { findFirst: vi.fn() },
  },
}));

vi.mock('../application/cadenceService.js', () => ({
  advanceCadenceRunPendingTouch: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../jobs/cadenceRun.worker.js', () => ({
  buildDeps: vi.fn(() => ({})),
  parseCadenceSequenceDefinition: vi.fn((row: { id: string }) => ({
    id: row.id,
    name: 'Seq',
    touches: [{ order: 1, channel: 'voice', delayHoursFromPrevious: 0 }],
  })),
}));

import { prisma } from '../../../lib/prisma.js';
import { advanceCadenceRunPendingTouch } from '../application/cadenceService.js';
import {
  type CadenceSequenceDefinition,
  recordTouchAttempt,
  resolvePendingTouchAttempt,
  startCadenceRun,
} from '../domain/cadence.js';
import { resolveCadencePendingVoiceTouch } from './cadenceWebhookResolver.js';

/**
 * FIX-CADENCIAS-55 — artefato de cópia (fullwidth/zero-width) no webhook de
 * voz: organização/lead/providerMessageId em variante consultavam tenant
 * fantasma e nunca casavam a tentativa pendente — o toque de voz já
 * entregue expirava como `failed` (TTL) e a política de retry podia
 * re-ligar para quem já recebeu a chamada. Só-invisível não resolve nada.
 */

const mockedPrisma = prisma as unknown as {
  cadenceRun: { findMany: ReturnType<typeof vi.fn> };
  cadenceSequence: { findFirst: ReturnType<typeof vi.fn> };
};
const mockedAdvance = advanceCadenceRunPendingTouch as unknown as ReturnType<typeof vi.fn>;

const VOICE_SEQ: CadenceSequenceDefinition = {
  id: 'seq-1',
  name: 'Seq',
  touches: [{ order: 1, channel: 'voice', delayHoursFromPrevious: 0 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedAdvance.mockResolvedValue(undefined);
  mockedPrisma.cadenceSequence.findFirst.mockResolvedValue({
    id: 'seq-1',
    name: 'Seq',
    touches: [],
  });
});

describe('resolveCadencePendingVoiceTouch — cópia (FIX-CADENCIAS-55)', () => {
  it('organização/lead/providerMessageId em variante casam a forma limpa e resolvem', async () => {
    mockedPrisma.cadenceRun.findMany.mockResolvedValue([
      {
        id: 'run-1',
        sequenceId: 'seq-1',
        touchAttempts: [{ result: 'Skipped', providerMessageId: 'call-123' }],
      },
    ]);

    await resolveCadencePendingVoiceTouch('ｏｒｇ-１', 'lead\u200b-1', 'ｃａｌｌ-１２３', {
      result: 'sent',
    });

    expect(mockedPrisma.cadenceRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org-1', leadId: 'lead-1' }),
      }),
    );
    expect(mockedAdvance).toHaveBeenCalledTimes(1);
    expect(mockedAdvance.mock.calls[0][1]).toBe('org-1');
    expect(mockedAdvance.mock.calls[0][4]).toBe('call-123');
  });

  it('providerMessageId gravado em variante casa o webhook limpo', async () => {
    mockedPrisma.cadenceRun.findMany.mockResolvedValue([
      {
        id: 'run-1',
        sequenceId: 'seq-1',
        touchAttempts: [{ result: 'Skipped', providerMessageId: 'ｃａｌｌ-１２３' }],
      },
    ]);

    await resolveCadencePendingVoiceTouch('org-1', 'lead-1', 'call-123', { result: 'failed' });

    expect(mockedAdvance).toHaveBeenCalledTimes(1);
    expect(mockedAdvance.mock.calls[0][4]).toBe('call-123');
  });

  it('só-invisível não consulta nem resolve (fail-closed, sem inventar id)', async () => {
    await resolveCadencePendingVoiceTouch('\u200b\ufeff', 'lead-1', 'call-123', {
      result: 'sent',
    });
    await resolveCadencePendingVoiceTouch('org-1', 'lead-1', '\u200b', { result: 'sent' });

    expect(mockedPrisma.cadenceRun.findMany).not.toHaveBeenCalled();
    expect(mockedAdvance).not.toHaveBeenCalled();
  });

  it('domínio: resolvePendingTouchAttempt casa providerMessageId nas duas grafias', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    let run = startCadenceRun({
      id: 'run-1',
      organizationId: 'org-1',
      leadId: 'lead-1',
      sequenceId: 'seq-1',
      startedAt: now,
    });
    run = recordTouchAttempt(run, VOICE_SEQ, VOICE_SEQ.touches[0], now, {
      result: 'pending',
      providerMessageId: 'ｃａｌｌ-１２３',
    });

    const resolved = resolvePendingTouchAttempt(run, VOICE_SEQ, 'call-123', now, {
      result: 'sent',
    });

    expect(resolved).not.toBe(run);
    expect(resolved.attempts[0].result).toBe('sent');
    expect(resolved.status).toBe('completed');
  });
});
