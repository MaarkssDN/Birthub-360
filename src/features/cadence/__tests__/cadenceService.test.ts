import { beforeEach, describe, expect, it } from 'vitest';
import {
  advanceCadenceRun,
  type CadenceDispatcher,
  type CadenceRateLimitPort,
  type CadenceRunLockPort,
  type CadenceRunRepository,
  type LeadSubjectResolver,
} from '../application/cadenceService.js';
import { recordOptOut } from '../application/optOutService.js';
import {
  type CadenceRunState,
  type CadenceSequenceDefinition,
  type CadenceTouch,
  startCadenceRun,
} from '../domain/cadence.js';
import { InMemoryCadenceRunRepository } from '../infra/InMemoryCadenceRunRepository.js';
import { InMemoryOptOutRepository } from '../infra/InMemoryOptOutRepository.js';

/** Rate limit sempre liberado — o comportamento real do rate limit é coberto à parte, em `rateLimitService.test.ts`. */
function noopRateLimit(): CadenceRateLimitPort {
  return {
    async countSentTouchesForContact() {
      return 0;
    },
    async countDistinctEmailRecipientsForDomain() {
      return { distinctRecipientsToday: 0, currentLeadAlreadyCounted: false };
    },
    async findLastSentTouch() {
      return null;
    },
  };
}

const ORG = 'org-1';
const LEAD = 'lead-1';
const NOW = new Date('2026-08-03T12:00:00Z');

const SEQUENCE: CadenceSequenceDefinition = {
  id: 'seq-1',
  name: 'E-mail → WhatsApp',
  touches: [
    { order: 1, channel: 'email', delayHoursFromPrevious: 0 },
    { order: 2, channel: 'whatsapp', delayHoursFromPrevious: 24 },
  ],
};

function alwaysResolveSubject(): LeadSubjectResolver {
  return {
    async resolve() {
      return { leadId: LEAD, email: 'lead@empresa.com', phoneE164: '+5511999998888' };
    },
  };
}

/** Trava sempre concedida — a corrida real que a trava previne é coberta à parte, em `advanceCadenceRun.lock.test.ts`. */
function noopLock(): CadenceRunLockPort {
  return {
    async acquire() {
      return { acquired: true, release: async () => {} };
    },
  };
}

class ScriptedDispatcher implements CadenceDispatcher {
  calls: CadenceTouch[] = [];
  constructor(private readonly outcome: { result: 'sent' | 'failed'; error?: string | null }) {}
  async dispatch(touch: CadenceTouch) {
    this.calls.push(touch);
    return this.outcome;
  }
}

describe('advanceCadenceRun', () => {
  let runRepo: InMemoryCadenceRunRepository;
  let optOutRepo: InMemoryOptOutRepository;

  beforeEach(() => {
    runRepo = new InMemoryCadenceRunRepository();
    optOutRepo = new InMemoryOptOutRepository();
  });

  it('despacha o primeiro toque e avança a sequência quando o canal confirma envio', async () => {
    const run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    runRepo.seed(run);
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { run: updated, decision } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: alwaysResolveSubject(),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: () => true,
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision.type).toBe('dispatch');
    expect(dispatcher.calls).toHaveLength(1);
    expect(updated.currentTouchOrder).toBe(2);
    expect(updated.attempts[0].result).toBe('sent');
  });

  it('provedor recusa o envio — grava failed, nunca sent, e não avança silenciosamente', async () => {
    const run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    runRepo.seed(run);
    const dispatcher = new ScriptedDispatcher({
      result: 'failed',
      error: 'SMTP recusou a conexão',
    });

    const { run: updated } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: alwaysResolveSubject(),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: () => true,
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(updated.attempts[0].result).toBe('failed');
    expect(updated.attempts[0].error).toBe('SMTP recusou a conexão');
    expect(updated.attempts.some((a) => a.result === 'sent')).toBe(false);
  });

  it('opt-out registrado para o canal do próximo toque encerra a cadência sem despachar', async () => {
    const run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    runRepo.seed(run);
    await recordOptOut(optOutRepo, {
      organizationId: ORG,
      scope: 'global',
      subject: { leadId: LEAD, email: 'lead@empresa.com' },
      originChannel: 'whatsapp',
      reason: 'Lead pediu para não ser mais contatado',
    });
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { run: updated, decision } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: alwaysResolveSubject(),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: () => true,
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'stop', reason: 'opt-out' });
    expect(updated.status).toBe('stopped');
    expect(updated.stopReason).toBe('opt-out');
    expect(dispatcher.calls).toHaveLength(0); // nunca chega a disparar
  });

  it('resposta do lead encerra a cadência sem despachar', async () => {
    const run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    runRepo.seed(run);
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { decision } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: alwaysResolveSubject(),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: () => true,
        hasLeadReplied: async () => true,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'stop', reason: 'lead-reply' });
    expect(dispatcher.calls).toHaveLength(0);
  });

  it('fora da janela comercial: aguarda, não despacha nem marca falha', async () => {
    const run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    runRepo.seed(run);
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { run: updated, decision } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: alwaysResolveSubject(),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: () => false,
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'wait', reason: 'outside-business-window' });
    expect(dispatcher.calls).toHaveLength(0);
    expect(updated.attempts).toHaveLength(0);
  });

  it('lança quando o run não existe para a organização informada (isolamento de tenant)', async () => {
    const run: CadenceRunState = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    runRepo.seed(run);

    await expect(
      advanceCadenceRun(
        {
          runRepo,
          optOutRepo,
          subjectResolver: alwaysResolveSubject(),
          dispatcher: new ScriptedDispatcher({ result: 'sent' }),
          lock: noopLock(),
          rateLimit: noopRateLimit(),
          isWithinBusinessWindow: () => true,
          hasLeadReplied: async () => false,
        },
        'outra-org',
        'run-1',
        SEQUENCE,
        NOW,
      ),
    ).rejects.toThrow();
  });
});

// Achado de auditoria (Onda transversal — Agente 17): o envio real ao canal (`dispatcher.dispatch`)
// e a gravação do resultado (`runRepo.save`) não são uma operação atômica. Se o canal confirma o
// envio mas a gravação falha (blip de banco), o run persistido continua no mesmo `currentTouchOrder`
// — sem alguma proteção, o próximo ciclo do scheduler leria esse mesmo estado e despacharia de novo
// para o MESMO lead, duplicando a mensagem real. `advanceCadenceRun` agora tenta regravar (retry
// curto) antes de desistir; estes testes provam que (1) um blip transitório se recupera sem exigir
// um segundo envio, e (2) uma falha persistente ainda propaga o erro (nunca finge sucesso).
describe('advanceCadenceRun — persistência do resultado após envio real confirmado', () => {
  function repoThatFailsSaveNTimes(
    seeded: CadenceRunState,
    failCount: number,
  ): CadenceRunRepository {
    const inner = new InMemoryCadenceRunRepository();
    inner.seed(seeded);
    let failuresLeft = failCount;
    return {
      async save(run) {
        if (failuresLeft > 0) {
          failuresLeft--;
          throw new Error('Postgres indisponível momentaneamente');
        }
        await inner.save(run);
      },
      findById: (organizationId, id) => inner.findById(organizationId, id),
      listByOrganization: (organizationId, filter) =>
        inner.listByOrganization(organizationId, filter),
    };
  }

  it('blip transitório na gravação (1 falha) se recupera via retry sem despachar duas vezes', async () => {
    const run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    const runRepo = repoThatFailsSaveNTimes(run, 1);
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { run: updated, decision } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: alwaysResolveSubject(),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: () => true,
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision.type).toBe('dispatch');
    expect(dispatcher.calls).toHaveLength(1); // o canal real só foi chamado UMA vez, mesmo com o blip de gravação
    expect(updated.currentTouchOrder).toBe(2);
    expect(updated.attempts[0].result).toBe('sent');
  }, 10_000);

  it('falha persistente na gravação (excede o retry) propaga o erro em vez de fingir sucesso', async () => {
    const run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    const runRepo = repoThatFailsSaveNTimes(run, 10); // mais falhas do que o retry tenta
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    await expect(
      advanceCadenceRun(
        {
          runRepo,
          optOutRepo,
          subjectResolver: alwaysResolveSubject(),
          dispatcher,
          lock: noopLock(),
          rateLimit: noopRateLimit(),
          isWithinBusinessWindow: () => true,
          hasLeadReplied: async () => false,
        },
        ORG,
        'run-1',
        SEQUENCE,
        NOW,
      ),
    ).rejects.toThrow('Postgres indisponível momentaneamente');

    // O canal real foi chamado (o envio já aconteceu de verdade) — a falha é só de gravação,
    // e continua sendo reportada como falha de ciclo (nunca sucesso silencioso).
    expect(dispatcher.calls).toHaveLength(1);
  }, 10_000);
});

// Auto-stop pós-resposta (relatório do supervisor): a checagem de `hasLeadReplied` no início do
// ciclo e a chamada real ao canal não são atômicas — entre elas há leituras de banco (opt-out,
// rate limit) e as rotas manuais de pause/stop não passam pela trava. `advanceCadenceRun` agora
// re-lê o run e re-checa a resposta imediatamente antes de `dispatcher.dispatch`; estes testes
// provam que nenhum envio ocorre quando o sinal de parada chega nessa janela.
describe('advanceCadenceRun — re-verificação pré-envio (auto-stop atômico)', () => {
  function depsWith(
    runRepo: CadenceRunRepository,
    optOutRepo: InMemoryOptOutRepository,
    dispatcher: CadenceDispatcher,
    hasLeadReplied: (organizationId: string, leadId: string) => Promise<boolean>,
  ) {
    return {
      runRepo,
      optOutRepo,
      subjectResolver: alwaysResolveSubject(),
      dispatcher,
      lock: noopLock(),
      rateLimit: noopRateLimit(),
      isWithinBusinessWindow: () => true,
      hasLeadReplied,
    };
  }

  function activeRun() {
    return startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
  }

  it('resposta do lead que chega DEPOIS da checagem inicial e ANTES do envio real impede o despacho e encerra o run', async () => {
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(activeRun());
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    // Primeira chamada (início do ciclo): ainda não respondeu. Segunda (re-verificação
    // pré-envio): a réplica chegou nesse intervalo — simula o webhook persistindo a mensagem.
    let repliedCalls = 0;
    const hasLeadReplied = async () => {
      repliedCalls += 1;
      return repliedCalls > 1;
    };

    const { run: updated, decision } = await advanceCadenceRun(
      depsWith(runRepo, optOutRepo, dispatcher, hasLeadReplied),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'stop', reason: 'lead-reply' });
    expect(dispatcher.calls).toHaveLength(0); // nenhum toque sai depois da resposta
    expect(updated.status).toBe('stopped');
    expect(updated.stopReason).toBe('lead-reply');
    expect(repliedCalls).toBe(2); // a re-verificação realmente aconteceu
  });

  it('run parado manualmente (rota não usa a trava) entre a decisão e o envio real não despacha', async () => {
    const inner = new InMemoryCadenceRunRepository();
    inner.seed(activeRun());
    // Na segunda leitura (re-verificação pré-envio) o run já está `stopped` — como ficaria se a
    // rota POST /runs/:id/stop gravasse nesse intervalo.
    let findCalls = 0;
    const runRepo: CadenceRunRepository = {
      save: (run) => inner.save(run),
      findById: async (organizationId, id) => {
        findCalls += 1;
        const found = await inner.findById(organizationId, id);
        if (findCalls > 1 && found) {
          return { ...found, status: 'stopped', stopReason: 'manual-stop', stoppedAt: NOW };
        }
        return found;
      },
      listByOrganization: (organizationId, filter) =>
        inner.listByOrganization(organizationId, filter),
    };
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { run: updated, decision } = await advanceCadenceRun(
      depsWith(runRepo, optOutRepo, dispatcher, async () => false),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'stop', reason: 'manual-stop' });
    expect(dispatcher.calls).toHaveLength(0);
    expect(updated.status).toBe('stopped');
    expect(findCalls).toBe(2);
  });

  it('fluxo normal inalterado: run ativo e sem resposta despacha normalmente (re-verificação é transparente)', async () => {
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(activeRun());
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { decision } = await advanceCadenceRun(
      depsWith(runRepo, optOutRepo, dispatcher, async () => false),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision.type).toBe('dispatch');
    expect(dispatcher.calls).toHaveLength(1);
  });

  it('opt-out registrado DEPOIS da checagem inicial e ANTES do envio impede o despacho', async () => {
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(activeRun());
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });
    // O rate limit é avaliado depois da checagem inicial de opt-out: registrar o descadastro
    // aqui simula o lead respondendo SAIR exatamente nessa janela.
    const rateLimit: CadenceRateLimitPort = {
      ...noopRateLimit(),
      async countSentTouchesForContact() {
        await recordOptOut(optOutRepo, {
          organizationId: ORG,
          scope: 'global',
          subject: { leadId: LEAD, email: 'lead@empresa.com' },
          originChannel: 'email',
          reason: 'SAIR',
        });
        return 0;
      },
    };

    const { run: updated, decision } = await advanceCadenceRun(
      { ...depsWith(runRepo, optOutRepo, dispatcher, async () => false), rateLimit },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'stop', reason: 'opt-out' });
    expect(dispatcher.calls).toHaveLength(0);
    expect(updated.status).toBe('stopped');
    expect(updated.stopReason).toBe('opt-out');
  });

  it('estado avançado entre a leitura inicial e a trava não re-despacha o toque já enviado', async () => {
    const inner = new InMemoryCadenceRunRepository();
    inner.seed(activeRun());
    let findCalls = 0;
    const runRepo: CadenceRunRepository = {
      save: (run) => inner.save(run),
      findById: async (organizationId, id) => {
        findCalls += 1;
        const found = await inner.findById(organizationId, id);
        // 1ª leitura: toque 1 pendente. Dentro da trava: outro ciclo já enviou e avançou
        // para o toque 2 (ainda não elegível pelo delay de 24h).
        if (findCalls > 1 && found) {
          return { ...found, currentTouchOrder: 2, lastTouchAt: NOW };
        }
        return found;
      },
      listByOrganization: (organizationId, filter) =>
        inner.listByOrganization(organizationId, filter),
    };
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { decision } = await advanceCadenceRun(
      depsWith(runRepo, new InMemoryOptOutRepository(), dispatcher, async () => false),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision.type).toBe('wait');
    expect(dispatcher.calls).toHaveLength(0);
  });

  it('toque divergente na re-leitura pré-envio aguarda em vez de despachar decisão velha', async () => {
    const inner = new InMemoryCadenceRunRepository();
    inner.seed(activeRun());
    let findCalls = 0;
    const runRepo: CadenceRunRepository = {
      save: (run) => inner.save(run),
      findById: async (organizationId, id) => {
        findCalls += 1;
        const found = await inner.findById(organizationId, id);
        // Leituras inicial e sob trava: toque 1. Re-leitura pré-envio: já avançou.
        if (findCalls > 2 && found) return { ...found, currentTouchOrder: 2 };
        return found;
      },
      listByOrganization: (organizationId, filter) =>
        inner.listByOrganization(organizationId, filter),
    };
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { decision } = await advanceCadenceRun(
      depsWith(runRepo, new InMemoryOptOutRepository(), dispatcher, async () => false),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'wait', reason: 'locked' });
    expect(dispatcher.calls).toHaveLength(0);
  });
});

// DEBT-0008 + DEBT-0009 — regressões do pacote Trilha C.
describe('advanceCadenceRun — DEBT-0008/0009', () => {
  function depsWithOverrides(
    runRepo: CadenceRunRepository,
    optOutRepo: InMemoryOptOutRepository,
    dispatcher: CadenceDispatcher,
    hasLeadReplied: (organizationId: string, leadId: string, since?: Date) => Promise<boolean>,
  ) {
    return {
      runRepo,
      optOutRepo,
      subjectResolver: alwaysResolveSubject(),
      dispatcher,
      lock: noopLock(),
      rateLimit: noopRateLimit(),
      isWithinBusinessWindow: () => true,
      hasLeadReplied,
    };
  }

  it('DEBT-0008: hasLeadReplied recebe run.startedAt como corte temporal em ambas as checagens', async () => {
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(
      startCadenceRun({
        id: 'run-1',
        organizationId: ORG,
        leadId: LEAD,
        sequenceId: 'seq-1',
        startedAt: NOW,
      }),
    );
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });
    const seenSince: Array<Date | undefined> = [];

    await advanceCadenceRun(
      depsWithOverrides(runRepo, optOutRepo, dispatcher, async (_o, _l, since) => {
        seenSince.push(since);
        return false;
      }),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    // Checagem inicial + re-verificação pré-envio — ambas com o startedAt do run.
    expect(seenSince.length).toBe(2);
    expect(seenSince.every((s) => s?.getTime() === NOW.getTime())).toBe(true);
  });

  it('DEBT-0009: pending recente mantém o run em wait/locked sem despachar', async () => {
    const { recordTouchAttempt } = await import('../domain/cadence.js');
    let run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    // Toque de voz pendente criado há 1h — webhook ainda pode chegar.
    const pendingAt = new Date(NOW.getTime() - 60 * 60 * 1000);
    run = recordTouchAttempt(run, SEQUENCE, SEQUENCE.touches[0], pendingAt, {
      result: 'pending',
      providerMessageId: 'call-1',
    });
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(run);
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { decision } = await advanceCadenceRun(
      depsWithOverrides(runRepo, optOutRepo, dispatcher, async () => false),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision).toEqual({ type: 'wait', reason: 'locked' });
    expect(dispatcher.calls).toHaveLength(0);
  });

  it('DEBT-0009: pending stale é expirado para failed e o run avança para o próximo toque', async () => {
    const { recordTouchAttempt, PENDING_TOUCH_EXPIRED_ERROR } = await import(
      '../domain/cadence.js'
    );
    let run = startCadenceRun({
      id: 'run-1',
      organizationId: ORG,
      leadId: LEAD,
      sequenceId: 'seq-1',
      startedAt: NOW,
    });
    // Pending criado há 25h — além do TTL de 24h, webhook perdido.
    const pendingAt = new Date(NOW.getTime() - 25 * 60 * 60 * 1000);
    run = recordTouchAttempt(run, SEQUENCE, SEQUENCE.touches[0], pendingAt, {
      result: 'pending',
      providerMessageId: 'call-1',
    });
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(run);
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { run: updated, decision } = await advanceCadenceRun(
      depsWithOverrides(runRepo, optOutRepo, dispatcher, async () => false),
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    // Expiração converteu o pending em failed e a sequência avançou para o toque 2
    // (delay de 24h já cumprido: lastTouchAt = pendingAt = NOW-25h).
    expect(updated.attempts[0].result).toBe('failed');
    expect(updated.attempts[0].error).toBe(PENDING_TOUCH_EXPIRED_ERROR);
    expect(decision.type).toBe('dispatch');
    expect(dispatcher.calls).toHaveLength(1);
    expect(dispatcher.calls[0].order).toBe(2);
    // Toque 2 enviado com sucesso → sequência completa (só 2 toques).
    expect(updated.status).toBe('completed');
  });
});

// POS4-17-CADENCE-TZ — a janela comercial passa a receber o fuso do destinatário resolvido pelo
// `LeadSubjectResolver` (customFields.timezone → UF da empresa → fallback SP). Estes testes
// provam que o `timeZone` do sujeito chega ao `isWithinBusinessWindow` injetado, e que um
// resolvedor antigo (sem `timeZone`) continua funcionando com `null` — fallback do avaliador.
describe('advanceCadenceRun — janela comercial por fuso do lead (POS4-17-CADENCE-TZ)', () => {
  function resolverWithTimeZone(timeZone: string | null): LeadSubjectResolver {
    return {
      async resolve() {
        return { leadId: LEAD, email: 'lead@empresa.com', phoneE164: '+5511999998888', timeZone };
      },
    };
  }

  function seedRun() {
    const runRepo = new InMemoryCadenceRunRepository();
    runRepo.seed(
      startCadenceRun({
        id: 'run-1',
        organizationId: ORG,
        leadId: LEAD,
        sequenceId: 'seq-1',
        startedAt: NOW,
      }),
    );
    return runRepo;
  }

  it('repassa o timeZone resolvido do lead para isWithinBusinessWindow', async () => {
    const runRepo = seedRun();
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });
    const seenTimeZones: Array<string | null | undefined> = [];

    const { decision } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: resolverWithTimeZone('America/Manaus'),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: (_now, leadTimeZone) => {
          seenTimeZones.push(leadTimeZone);
          return true;
        },
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision.type).toBe('dispatch');
    expect(seenTimeZones).toEqual(['America/Manaus']);
  });

  it('resolvedor sem timeZone (legado) passa null — avaliador aplica o próprio fallback', async () => {
    const runRepo = seedRun();
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });
    const seenTimeZones: Array<string | null | undefined> = [];

    await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: alwaysResolveSubject(),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: (_now, leadTimeZone) => {
          seenTimeZones.push(leadTimeZone);
          return leadTimeZone == null; // só despacha quando o fuso é desconhecido
        },
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(seenTimeZones).toEqual([null]);
  });

  it('implementação legada (now) => boolean continua compatível — ignora o fuso', async () => {
    const runRepo = seedRun();
    const optOutRepo = new InMemoryOptOutRepository();
    const dispatcher = new ScriptedDispatcher({ result: 'sent' });

    const { decision } = await advanceCadenceRun(
      {
        runRepo,
        optOutRepo,
        subjectResolver: resolverWithTimeZone('America/Manaus'),
        dispatcher,
        lock: noopLock(),
        rateLimit: noopRateLimit(),
        isWithinBusinessWindow: () => true, // assinatura antiga de 1 argumento
        hasLeadReplied: async () => false,
      },
      ORG,
      'run-1',
      SEQUENCE,
      NOW,
    );

    expect(decision.type).toBe('dispatch');
    expect(dispatcher.calls).toHaveLength(1);
  });
});
