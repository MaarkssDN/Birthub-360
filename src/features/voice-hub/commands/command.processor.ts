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

/**
 * Prova verificável do commit devolvida pelo executor (B-07): referência
 * concreta ao registro persistido/afetado. Sem isso não há confirmação —
 * resolver a promise não prova que algo foi gravado.
 */
export interface VoiceCommandEvidence {
  /** Campo do resultado que carrega a prova (ex.: 'id', 'activityId', 'count'). */
  field: string;
  /** Valor da prova: identificador do registro ou nº de linhas afetadas. */
  ref: string | number;
}

export interface VoiceCommandExecutionResult {
  commandId: string;
  type: VoiceCommandType;
  organizationId: string;
  success: boolean;
  confirmed: boolean;
  /** Presente somente quando confirmed === true: a prova do commit (B-07). */
  evidence?: VoiceCommandEvidence;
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
  /**
   * Deve resolver com a prova do commit: objeto com id do registro
   * persistido (id/activityId/leadId/…) ou nº de linhas afetadas > 0
   * (count/affected/…). Resolver sem prova = falha honesta (B-07).
   */
  mutate(organizationId: string, command: VoiceCommandPayload): Promise<unknown>;
  /**
   * true = executor de simulação/dry-run. Um runner simulado NUNCA pode
   * produzir confirmed: true — resposta honesta exige commit real (B-07).
   */
  readonly simulation?: boolean;
}

const EVIDENCE_ID_FIELDS = [
  'id',
  'activityId',
  'leadId',
  'dealId',
  'entityId',
  'recordId',
  'meetingId',
  'taskId',
] as const;

const EVIDENCE_COUNT_FIELDS = ['count', 'affected', 'affectedRows', 'updated', 'created'] as const;

/**
 * Extrai a prova verificável do resultado do executor, ou undefined quando
 * não há prova. Negativos explícitos vencem qualquer campo positivo:
 * executor que resolve `undefined`/`null`/`false`, `{ success: false }`,
 * `{ count: 0 }` ou `{ simulated: true }` (sem a marca `simulation` no
 * runner) NÃO executou nada comprovável — confirmar seria o B-07.
 * Um `status: 'ok'` solto também não é prova: é afirmação, não evidência.
 */
export function extractVoiceCommandEvidence(result: unknown): VoiceCommandEvidence | undefined {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return undefined;
  const record = result as Record<string, unknown>;
  if (
    record.success === false ||
    record.confirmed === false ||
    record.executed === false ||
    record.simulated === true ||
    (typeof record.error === 'string' && record.error.trim().length > 0)
  ) {
    return undefined;
  }
  for (const field of EVIDENCE_COUNT_FIELDS) {
    const value = record[field];
    if (typeof value === 'number' && Number.isFinite(value)) {
      // count: 0 = nenhuma linha afetada: a mutação não aconteceu.
      return value > 0 ? { field, ref: value } : undefined;
    }
  }
  for (const field of EVIDENCE_ID_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value.trim().length > 0) return { field, ref: value.trim() };
    if (typeof value === 'number' && Number.isFinite(value) && value !== 0) {
      return { field, ref: value };
    }
  }
  // Resultado aninhado comum (ex.: { data: { id } }): a prova continua exigida.
  if (record.data && typeof record.data === 'object' && !Array.isArray(record.data)) {
    return extractVoiceCommandEvidence(record.data);
  }
  return undefined;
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

    // B-07: resolver a promise não é prova. Sem evidência verificável do
    // commit (id do registro ou linhas afetadas), a confirmação positiva
    // é bloqueada — anunciar execução sem prova é o bloqueador.
    const evidence = extractVoiceCommandEvidence(mutationResult);
    if (!evidence) {
      logger.error(
        { commandId, type: command.type, organizationId: command.organizationId },
        'VoiceHub [B-07]: executor resolveu sem evidência verificável de commit. Confirmação POSITIVA BLOQUEADA.',
      );
      return {
        commandId,
        type: command.type,
        organizationId: command.organizationId,
        success: false,
        confirmed: false,
        simulated:
          typeof mutationResult === 'object' &&
          mutationResult !== null &&
          (mutationResult as Record<string, unknown>).simulated === true
            ? true
            : undefined,
        error:
          'EXECUTION_EVIDENCE_MISSING: executor não devolveu prova verificável do commit (id do registro ou linhas afetadas).',
        data: mutationResult,
      };
    }

    const committedAt = new Date().toISOString();

    logger.info(
      {
        commandId,
        type: command.type,
        organizationId: command.organizationId,
        committedAt,
        evidenceField: evidence.field,
      },
      'VoiceHub [B-07]: comando de voz persistido no banco com evidência. Emitindo confirmação positiva.',
    );

    return {
      commandId,
      type: command.type,
      organizationId: command.organizationId,
      success: true,
      confirmed: true,
      evidence,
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
