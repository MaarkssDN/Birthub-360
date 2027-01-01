/**
 * Voice Command Execution & Transactional Commit Processor
 * Bloqueador B-07: Comprovar execução de comandos de voz — resposta positiva só após commit no banco.
 * Squad 60 — Tito (Comandos de Voz e Ações)
 */

import { randomUUID } from 'node:crypto';
import { logger } from '../../../lib/logger.js';

export type VoiceCommandType =
  | 'create_lead'
  | 'update_deal_stage'
  | 'schedule_meeting'
  | 'log_activity'
  | 'generic_action';

export interface VoiceCommandPayload {
  commandId?: string;
  type: VoiceCommandType;
  organizationId: string;
  userId: string;
  actorRole?: 'viewer' | 'agent' | 'manager' | 'admin';
  parameters: Record<string, unknown>;
}

export interface VoiceCommandExecutionResult {
  commandId: string;
  type: VoiceCommandType;
  organizationId: string;
  success: boolean;
  confirmed: boolean;
  /** true quando o executor é uma simulação — NUNCA confirmado como execução real (B-07) */
  simulated?: boolean;
  /** Timeout: desfecho desconhecido — mutação pode concluir depois. */
  timedOut?: boolean;
  committedAt?: string;
  data?: unknown;
  error?: string;
}

export class VoiceCommandCommitError extends Error {
  public readonly commandId: string;
  public readonly commandType: VoiceCommandType;

  constructor(commandId: string, commandType: VoiceCommandType, causeMessage: string) {
    super(`Falha ao persistir comando de voz '${commandType}' no banco de dados: ${causeMessage}`);
    this.name = 'VoiceCommandCommitError';
    this.commandId = commandId;
    this.commandType = commandType;
  }
}

export interface DatabaseMutationRunner {
  mutate(organizationId: string, command: VoiceCommandPayload): Promise<unknown>;
  /**
   * true = executor de simulação/dry-run. Um runner simulado NUNCA pode
   * produzir confirmed: true — resposta honesta exige commit real (B-07).
   */
  readonly simulation?: boolean;
}

/**
 * Processador central de comandos de voz com garantia de confirmação atômica pós-commit.
 * REGRA INVIOLÁVEL: A UI/Voz NUNCA receberá confirmed: true se a mutação no banco falhar ou for revertida.
 * REGRA B-07 (simulação): executores marcados como simulation retornam falha honesta,
 * pois anunciar execução sem commit real é exatamente o bloqueador histórico.
 */
export async function executeVoiceCommandWithCommit(
  command: VoiceCommandPayload,
  dbRunner: DatabaseMutationRunner,
  options?: { timeoutMs?: number },
): Promise<VoiceCommandExecutionResult> {
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const commandId = command.commandId ?? randomUUID();

  if (dbRunner.simulation === true) {
    logger.warn(
      { commandId, type: command.type, organizationId: command.organizationId },
      'VoiceHub [B-07]: executor SIMULADO rejeitado — confirmação positiva exige commit real no banco.',
    );
    return {
      commandId,
      type: command.type,
      organizationId: command.organizationId,
      success: false,
      confirmed: false,
      simulated: true,
      error:
        'EXECUTOR_SIMULATION_NOT_ALLOWED: comando de voz exige executor real com commit no banco.',
    };
  }

  logger.info(
    {
      commandId,
      type: command.type,
      organizationId: command.organizationId,
      userId: command.userId,
    },
    'VoiceHub: iniciando processamento transacional de comando de voz',
  );

  try {
    // Executa a mutação persistente no banco de dados
    let timer: ReturnType<typeof setTimeout> | undefined;
    const mutationResult = await Promise.race([
      dbRunner.mutate(command.organizationId, command),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`EXECUTION_TIMEOUT_UNKNOWN após ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]).finally(() => clearTimeout(timer));

    const committedAt = new Date().toISOString();

    logger.info(
      { commandId, type: command.type, organizationId: command.organizationId, committedAt },
      'VoiceHub [B-07]: comando de voz persistido no banco com sucesso. Emitindo confirmação positiva.',
    );

    return {
      commandId,
      type: command.type,
      organizationId: command.organizationId,
      success: true,
      confirmed: true,
      committedAt,
      data: mutationResult,
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);

    logger.error(
      { err, commandId, type: command.type, organizationId: command.organizationId },
      'VoiceHub [B-07]: falha no commit do banco. Confirmação POSITIVA BLOQUEADA para prevenir estado fantasma.',
    );

    return {
      commandId,
      type: command.type,
      organizationId: command.organizationId,
      success: false,
      confirmed: false,
      timedOut: errorMessage.startsWith('EXECUTION_TIMEOUT_UNKNOWN'),
      error: errorMessage,
    };
  }
}
