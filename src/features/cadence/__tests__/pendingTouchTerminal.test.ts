import { describe, expect, it } from 'vitest';
import {
  advanceCadenceRunPendingTouch,
  type CadenceRunLockPort,
} from '../application/cadenceService.js';
import {
  recordTouchAttempt,
  resolvePendingTouchAttempt,
  startCadenceRun,
  stopCadenceManually,
  type CadenceSequenceDefinition,
} from '../domain/cadence.js';
import { InMemoryCadenceRunRepository } from '../infra/InMemoryCadenceRunRepository.js';
import { InMemoryOptOutRepository } from '../infra/InMemoryOptOutRepository.js';

// Auditoria Lola 44 (2027-01-01): a resolução de toque pendente via webhook
// tinha dois defeitos no mesmo caminho —
// 1) run já terminal (stop manual/opt-out) era reescrito como `completed` e
//    avançava de ordem quando a confirmação tardia chegava, apagando o motivo
//    real do encerramento;
// 2) trava contendida descartava a resolução em silêncio (webhook sem retry
//    garantido): o pending expiraria em 24h como `failed` e um toque entregue
//    seria re-despachado ou avançado como falha.

const ORG = 'org-1';
const LEAD = 'lead-1';
const NOW = new Date('2027-01-01T12:00:00Z');

const SEQUENCE: CadenceSequenceDefinition = {
  id: 'seq-1',
  name: 'Voz única',
  touches: [{ order: 1, channel: 'voice', delayHoursFromPrevious: 0 }],
};

function runWithPendingVoiceTouch() {
  const started = startCadenceRun({
    id: 'run-1',
    organizationId: ORG,
    leadId: LEAD,
    sequenceId: 'seq-1',
    startedAt: NOW,
  });
  return recordTouchAttempt(started, SEQUENCE, SEQUENCE.touches[0], NOW, {
    result: 'pending',
    providerMessageId: 'call-1',
  });
}

describe('resolvePendingTouchAttempt — run terminal', () => {
  it('webhook tardio registra a tentativa sem reescrever stop manual como completed', () => {
    const stopped = stopCadenceManually(
      runWithPendingVoiceTouch(),
      new Date(NOW.getTime() + 60_000),
    );

    const after = resolvePendingTouchAttempt(
      stopped,
      SEQUENCE,
      'call-1',
      new Date(NOW.getTime() + 120_000),
      { result: 'sent' },
    );

    expect(after.status).toBe('stopped');
    expect(after.stopReason).toBe('manual-stop');
    expect(after.currentTouchOrder).toBe(1);
    expect(after.attempts[0].result).toBe('sent');
  });

  it('run ativo continua completando ao resolver o último toque pendente', () => {
    const after = resolvePendingTouchAttempt(
      runWithPendingVoiceTouch(),
      SEQUENCE,
      'call-1',
      new Date(NOW.getTime() + 120_000),
      { result: 'sent' },
    );

    expect(after.status).toBe('completed');
    expect(after.attempts[0].result).toBe('sent');
  });
});

describe('advanceCadenceRunPendingTouch — trava contendida', () => {
  it('retenta a trava e resolve o pending em vez de descartar o webhook', async () => {
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(runWithPendingVoiceTouch());

    let acquires = 0;
    const lock: CadenceRunLockPort = {
      async acquire() {
        acquires += 1;
        if (acquires <= 2) return { acquired: false, release: async () => {} };
        return { acquired: true, release: async () => {} };
      },
    };

    await advanceCadenceRunPendingTouch(
      {
        runRepo,
        optOutRepo: new InMemoryOptOutRepository(),
        subjectResolver: {
          async resolve() {
            return { leadId: LEAD, email: null, phoneE164: '+5511999998888' };
          },
        },
        dispatcher: {
          async dispatch() {
            throw new Error('dispatcher não deve ser chamado na resolução de pending');
          },
        },
        lock,
        rateLimit: {
          async countSentTouchesForContact() {
            return 0;
          },
          async countDistinctEmailRecipientsForDomain() {
            return { distinctRecipientsToday: 0, currentLeadAlreadyCounted: false };
          },
          async findLastSentTouch() {
            return null;
          },
        },
        isWithinBusinessWindow: () => true,
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      'call-1',
      new Date(NOW.getTime() + 120_000),
      { result: 'sent' },
    );

    const saved = await runRepo.findById(ORG, 'run-1');
    expect(acquires).toBe(3);
    expect(saved?.attempts[0].result).toBe('sent');
    expect(saved?.status).toBe('completed');
  });
});
