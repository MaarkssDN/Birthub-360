/**
 * Voice Command Router — pipeline comando falado → autorização → confirmação → commit real
 * Squad 60 — Tito (Comandos de Voz e Ações)
 *
 * Vínculo comando→ferramenta executora (B-07):
 * - interpreta a transcrição (intent.parser);
 * - autoriza o ator por tipo de comando (permission.guard);
 * - exige confirmação ativa e válida para comandos críticos (confirmation.manager);
 * - executa SOMENTE via executor real vinculado — executor ausente ou simulado
 *   produz falha honesta, nunca falso positivo.
 *
 * STATUS (2026-11-24, Agente 64 — DEM-20261123-001): pipeline B-07 completo e
 * testado, porém SEM call-site de produção — contrato-futuro. A montagem
 * (endpoint HTTP/WS + registro de executores reais por tipo de comando)
 * depende de arquivos de outros donos (`src/lib/voice-hub/routes|controllers/**`
 * → Agente 60; `src/bootstrap/routes.ts` → Agente 22; executores de mutação →
 * domínio CRM). Proposta de wiring completa em
 * `.agents/handoffs/squad-60/64-para-60-voice-commands-wiring.md`.
 * Contrato do consumidor (o que o call-site futuro DEVE respeitar) está
 * coberto por `tests/unit/features/voice-hub/voiceCommandContract.test.ts`.
 */

import { randomUUID } from 'node:crypto';
import { logger } from '../../../lib/logger.js';
import {
  type DatabaseMutationRunner,
  executeVoiceCommandWithCommit,
  type VoiceCommandExecutionResult,
  type VoiceCommandPayload,
  type VoiceCommandType,
} from './command.processor.js';
import { VoiceCommandConfirmationManager } from './confirmation.manager.js';
import { parseVoiceTranscript } from './intent.parser.js';
import { authorizeVoiceCommand, type VoiceCommandActor } from './permission.guard.js';

/** Comandos que exigem confirmação ativa do usuário antes de executar (B-07). */
export const CRITICAL_VOICE_COMMANDS: ReadonlySet<VoiceCommandType> = new Set([
  'update_deal_stage',
  'schedule_meeting',
  'generic_action',
]);

export type VoiceCommandRouterStatus =
  | 'executed'
  | 'failed'
  | 'needs_confirmation'
  | 'confirmation_cancelled'
  | 'confirmation_expired'
  | 'confirmation_denied'
  | 'denied'
  | 'ambiguous'
  | 'incomplete'
  | 'unrecognized'
  | 'executor_not_bound';

export interface VoiceCommandRouterResult {
  status: VoiceCommandRouterStatus;
  commandId?: string;
  type?: VoiceCommandType;
  organizationId: string;
  /** Resultado do commit real quando status === 'executed' | 'failed' */
  execution?: VoiceCommandExecutionResult;
  confirmationId?: string;
  expiresAt?: string;
  /**
   * Store compartilhado configurado, mas indisponível em get/claim/set:
   * a garantia de idempotência valeu só nesta instância (fail-open local).
   * Sucesso sem claim comprovado nunca é silencioso nem indistinguível.
   */
  idempotencyDegraded?: boolean;
  reason?: string;
  candidates?: VoiceCommandType[];
  missingSlots?: string[];
}

export interface VoiceCommandRequest {
  transcript: string;
  actor: VoiceCommandActor;
  commandId?: string;
  /**
   * Decisão do usuário sobre uma confirmação pendente.
   * Quando presente, o transcript é irrelevante: o comando pendente original
   * é o que será executado (ou cancelado).
   * 'confirm' consome o token (uso único) e executa.
   * 'cancel' descarta sem executar.
   */
  confirmation?: { confirmationId: string; decision: 'confirm' | 'cancel' };
}

export type VoiceCommandExecutorRegistry = Partial<
  Record<VoiceCommandType, DatabaseMutationRunner>
>;

export interface VoiceIdempotencyEntry {
  fingerprint: string;
  result: VoiceCommandRouterResult;
}

/** Resultado concluído compartilhado entre instâncias (ex.: Redis). */
export interface VoiceIdempotencyStore {
  get(key: string): Promise<VoiceIdempotencyEntry | undefined>;
  set(key: string, entry: VoiceIdempotencyEntry, ttlMs: number): Promise<void>;
  /**
   * Claim atômico de execução (SET NX): token de posse, ou false = outra
   * instância executando. O token prova a posse: renovação e liberação só
   * valem para o dono — claim expirado e readquirido por outra instância
   * nunca é renovado/apagado pelo dono anterior.
   */
  claim?(key: string, ttlMs: number): Promise<string | false>;
  /** Renova o TTL somente se o token ainda for o dono; false = claim perdido. */
  renew?(key: string, token: string, ttlMs: number): Promise<boolean>;
  release?(key: string, token?: string): Promise<void>;
  /** Remove resultado obsoleto (ex.: needs_confirmation já resolvido/expirado). */
  delete?(key: string): Promise<void>;
}

export interface VoiceCommandRouterOptions {
  executors: VoiceCommandExecutorRegistry;
  confirmations?: VoiceCommandConfirmationManager;
  idempotencyStore?: VoiceIdempotencyStore;
  /** TTL do claim de execução; renovado periodicamente enquanto executa. */
  claimTtlMs?: number;
  claimRenewIntervalMs?: number;
}

function baseResult(
  status: VoiceCommandRouterStatus,
  organizationId: string,
  extra?: Partial<VoiceCommandRouterResult>,
): VoiceCommandRouterResult {
  return { status, organizationId, ...extra };
}

function resolveExecutor(
  executors: VoiceCommandExecutorRegistry,
  type: VoiceCommandType,
  organizationId: string,
):
  | { ok: true; executor: DatabaseMutationRunner }
  | { ok: false; failure: VoiceCommandRouterResult } {
  const executor = executors[type];
  if (!executor) {
    logger.error(
      { type, organizationId },
      'VoiceHub: nenhum executor real vinculado para o comando de voz',
    );
    return {
      ok: false,
      failure: baseResult('executor_not_bound', organizationId, {
        type,
        reason: `Nenhum executor real configurado para o comando '${type}'.`,
      }),
    };
  }
  return { ok: true, executor };
}

async function runExecution(
  command: VoiceCommandPayload,
  executor: DatabaseMutationRunner,
  organizationId: string,
): Promise<VoiceCommandRouterResult> {
  const execution = await executeVoiceCommandWithCommit(command, executor);
  return {
    status: execution.success ? 'executed' : 'failed',
    commandId: command.commandId,
    type: command.type,
    organizationId,
    execution,
  };
}

export function createVoiceCommandRouter(options: VoiceCommandRouterOptions) {
  const confirmations = options.confirmations ?? new VoiceCommandConfirmationManager();
  // Idempotência por commandId explícito do cliente: retry (inclusive
  // concorrente) com mesmo tenant+usuário+commandId+fingerprint devolve o
  // mesmo resultado sem reexecutar. Residual: cache em processo — a garantia
  // transacional definitiva exige unique (organizationId, commandId) no banco.
  const idempotent = new Map<
    string,
    { fingerprint: string; expiresAt: number; result: Promise<VoiceCommandRouterResult> }
  >();
  const IDEMPOTENCY_TTL_MS = 10 * 60_000;
  const IDEMPOTENCY_MAX = 1_000;

  function idempotencyKey(organizationId: string, userId: string, commandId: string): string {
    return `${organizationId}:${userId}:${commandId}`;
  }

  /**
   * Publica o desfecho final de um comando confirmado sob o commandId
   * original. Sem isso, o retry do comando devolvia o `needs_confirmation`
   * obsoleto (TTL de idempotência 10min > TTL de confirmação 120s) mesmo
   * após execução/cancelamento — estado falso para o cliente.
   * Falha comum não é cacheada (retry legítimo pode tentar de novo): nesse
   * caso o `needs_confirmation` obsoleto é removido para gerar nova pendência.
   */
  /** Falha do store compartilhado é observável: log + degradação declarada. */
  function logStoreFailure(op: string, commandId: string | undefined, err: unknown): void {
    logger.warn(
      {
        commandId,
        op,
        error: err instanceof Error ? err.message : String(err),
      },
      'VoiceHub: store compartilhado de idempotência indisponível — garantia só nesta instância (fail-open local declarado).',
    );
  }

  const CLAIM_TTL_MS = options.claimTtlMs ?? 60_000;
  const CLAIM_RENEW_MS = options.claimRenewIntervalMs ?? 20_000;

  /**
   * Renova o claim enquanto a execução durar: executor que excede o TTL
   * não perde a posse para um retry concorrente em outra instância.
   * Renovação recusada/falha não aborta a execução (sem cancelamento no
   * executor), mas degrada a garantia de forma declarada via onDegraded.
   */
  function startClaimRenewal(
    key: string,
    token: string,
    commandId: string | undefined,
    onDegraded: () => void,
  ): () => Promise<void> {
    const renew = options.idempotencyStore?.renew;
    if (!renew) {
      // Claim sem renovação: execução longa volta a ficar desprotegida.
      onDegraded();
      return async () => {};
    }
    let lastRenew: Promise<void> | undefined;
    const timer = setInterval(() => {
      lastRenew = renew(key, token, CLAIM_TTL_MS)
        .then((renewed) => {
          if (!renewed) {
            onDegraded();
            logger.warn(
              { commandId },
              'VoiceHub: claim de idempotência perdido durante a execução — garantia degradada declarada.',
            );
          }
        })
        .catch((err) => {
          onDegraded();
          logStoreFailure('renew', commandId, err);
        });
    }, CLAIM_RENEW_MS);
    timer.unref?.();
    return async () => {
      clearInterval(timer);
      await lastRenew;
    };
  }

  /** Retorna true se a publicação no store compartilhado degradou. */
  async function publishConfirmationOutcome(
    command: VoiceCommandPayload,
    result: VoiceCommandRouterResult,
  ): Promise<boolean> {
    if (!command.commandId) return false;
    const key = idempotencyKey(command.organizationId, command.userId, command.commandId);
    const cacheable =
      result.status === 'executed' || (result.status === 'failed' && result.execution?.timedOut);
    if (!cacheable) {
      idempotent.delete(key);
      try {
        await options.idempotencyStore?.delete?.(key);
        return false;
      } catch (err) {
        logStoreFailure('delete', command.commandId, err);
        return true;
      }
    }
    const fingerprint = JSON.stringify({ type: command.type, parameters: command.parameters });
    idempotent.set(key, {
      fingerprint,
      expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      result: Promise.resolve(result),
    });
    try {
      await options.idempotencyStore?.set(key, { fingerprint, result }, IDEMPOTENCY_TTL_MS);
      return false;
    } catch (err) {
      logStoreFailure('set', command.commandId, err);
      return true;
    }
  }

  /** needs_confirmation cacheado cuja pendência já não existe é obsoleto. */
  async function isStaleNeedsConfirmation(result: VoiceCommandRouterResult): Promise<boolean> {
    if (result.status !== 'needs_confirmation' || !result.confirmationId) return false;
    return (await confirmations.peek(result.confirmationId)) === undefined;
  }

  /**
   * Resolve uma decisão de confirmação (confirm/cancel) sem depender do
   * transcript falado — o comando pendente original é o alvo da decisão.
   */
  async function resolveConfirmation(
    request: VoiceCommandRequest,
  ): Promise<VoiceCommandRouterResult | undefined> {
    const decision = request.confirmation;
    if (!decision) return undefined;

    const { actor } = request;

    if (decision.decision === 'cancel') {
      const pending = await confirmations.peek(decision.confirmationId);
      if (
        pending &&
        (pending.command.organizationId !== actor.organizationId ||
          pending.command.userId !== actor.userId)
      ) {
        return baseResult('confirmation_denied', actor.organizationId, {
          confirmationId: decision.confirmationId,
          reason: 'Confirmação emitida para outro usuário/organização. Cancelamento bloqueado.',
        });
      }
      await confirmations.cancel(decision.confirmationId);
      const degraded = pending
        ? await publishConfirmationOutcome(pending.command, {
            status: 'confirmation_cancelled',
            organizationId: actor.organizationId,
          })
        : false;
      return baseResult('confirmation_cancelled', actor.organizationId, {
        confirmationId: decision.confirmationId,
        ...(degraded ? { idempotencyDegraded: true } : {}),
        reason: 'Confirmação cancelada pelo usuário. Nenhuma ação foi executada.',
      });
    }

    const consumed = await confirmations.consume(decision.confirmationId); // uso único

    if (consumed.status === 'not_found') {
      return baseResult('confirmation_expired', actor.organizationId, {
        confirmationId: decision.confirmationId,
        reason: 'Confirmação inexistente ou já utilizada. Execução bloqueada.',
      });
    }
    if (consumed.status === 'expired') {
      return baseResult('confirmation_expired', actor.organizationId, {
        type: consumed.pending.command.type,
        confirmationId: decision.confirmationId,
        reason: 'Confirmação expirada. Refaça o comando para gerar nova confirmação.',
      });
    }

    const pendingCommand = consumed.pending.command;

    // Tenancy binding (revisão Silas A2): a confirmação só pode ser usada por
    // um ator do MESMO tenant E do MESMO usuário que originou o comando.
    // Sem isso, um confirmationId válido poderia disparar mutação em outro tenant.
    if (pendingCommand.organizationId !== actor.organizationId) {
      logger.warn(
        {
          commandId: pendingCommand.commandId,
          type: pendingCommand.type,
          confirmationId: decision.confirmationId,
          pendingOrganizationId: pendingCommand.organizationId,
          actorOrganizationId: actor.organizationId,
        },
        'VoiceHub [B-07]: confirmação rejeitada — organização do ator difere da organização criadora',
      );
      return baseResult('confirmation_denied', actor.organizationId, {
        commandId: pendingCommand.commandId,
        type: pendingCommand.type,
        confirmationId: decision.confirmationId,
        reason: 'Confirmação não pertence à organização do ator. Execução bloqueada.',
      });
    }

    if (pendingCommand.userId !== actor.userId) {
      logger.warn(
        {
          commandId: pendingCommand.commandId,
          type: pendingCommand.type,
          confirmationId: decision.confirmationId,
          pendingUserId: pendingCommand.userId,
          actorUserId: actor.userId,
        },
        'VoiceHub [B-07]: confirmação rejeitada — usuário do ator difere do usuário criador',
      );
      return baseResult('confirmation_denied', actor.organizationId, {
        commandId: pendingCommand.commandId,
        type: pendingCommand.type,
        confirmationId: decision.confirmationId,
        reason:
          'Confirmação emitida para outro usuário. Somente o criador do comando pode confirmá-lo.',
      });
    }

    // Autorização revalidada no momento da confirmação (ator/papel podem ter mudado).
    const authorization = authorizeVoiceCommand(actor, pendingCommand.type);
    if (!authorization.allowed) {
      logger.warn(
        { commandId: pendingCommand.commandId, type: pendingCommand.type, userId: actor.userId },
        'VoiceHub: confirmação de comando crítico negada por autorização',
      );
      return baseResult('confirmation_denied', actor.organizationId, {
        commandId: pendingCommand.commandId,
        type: pendingCommand.type,
        confirmationId: decision.confirmationId,
        reason: authorization.reason,
      });
    }

    const bound = resolveExecutor(options.executors, pendingCommand.type, actor.organizationId);
    if (!bound.ok) {
      return { ...bound.failure, confirmationId: decision.confirmationId };
    }

    logger.info(
      {
        commandId: pendingCommand.commandId,
        type: pendingCommand.type,
        confirmationId: decision.confirmationId,
      },
      'VoiceHub [B-07]: confirmação ativa válida — executando comando crítico',
    );

    // Claim também na execução confirmada (renovado enquanto durar): sem
    // ele, retry do comando original durante execução longa gerava nova
    // confirmação e uma segunda mutação do mesmo commandId.
    const store = options.idempotencyStore;
    let claimToken: string | undefined;
    let claimDegraded = false;
    if (pendingCommand.commandId && store?.claim) {
      const key = idempotencyKey(
        pendingCommand.organizationId,
        pendingCommand.userId,
        pendingCommand.commandId,
      );
      const claimed = await store.claim(key, CLAIM_TTL_MS).catch((err) => {
        claimDegraded = true;
        logStoreFailure('claim', pendingCommand.commandId, err);
        return undefined;
      });
      if (claimed === false) {
        return baseResult('failed', actor.organizationId, {
          commandId: pendingCommand.commandId,
          type: pendingCommand.type,
          confirmationId: decision.confirmationId,
          reason: 'Comando já em processamento em outra instância. Aguarde e tente novamente.',
        });
      }
      claimToken = claimed;
    }
    const claimKey = pendingCommand.commandId
      ? idempotencyKey(
          pendingCommand.organizationId,
          pendingCommand.userId,
          pendingCommand.commandId,
        )
      : undefined;
    const stopRenewal =
      claimKey && claimToken
        ? startClaimRenewal(claimKey, claimToken, pendingCommand.commandId, () => {
            claimDegraded = true;
          })
        : undefined;
    try {
      const result = await runExecution(pendingCommand, bound.executor, actor.organizationId);
      const degraded = (await publishConfirmationOutcome(pendingCommand, result)) || claimDegraded;
      return degraded ? { ...result, idempotencyDegraded: true } : result;
    } finally {
      await stopRenewal?.();
      if (claimKey && claimToken) {
        await store
          ?.release?.(claimKey, claimToken)
          .catch((err) => logStoreFailure('release', pendingCommand.commandId, err));
      }
    }
  }

  async function processVoiceCommand(
    request: VoiceCommandRequest,
  ): Promise<VoiceCommandRouterResult> {
    const { actor } = request;

    // 0. Decisão de confirmação tem precedência sobre qualquer transcript.
    const confirmationResult = await resolveConfirmation(request);
    if (confirmationResult) return confirmationResult;

    // 1. Interpretação da intenção — nunca executa nada por si só.
    const parsed = parseVoiceTranscript(request.transcript);

    if (parsed.status === 'unrecognized') {
      return baseResult('unrecognized', actor.organizationId, {
        reason: parsed.reason,
      });
    }
    if (parsed.status === 'ambiguous') {
      return baseResult('ambiguous', actor.organizationId, {
        candidates: parsed.candidates,
        reason: parsed.reason,
      });
    }
    if (parsed.status === 'incomplete' || !parsed.intent) {
      return baseResult('incomplete', actor.organizationId, {
        type: parsed.intent?.type,
        missingSlots: parsed.missingSlots,
        reason: parsed.reason,
      });
    }

    const { type, parameters } = parsed.intent;
    const commandId = request.commandId ?? randomUUID();

    if (request.commandId) {
      const key = idempotencyKey(actor.organizationId, actor.userId, request.commandId);
      const fingerprint = JSON.stringify({ type, parameters });
      const now = Date.now();
      for (const [k, entry] of idempotent) {
        if (entry.expiresAt <= now) idempotent.delete(k);
      }
      // Fail-open local preservado (disponibilidade), mas nunca silencioso:
      // qualquer falha do store compartilhado marca o resultado como degradado.
      let degraded = false;
      const store = options.idempotencyStore;
      // Resultado concluído em outra instância (store compartilhado).
      if (store && !idempotent.has(key)) {
        const shared = await store.get(key).catch((err) => {
          degraded = true;
          logStoreFailure('get', commandId, err);
          return undefined;
        });
        if (shared) {
          if (shared.fingerprint !== fingerprint) {
            return baseResult('failed', actor.organizationId, {
              commandId,
              type,
              reason: 'commandId já utilizado com comando diferente. Execução bloqueada.',
            });
          }
          if (!(await isStaleNeedsConfirmation(shared.result))) {
            return shared.result;
          }
          // Pendência já resolvida/expirada: resultado obsoleto sai do store
          // e o retry gera nova confirmação em vez de repetir estado falso.
          await store.delete?.(key).catch((err) => {
            degraded = true;
            logStoreFailure('delete', commandId, err);
          });
        }
      }
      const prior = idempotent.get(key);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          return baseResult('failed', actor.organizationId, {
            commandId,
            type,
            reason: 'commandId já utilizado com comando diferente. Execução bloqueada.',
          });
        }
        const priorResult = await prior.result;
        if (!(await isStaleNeedsConfirmation(priorResult))) {
          return priorResult;
        }
        idempotent.delete(key);
        await store?.delete?.(key).catch((err) => {
          degraded = true;
          logStoreFailure('delete', commandId, err);
        });
      }
      // Claim entre instâncias: só uma executa; a outra não duplica a mutação.
      // Claim indisponível = fail-open local DECLARADO, não claim comprovado.
      let claimToken: string | undefined;
      let claimed: string | false | undefined;
      if (store?.claim) {
        claimed = await store.claim(key, CLAIM_TTL_MS).catch((err) => {
          degraded = true;
          logStoreFailure('claim', commandId, err);
          return undefined;
        });
        if (claimed === false) {
          const shared = await store.get(key).catch((err) => {
            logStoreFailure('get', commandId, err);
            return undefined;
          });
          if (shared && shared.fingerprint === fingerprint) return shared.result;
          return baseResult('failed', actor.organizationId, {
            commandId,
            type,
            reason: 'Comando já em processamento em outra instância. Aguarde e tente novamente.',
          });
        }
      }
      claimToken = typeof claimed === 'string' ? claimed : undefined;
      if (idempotent.size >= IDEMPOTENCY_MAX) {
        const oldest = idempotent.keys().next().value;
        if (oldest) idempotent.delete(oldest);
      }
      const stopRenewal = claimToken
        ? startClaimRenewal(key, claimToken, commandId, () => {
            degraded = true;
          })
        : undefined;
      const releaseClaim = async (): Promise<void> => {
        await stopRenewal?.();
        if (claimToken) {
          await store
            ?.release?.(key, claimToken)
            .catch((err) => logStoreFailure('release', commandId, err));
        }
      };
      const resultPromise = (async (): Promise<VoiceCommandRouterResult> => {
        try {
          const r = await executeParsed();
          // Falha não fica cacheada: retry legítimo pode tentar de novo.
          if (
            (r.status === 'failed' && !r.execution?.timedOut) ||
            r.status === 'executor_not_bound'
          ) {
            idempotent.delete(key);
            await releaseClaim();
          } else {
            // Publica o resultado concluído para retry em outra instância;
            // falha de publicação degrada a garantia e é declarada.
            try {
              await store?.set(key, { fingerprint, result: r }, IDEMPOTENCY_TTL_MS);
            } catch (err) {
              degraded = true;
              logStoreFailure('set', commandId, err);
            } finally {
              await releaseClaim();
            }
          }
          return degraded ? { ...r, idempotencyDegraded: true } : r;
        } catch (err) {
          idempotent.delete(key);
          await releaseClaim();
          throw err;
        }
      })();
      idempotent.set(key, {
        fingerprint,
        expiresAt: now + IDEMPOTENCY_TTL_MS,
        result: resultPromise,
      });
      return resultPromise;
    }
    return executeParsed();

    async function executeParsed(): Promise<VoiceCommandRouterResult> {
      // 2. Autorização por comando — nunca enfraquecer.
      const authorization = authorizeVoiceCommand(actor, type);
      if (!authorization.allowed) {
        logger.warn(
          { commandId, type, userId: actor.userId, organizationId: actor.organizationId },
          'VoiceHub: comando de voz negado por autorização',
        );
        return baseResult('denied', actor.organizationId, {
          commandId,
          type,
          reason: authorization.reason,
        });
      }

      const command: VoiceCommandPayload = {
        commandId,
        type,
        organizationId: actor.organizationId,
        userId: actor.userId,
        actorRole: actor.role,
        parameters,
      };

      // 3. Vínculo comando→executor: ausência de executor real é falha honesta.
      const bound = resolveExecutor(options.executors, type, actor.organizationId);
      if (!bound.ok) {
        return { ...bound.failure, commandId };
      }

      // 4. Confirmação ativa para comandos críticos.
      if (CRITICAL_VOICE_COMMANDS.has(type)) {
        const pending = await confirmations.create(command);
        logger.info(
          {
            commandId,
            type,
            confirmationId: pending.confirmationId,
            organizationId: actor.organizationId,
          },
          'VoiceHub [B-07]: comando crítico aguardando confirmação ativa do usuário',
        );
        return baseResult('needs_confirmation', actor.organizationId, {
          commandId,
          type,
          confirmationId: pending.confirmationId,
          expiresAt: pending.expiresAt,
          reason: `Ação crítica '${type}' requer confirmação explícita do usuário antes de executar.`,
        });
      }

      // 5. Comandos não críticos executam diretamente — resposta só após commit real.
      return runExecution(command, bound.executor, actor.organizationId);
    }
  }

  return { processVoiceCommand, confirmations };
}
