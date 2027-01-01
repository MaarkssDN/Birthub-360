import { logger } from '../../../lib/logger.js';
import {
  applyStopDecision,
  type CadenceDecision,
  type CadenceRunState,
  type CadenceRunStatus,
  type CadenceSequenceDefinition,
  type CadenceTouch,
  decideCadenceAction,
  expireStalePendingTouchAttempts,
  isPendingConfirmation,
  recordTouchAttempt,
  resolvePendingTouchAttempt,
} from '../domain/cadence.js';
import type { OptOutRepository, OptOutSubject } from '../domain/optOut.js';
import type { CadenceRateLimitPolicy, RateLimitBlockReason } from '../domain/rateLimit.js';
import { isOptedOut } from './optOutService.js';
import {
  type CadenceRateLimitPort,
  evaluateRateLimitForUpcomingTouch,
} from './rateLimitService.js';

/**
 * Orquestra um ciclo da cadência: decide a ação (`decideCadenceAction`), consulta o opt-out
 * unificado (entrega 1) para o canal do próximo toque, despacha via a porta `CadenceDispatcher`
 * (implementada por cada canal — 05/06/12, fora do meu escopo de arquivo) e grava o resultado
 * real. Nenhuma escrita de "enviado" acontece sem confirmação do `CadenceDispatcher`.
 */

export interface CadenceRunListFilter {
  status?: CadenceRunStatus[];
}

export interface CadenceRunRepository {
  save(run: CadenceRunState): Promise<void>;
  findById(organizationId: string, id: string): Promise<CadenceRunState | null>;
  /**
   * Lista os runs de uma organização — adicionado na Onda 10 (Agente 17) para alimentar
   * `CadenceHub.tsx`/`GET /api/cadence/runs`. `save`/`findById` sozinhos bastavam para o
   * scheduler (que sempre sabe o `runId` de antemão), mas não para popular uma tela: o vendedor
   * não chega com um id de run, chega olhando "quais cadências estão rodando/pausadas/paradas
   * agora". Sem filtro de status devolve tudo (até o cap interno de cada adaptador).
   */
  listByOrganization(
    organizationId: string,
    filter?: CadenceRunListFilter,
  ): Promise<CadenceRunState[]>;
}

/** Implementado por cada canal — a ligação real com e-mail/WhatsApp/voz não é responsabilidade deste domínio. */
export interface CadenceDispatcher {
  dispatch(
    touch: CadenceTouch,
    run: CadenceRunState,
  ): Promise<{
    result: 'sent' | 'failed' | 'pending';
    error?: string | null;
    providerMessageId?: string | null;
  }>;
}

/** Sujeito de opt-out acrescido do fuso do destinatário — usado pela janela comercial por lead (POS4-17-CADENCE-TZ). */
export interface LeadSubject extends OptOutSubject {
  /**
   * Fuso IANA resolvido para o lead (customFields.timezone → UF da empresa → fallback SP).
   * `null`/`undefined` quando o resolvedor não conseguiu determinar — a implementação da janela
   * aplica o próprio fallback.
   */
  timeZone?: string | null;
}

/** Resolve o sujeito de opt-out (leadId + e-mail + telefone) e o fuso do lead — evita repetir a busca em cada chamada. */
export interface LeadSubjectResolver {
  resolve(organizationId: string, leadId: string): Promise<LeadSubject>;
}

/**
 * Trava de execução por run — corrige CYC-008 (onda-18): antes desta porta, `advanceCadenceRun`
 * não tinha nenhum mecanismo impedindo dois ciclos concorrentes (dois workers, ou um retry de
 * fila) para o MESMO `runId` de chamarem `dispatcher.dispatch` duas vezes para o mesmo toque —
 * nada gravava "em andamento" antes do envio real. `acquire` deve devolver `acquired: false`
 * quando outro ciclo já detém a trava para este `runId` (nunca bloquear esperando); `release`
 * deve ser idempotente e seguro de chamar mesmo se a trava já expirou por TTL.
 */
export interface CadenceRunLockHandle {
  acquired: boolean;
  release: () => Promise<void>;
  /** Renova o TTL; `false` = posse perdida (outra réplica assumiu) — fail-closed. */
  renew?: (ttlSeconds: number) => Promise<boolean>;
}

export interface CadenceRunLockPort {
  acquire(organizationId: string, runId: string): Promise<CadenceRunLockHandle>;
}

const LOCK_TTL_SECONDS = 90;
const LOCK_HEARTBEAT_MS = 30_000;

/**
 * Heartbeat da trava durante o ciclo: sem renovação, um despacho lento (>TTL) liberava
 * a trava no meio do ciclo e outra réplica podia despachar o mesmo toque. Se a renovação
 * falhar, `lost()` vira true e o ciclo aborta antes do despacho (fail-closed).
 */
/** @internal Exportado para teste de regressão do heartbeat. */
export function startLockHeartbeat(
  lock: CadenceRunLockHandle,
  organizationId: string,
  runId: string,
): { lost: () => boolean; stop: () => void } {
  let lost = false;
  if (!lock.renew) return { lost: () => false, stop: () => undefined };
  const timer = setInterval(() => {
    lock
      .renew?.(LOCK_TTL_SECONDS)
      .then((ok) => {
        if (!ok) {
          lost = true;
          logger.error(
            { organizationId, runId },
            'Trava do run de cadência perdida durante o ciclo — despacho será abortado.',
          );
        }
      })
      .catch(() => {
        lost = true;
      });
  }, LOCK_HEARTBEAT_MS);
  timer.unref?.();
  return { lost: () => lost, stop: () => clearInterval(timer) };
}

export interface AdvanceCadenceRunDeps {
  runRepo: CadenceRunRepository;
  optOutRepo: OptOutRepository;
  subjectResolver: LeadSubjectResolver;
  dispatcher: CadenceDispatcher;
  lock: CadenceRunLockPort;
  /**
   * Janela comercial (POS4-17-CADENCE-TZ): recebe o fuso IANA do destinatário como 2º argumento.
   * Implementações `(now) => boolean` continuam válidas — ignoram o fuso e caem no fallback da
   * própria política; a implementação de produção (`isWithinCadenceBusinessWindow`) usa o fuso.
   */
  isWithinBusinessWindow: (now: Date, leadTimeZone?: string | null) => boolean;
  /**
   * `since` (DEBT-0008): quando presente, só conta réplica/comunicação ocorrida a partir daquele
   * instante — `advanceCadenceRun` sempre passa `run.startedAt`, para que uma resposta histórica
   * (anterior ao run) não encerre a cadência nova no primeiro tick.
   */
  hasLeadReplied: (organizationId: string, leadId: string, since: Date) => Promise<boolean>;
  /** Porta de contagem do rate limit por contato/domínio (auditoria transversal, Agente 17) — ver `rateLimitService.ts`. */
  rateLimit: CadenceRateLimitPort;
  /** Override de política de rate limit — omitido usa `loadCadenceRateLimitPolicy()` (env var com default), ver `rateLimitConfig.ts`. */
  rateLimitPolicy?: CadenceRateLimitPolicy;
}

export type { CadenceRateLimitPort };

export interface AdvanceCadenceRunResult {
  run: CadenceRunState;
  decision: CadenceDecision;
}

/**
 * Grava o resultado do ciclo com algumas tentativas de retry (backoff curto). Existe só para o
 * caminho pós-dispatch: quando `dispatcher.dispatch` já confirmou um envio real (`result: 'sent'`
 * ou `'failed'`) e a gravação em seguida falha por um blip transitório de banco, o run fica
 * `currentTouchOrder` inalterado — o próximo ciclo do scheduler leria o mesmo estado, decidiria
 * `dispatch` de novo e chamaria o canal real uma SEGUNDA vez para o mesmo toque, duplicando a
 * mensagem enviada ao lead. Isso não é hipotético: nada entre `dispatcher.dispatch` e
 * `runRepo.save` é transacional (o envio real e a gravação local não são a mesma operação
 * atômica). Um retry curto cobre o caso comum (blip de conexão); se mesmo assim falhar, o erro é
 * relançado — quem chama loga em nível crítico distinto (ver `advanceCadenceRun`) para que uma
 * falha persistente vire alerta operacional, não silêncio.
 */
async function saveWithRetry(
  runRepo: CadenceRunRepository,
  run: CadenceRunState,
  attempts = 3,
): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await runRepo.save(run);
      return;
    } catch (err: any) {
      lastErr = err;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 250));
      }
    }
  }
  throw lastErr;
}

/**
 * `true` quando a ÚLTIMA tentativa já registrada para `touchOrder` já é um `skipped` com o MESMO
 * motivo de rate limit desta decisão — usado para não gravar uma linha nova de
 * `CadenceTouchAttempt` a cada tick do scheduler enquanto o bloqueio persiste (ver comentário em
 * `advanceCadenceRun`). Um motivo diferente (ex.: passou de `domain-rate-limit` para
 * `contact-rate-limit`) ainda grava, porque é informação nova.
 */
function isRedundantRateLimitSkip(
  run: CadenceRunState,
  touchOrder: number,
  reason: RateLimitBlockReason,
): boolean {
  const attemptsForTouch = run.attempts.filter((a) => a.touchOrder === touchOrder);
  const last = attemptsForTouch[attemptsForTouch.length - 1];
  return last?.result === 'skipped' && last.skipReason === reason;
}

/**
 * Roda um ciclo de avaliação/despacho para um run existente. Idempotente de chamar mais de uma
 * vez no mesmo instante quando a decisão é `wait`/`stop` (nada é escrito além do estado já
 * persistido); quando a decisão é `dispatch`, o resultado real do canal é sempre gravado, nunca
 * assumido.
 */
export async function advanceCadenceRun(
  deps: AdvanceCadenceRunDeps,
  organizationId: string,
  runId: string,
  sequence: CadenceSequenceDefinition,
  now: Date,
): Promise<AdvanceCadenceRunResult> {
  const loadedRun = await deps.runRepo.findById(organizationId, runId);
  if (!loadedRun)
    throw new Error(`CadenceRun ${runId} não encontrado para a organização ${organizationId}.`);
  let run: CadenceRunState = loadedRun;

  // Trava todo o ciclo (leitura já feita → decisão → despacho real → gravação) para este runId.
  // Sem isso, dois ciclos concorrentes (dois workers, ou um retry de fila) para o MESMO run podiam
  // ler o mesmo `currentTouchOrder`, os dois decidirem 'dispatch', e os dois chamarem
  // `dispatcher.dispatch` — duplicando o envio real ao lead antes que qualquer gravação existisse
  // para o segundo checar (CYC-008, onda-18). Se não conseguir a trava, este ciclo não faz nada:
  // o run já está sendo avançado por outro processo agora, e o próximo tick tenta de novo.
  const lock = await deps.lock.acquire(organizationId, runId);
  if (!lock.acquired) {
    logger.warn(
      { organizationId, runId },
      'Ciclo de cadência pulado: outro processo já está avançando este run.',
    );
    return { run, decision: { type: 'wait', reason: 'locked' } };
  }
  const heartbeat = startLockHeartbeat(lock, organizationId, runId);

  try {
    // A leitura inicial serve apenas para responder `wait/locked` sem esperar a trava. Ela NÃO
    // pode alimentar a decisão: outro ciclo pode ter avançado e liberado a trava entre aquela
    // leitura e este `acquire`, e decidir sobre o estado velho re-despacharia o mesmo toque
    // (idempotência). Dentro da trava, o estado autoritativo é sempre relido.
    const lockedRun = await deps.runRepo.findById(organizationId, runId);
    if (!lockedRun)
      throw new Error(`CadenceRun ${runId} não encontrado para a organização ${organizationId}.`);
    if (lockedRun.organizationId !== organizationId || lockedRun.sequenceId !== sequence.id) {
      // Fail-closed de tenant/identidade: nunca despachar o template de uma sequência que não
      // é a do run, nem operar um run fora da organização pedida.
      throw new Error(
        `CadenceRun ${runId} inconsistente com a organização/sequência informadas — ciclo abortado sem despacho.`,
      );
    }
    run = lockedRun;

    // DEBT-0009 — sweeper de confirmações assíncronas expiradas (toque de voz cujo webhook do
    // provedor nunca chegou). Roda a cada ciclo do scanner (5 min) sobre o run já carregado:
    // pending dentro do TTL continua bloqueando via `decideCadenceAction` → `wait/locked`;
    // expirado vira `failed` e o toque segue a política normal de retry/avanço — o run nunca
    // fica preso para sempre nem re-despacha em loop.
    const pendingBefore = run.attempts.filter(isPendingConfirmation).length;
    const expiredRun = expireStalePendingTouchAttempts(run, sequence, now);
    if (expiredRun !== run) {
      const expiredCount = pendingBefore - expiredRun.attempts.filter(isPendingConfirmation).length;
      await deps.runRepo.save(expiredRun);
      logger.info(
        { organizationId, runId, leadId: run.leadId, expiredCount },
        'Tentativas de cadência pendentes expiradas convertidas em falha (webhook do provedor não recebido no prazo).',
      );
      run = expiredRun;
    }

    const hasLeadReplied = await deps.hasLeadReplied(organizationId, run.leadId, run.startedAt);

    // Opt-out e rate limit são checados para o canal do PRÓXIMO toque (ou global, coberto por
    // isOptedOut) — se o run já terminou (sem próximo toque), não há canal a checar e
    // `decideCadenceAction` resolve isso sozinho como 'completed'.
    const upcomingTouch = sequence.touches.find((t) => t.order === run.currentTouchOrder);
    let isOptedOutForUpcoming = false;
    let rateLimitBlock: RateLimitBlockReason | null = null;
    // Fuso do destinatário para a janela comercial por lead (POS4-17-CADENCE-TZ) — resolvido na
    // mesma consulta de sujeito do opt-out, sem I/O extra. `null` quando não há toque candidato
    // (a janela nem é avaliada nesse caso) ou quando o lead não tem sinal de localização.
    let leadTimeZone: string | null = null;
    if (upcomingTouch) {
      const subject = await deps.subjectResolver.resolve(organizationId, run.leadId);
      leadTimeZone = subject.timeZone ?? null;
      isOptedOutForUpcoming = await isOptedOut(
        deps.optOutRepo,
        organizationId,
        subject,
        upcomingTouch.channel,
      );
      // Rate limit por contato/domínio (auditoria transversal, Agente 17) — cruza QUALQUER
      // cadência/run do mesmo lead, não só este run: o lock `deps.lock` só serializa dois
      // ciclos concorrentes do MESMO runId, nunca protegeu contra o mesmo contato sendo
      // atingido por cadências DIFERENTES em sequência. Checado por último (mesma ordem de
      // `decideCadenceAction`): só vale a pena consultar quando o toque despacharia de
      // qualquer outro jeito.
      rateLimitBlock = await evaluateRateLimitForUpcomingTouch(deps.rateLimit, {
        organizationId,
        leadId: run.leadId,
        email: subject.email ?? null,
        channel: upcomingTouch.channel,
        now,
        policy: deps.rateLimitPolicy,
      });
    }

    const decision = decideCadenceAction(run, sequence, now, {
      isOptedOut: isOptedOutForUpcoming,
      hasLeadReplied,
      leadTimeZone,
      isWithinBusinessWindow: deps.isWithinBusinessWindow,
      rateLimitBlock,
    });

    if (decision.type === 'stop') {
      const stopped: CadenceRunState = applyStopDecision(run, decision.reason, now);
      await deps.runRepo.save(stopped);
      if (stopped !== run) {
        logger.info(
          {
            organizationId,
            runId,
            leadId: run.leadId,
            reason: decision.reason,
            status: stopped.status,
          },
          'Cadência encerrada.',
        );
      }
      return { run: stopped, decision };
    }

    if (decision.type === 'wait') {
      // Registra o bloqueio de rate limit UMA vez por "episódio" (nunca falha silenciosamente
      // — requisito da auditoria), não a cada tick do scheduler (5 min): sem essa deduplicação,
      // um contato bloqueado por horas acumularia uma linha de `CadenceTouchAttempt` por
      // ciclo. `isRedundantRateLimitSkip` compara com a ÚLTIMA tentativa já registrada para
      // este `touchOrder` — só grava de novo se o motivo mudou (ex.: de domínio para contato)
      // ou não havia registro ainda.
      const reason = decision.reason;
      // `channel-spacing` também é RateLimitBlockReason/CadenceSkipReason: sem
      // entrar aqui, o run ficava ativo e sem nenhuma tentativa registrada
      // explicando a espera de até 30 min entre canais — falha silenciosa,
      // diferente dos outros dois motivos de rate limit.
      if (
        (reason === 'contact-rate-limit' ||
          reason === 'domain-rate-limit' ||
          reason === 'channel-spacing') &&
        upcomingTouch &&
        !isRedundantRateLimitSkip(run, upcomingTouch.order, reason)
      ) {
        const skipped = recordTouchAttempt(run, sequence, upcomingTouch, now, {
          result: 'skipped',
          skipReason: reason,
        });
        await deps.runRepo.save(skipped);
        logger.warn(
          {
            organizationId,
            runId,
            leadId: run.leadId,
            touchOrder: upcomingTouch.order,
            channel: upcomingTouch.channel,
            reason,
          },
          'Toque de cadência bloqueado por rate limit — motivo registrado; cadência permanece ativa para nova tentativa no próximo ciclo elegível.',
        );
        return { run: skipped, decision };
      }
      return { run, decision };
    }

    // decision.type === 'dispatch'
    //
    // Auto-stop pós-resposta — janela residual fechada aqui (achado do relatório do supervisor):
    // a checagem de `hasLeadReplied` no início do ciclo e a chamada real ao canal
    // (`dispatcher.dispatch`) NÃO são atômicas — entre elas há várias leituras de banco
    // (opt-out, rate limit) durante as quais uma resposta do lead pode chegar, e as rotas
    // manuais de pause/stop (`cadence.routes.ts`) gravam direto no repositório sem passar pela
    // trava `deps.lock`. Antes de tocar o canal real, re-lê o run e re-checa a resposta: se o
    // run saiu de `active` ou o lead respondeu nesse intervalo, encerra/aguarda SEM despachar —
    // nenhum envio acontece depois do sinal de parada. A janela residual que sobra é apenas a
    // interna de `dispatcher.dispatch` (o envio real e o banco nunca são uma transação só),
    // reduzida ao mínimo possível sem introduzir lock distribuído novo.
    const freshRun = await deps.runRepo.findById(organizationId, runId);
    if (!freshRun) {
      // Run sumiu entre a leitura inicial e agora — nunca despachar às cegas.
      return { run, decision: { type: 'wait', reason: 'locked' } };
    }
    if (freshRun.status === 'paused') {
      return { run: freshRun, decision: { type: 'wait', reason: 'paused' } };
    }
    if (freshRun.status !== 'active') {
      // Já terminal por outro caminho (stop manual, policy-guardrail) — nada a despachar nem a gravar.
      return {
        run: freshRun,
        decision: { type: 'stop', reason: freshRun.stopReason ?? 'completed' },
      };
    }
    if (
      freshRun.organizationId !== organizationId ||
      freshRun.leadId !== run.leadId ||
      freshRun.sequenceId !== sequence.id ||
      freshRun.currentTouchOrder !== decision.touch.order
    ) {
      // O estado mudou fora da trava (ex.: toque já avançado por outro caminho). Despachar a
      // decisão velha duplicaria contato ou miraria outro lead/sequência — aguarda o próximo
      // ciclo decidir sobre o estado fresco.
      return { run: freshRun, decision: { type: 'wait', reason: 'locked' } };
    }
    // Opt-out/consentimento também é re-checado nesta janela: um descadastro registrado entre
    // a checagem inicial e o envio real tem precedência absoluta sobre o toque já decidido.
    const freshSubject = await deps.subjectResolver.resolve(organizationId, freshRun.leadId);
    if (await isOptedOut(deps.optOutRepo, organizationId, freshSubject, decision.touch.channel)) {
      const stopped: CadenceRunState = applyStopDecision(freshRun, 'opt-out', now);
      await deps.runRepo.save(stopped);
      logger.info(
        {
          organizationId,
          runId,
          leadId: freshRun.leadId,
          reason: 'opt-out',
          status: stopped.status,
        },
        'Cadência encerrada por opt-out detectado na re-verificação pré-envio.',
      );
      return { run: stopped, decision: { type: 'stop', reason: 'opt-out' } };
    }
    if (await deps.hasLeadReplied(organizationId, freshRun.leadId, freshRun.startedAt)) {
      const stopped: CadenceRunState = applyStopDecision(freshRun, 'lead-reply', now);
      await deps.runRepo.save(stopped);
      logger.info(
        {
          organizationId,
          runId,
          leadId: run.leadId,
          reason: 'lead-reply',
          status: stopped.status,
        },
        'Cadência encerrada por resposta do lead detectada na re-verificação pré-envio.',
      );
      return { run: stopped, decision: { type: 'stop', reason: 'lead-reply' } };
    }

    if (heartbeat.lost()) {
      // Posse da trava perdida (TTL expirou e outra réplica assumiu): despachar agora
      // duplicaria o toque. Aguarda o próximo ciclo decidir sobre o estado fresco.
      return { run: freshRun, decision: { type: 'wait', reason: 'locked' } };
    }
    const outcome = await deps.dispatcher.dispatch(decision.touch, freshRun);
    const updated = recordTouchAttempt(freshRun, sequence, decision.touch, now, {
      result: outcome.result,
      error: outcome.error ?? null,
      providerMessageId: outcome.providerMessageId ?? null,
    });
    try {
      await saveWithRetry(deps.runRepo, updated);
    } catch (persistErr: any) {
      // O canal já foi chamado de verdade (outcome já existe) — a gravação é que não
      // confirmou mesmo após retry. Log distinto e de alta severidade: sem isto, o próximo
      // ciclo simplesmente re-despacharia o mesmo toque para o mesmo lead, e ninguém saberia
      // por quê. Continua propagando o erro (não finge sucesso) para o chamador tratar como
      // falha de ciclo, mas o log abaixo é o que torna o risco de duplicidade observável.
      logger.error(
        {
          err: persistErr,
          organizationId,
          runId,
          leadId: run.leadId,
          touchOrder: decision.touch.order,
          channel: decision.touch.channel,
          dispatchResult: outcome.result,
        },
        'Toque de cadência despachado ao canal real, mas não foi possível persistir o resultado após retry — risco de reenvio duplicado no próximo ciclo. Requer verificação manual.',
      );
      throw persistErr;
    }

    logger.info(
      {
        organizationId,
        runId,
        leadId: run.leadId,
        touchOrder: decision.touch.order,
        channel: decision.touch.channel,
        result: outcome.result,
      },
      outcome.result === 'sent' ? 'Toque de cadência enviado.' : 'Toque de cadência falhou.',
    );

    return { run: updated, decision };
  } finally {
    heartbeat.stop();
    await lock.release();
  }
}

export async function advanceCadenceRunPendingTouch(
  deps: AdvanceCadenceRunDeps,
  organizationId: string,
  runId: string,
  sequence: CadenceSequenceDefinition,
  providerMessageId: string,
  now: Date,
  outcome: {
    result: 'sent' | 'failed';
    error?: string | null;
  },
): Promise<void> {
  const run = await deps.runRepo.findById(organizationId, runId);
  if (!run) return;

  // Trava contendida NÃO pode descartar a resolução em silêncio: o webhook do
  // provedor não tem retry garantido, e a tentativa ficaria `pending` até o
  // TTL de 24h convertê-la em `failed` — um toque de voz que FOI entregue
  // seria re-despachado (duplicado) ou avançado como falha. Quem segura a
  // trava neste run (ciclo do worker decidindo wait/locked, pause/stop
  // manual) libera em segundos; retry curto e limitado resolve a contenção
  // transitória sem segurar o webhook indefinidamente.
  let lock = await deps.lock.acquire(organizationId, runId);
  for (let attempt = 1; !lock.acquired && attempt <= 10; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    lock = await deps.lock.acquire(organizationId, runId);
  }
  if (!lock.acquired) {
    logger.error(
      { organizationId, runId, providerMessageId },
      'Toque pendente de cadência não resolvido: trava do run contendida após retries — resolução do webhook perdida até a expiração do pending.',
    );
    return;
  }
  const heartbeat = startLockHeartbeat(lock, organizationId, runId);

  try {
    // Mesma regra do ciclo principal: dentro da trava, reler antes de gravar — resolver sobre
    // o estado pré-trava sobrescreveria avanços feitos por outro ciclo/webhook nesse intervalo.
    const lockedRun = await deps.runRepo.findById(organizationId, runId);
    if (!lockedRun) return;
    if (lockedRun.organizationId !== organizationId || lockedRun.sequenceId !== sequence.id) {
      logger.warn(
        { organizationId, runId, providerMessageId },
        'Webhook de cadência ignorado: run inconsistente com a organização/sequência informadas.',
      );
      return;
    }
    const updated = resolvePendingTouchAttempt(
      lockedRun,
      sequence,
      providerMessageId,
      now,
      outcome,
    );
    if (heartbeat.lost()) {
      logger.error(
        { organizationId, runId, providerMessageId },
        'Trava perdida resolvendo toque pendente — gravação abortada para não sobrescrever outro ciclo.',
      );
      return;
    }
    if (updated !== lockedRun) {
      await saveWithRetry(deps.runRepo, updated);
      logger.info(
        { organizationId, runId, providerMessageId, result: outcome.result },
        'Toque pendente de cadência resolvido via webhook.',
      );
    }
  } finally {
    heartbeat.stop();
    await lock.release();
  }
}
