import { type AuditAction, AuditService } from '../../lib/audit/audit.service.js';
import { logger } from '../../lib/logger.js';
import { fromPrismaLeadStatus, toPrismaLeadStatus } from '../../lib/enumMap.js';
import { prisma } from '../../lib/prisma.js';
import { assertLeadInTenant } from '../../lib/tenantFkGuard.js';
import { LEAD_STATUS } from '../../lib/zod.js';
import { recordOptOut } from '../integrations/birth-voice/callSuppression.service.js';
import type {
  VoiceCommandExecutionResult,
  VoiceCommandRequest,
  VoiceCommandType,
} from './types.js';

/**
 * VoiceCommandExecutorService
 *
 * Eliminates B-07 ("Comando de voz que afirma executar ação sem executá-la"):
 * Guarantees that any action / command declared by the AI Voice Agent
 * (e.g., schedule meeting, qualify lead, trigger opt-out) is actually
 * validated, executed against the database/business layer, and audited.
 */
const CONFIRMATION_REQUIRED: ReadonlySet<VoiceCommandType> = new Set([
  'QUALIFY_LEAD',
  'OPT_OUT',
  'UPDATE_STATUS',
  'HANGUP',
]);

// Texto livre do comando: só string entra, aparada e limitada — objeto ou
// texto ilimitado não vira observação da atividade.
function boundedText(value: unknown, fallback: string, max: number): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

export class VoiceCommandExecutorService {
  private readonly timeoutMs: number;
  constructor(timeoutMs = 15_000) {
    // Timeout inválido (NaN/negativo/fracionário) viraria desfecho imediato
    // ou imprevisível: cai no padrão honesto.
    this.timeoutMs = Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60_000 ? timeoutMs : 15_000;
  }

  /** Timeout honesto: desfecho desconhecido, nunca sucesso presumido. */
  async executeCommand(command: VoiceCommandRequest): Promise<VoiceCommandExecutionResult> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.executeCommandInternal(command),
        new Promise<VoiceCommandExecutionResult>((resolve) => {
          timer = setTimeout(
            () =>
              resolve(
                this.fail(
                  command,
                  'Tempo de execução excedido; desfecho desconhecido, verifique antes de repetir.',
                  'EXECUTION_TIMEOUT_UNKNOWN',
                ),
              ),
            this.timeoutMs,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private fail(
    command: VoiceCommandRequest,
    message: string,
    error: string,
  ): VoiceCommandExecutionResult {
    return {
      commandId: command.id,
      type: command.type,
      executed: false,
      verified: false,
      message,
      error,
    };
  }

  /** Lead precisa existir DENTRO do tenant antes de qualquer mutação/atividade. */
  private async leadInTenant(organizationId: string, leadId: string): Promise<boolean> {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { id: true },
    });
    return lead !== null;
  }

  /** Idempotência por marcador de comando já persistido (retry não duplica atividade). */
  private async priorActivity(command: VoiceCommandRequest) {
    return prisma.activity.findFirst({
      where: {
        organizationId: command.organizationId,
        observations: { contains: `[voice-command-id: ${command.id}]` },
      },
      select: { id: true },
    });
  }

  /**
   * Executes a voice command against real backend business logic.
   * Ações destrutivas/irreversíveis exigem `parameters.confirmed === true`,
   * que o chamador só deve definir após confirmação ativa do usuário.
   */
  private async executeCommandInternal(
    command: VoiceCommandRequest,
  ): Promise<VoiceCommandExecutionResult> {
    logger.info(
      {
        commandId: command.id,
        sessionId: command.sessionId,
        type: command.type,
        organizationId: command.organizationId,
        leadId: command.leadId,
      },
      '[VoiceCommandExecutor] Executing real voice command',
    );

    // Comandos que gravam Activity com o leadId do comando: a FK Activity.leadId
    // é simples (sem amarra de tenant no banco), então lead de outra organização
    // é rejeitado antes de qualquer escrita — sem afirmar execução (B-07).
    if (
      command.leadId &&
      (command.type === 'SCHEDULE_MEETING' ||
        command.type === 'QUALIFY_LEAD' ||
        command.type === 'SEND_PROPOSAL')
    ) {
      try {
        await assertLeadInTenant(command.organizationId, command.leadId);
      } catch {
        return {
          commandId: command.id,
          type: command.type,
          executed: false,
          verified: false,
          message: 'Lead vinculado não encontrado nesta organização.',
          error: 'LEAD_NOT_IN_TENANT',
        };
      }
    }

    try {
      if (!command.id?.trim() || command.id.length > 200 || !command.type?.trim() || command.type.length > 100 || !command.organizationId?.trim() || command.organizationId.length > 200 || (command.leadId !== undefined && command.leadId !== null && (!String(command.leadId).trim() || String(command.leadId).length > 200)) || !command.parameters || typeof command.parameters !== 'object' || Object.keys(command.parameters).length > 50 || Object.keys(command.parameters).some((k) => k.length > 200) || Object.values(command.parameters).some((v) => typeof v === 'number' && !Number.isFinite(v)) || (command.sessionId !== undefined && command.sessionId !== null && (!String(command.sessionId).trim() || String(command.sessionId).length > 200))) {
        return this.fail(command, 'ID de comando inválido.', 'INVALID_COMMAND_ID');
      }
      if (CONFIRMATION_REQUIRED.has(command.type) && command.parameters.confirmed !== true) {
        return this.fail(
          command,
          `Ação '${command.type}' requer confirmação ativa do usuário antes de executar.`,
          'CONFIRMATION_REQUIRED',
        );
      }
      switch (command.type) {
        case 'SCHEDULE_MEETING':
          return await this.handleScheduleMeeting(command);

        case 'QUALIFY_LEAD':
          return await this.handleQualifyLead(command);

        case 'UPDATE_STATUS':
          return await this.handleUpdateStatus(command);

        case 'OPT_OUT':
          return await this.handleOptOut(command);

        case 'SEND_PROPOSAL':
          return await this.handleSendProposal(command);

        case 'TRANSFER_CALL':
          return await this.handleTransferCall(command);

        case 'HANGUP':
          return {
            commandId: command.id,
            type: 'HANGUP',
            executed: true,
            // O encerramento real é feito pelo bridge após este retorno.
            verified: false,
            message:
              'Comando de encerramento de chamada registrado; encerramento a cargo do bridge.',
          };

        default: {
          const exhaustiveCheck: never = command.type;
          return {
            commandId: command.id,
            type: command.type as VoiceCommandType,
            executed: false,
            verified: false,
            message: `Tipo de comando de voz não suportado: ${String(exhaustiveCheck)}`,
            error: 'UNSUPPORTED_COMMAND_TYPE',
          };
        }
      }
    } catch (err: any) {
      logger.error(
        { err, commandId: command.id, type: command.type },
        '[VoiceCommandExecutor] Falha na execução do comando de voz',
      );
      return {
        commandId: command.id,
        type: command.type,
        executed: false,
        verified: false,
        message: `Falha ao executar ação de voz: ${err?.message || String(err)}`,
        error: err?.message || 'UNKNOWN_EXECUTION_ERROR',
      };
    }
  }

  private async handleScheduleMeeting(
    command: VoiceCommandRequest,
  ): Promise<VoiceCommandExecutionResult> {
    const { organizationId, leadId, parameters } = command;
    if (!leadId) {
      return {
        commandId: command.id,
        type: 'SCHEDULE_MEETING',
        executed: false,
        verified: false,
        message: 'Lead ID obrigatório para agendamento de reunião.',
        error: 'MISSING_LEAD_ID',
      };
    }

    const scheduledDateStr = [parameters.scheduledAt, parameters.dateTime, parameters.date].find(
      (value): value is string => typeof value === 'string' && value.trim().length > 0,
    );
    if (!scheduledDateStr) {
      return this.fail(
        command,
        'Data/hora explícita obrigatória para agendamento.',
        'MISSING_SCHEDULED_AT',
      );
    }
    const scheduledDate = new Date(scheduledDateStr);
    if (Number.isNaN(scheduledDate.getTime())) {
      return this.fail(command, 'Data/hora de agendamento inválida.', 'INVALID_SCHEDULED_AT');
    }
    if (scheduledDate.getTime() <= Date.now()) {
      return this.fail(
        command,
        'Data/hora de agendamento no passado não é reunião agendável.',
        'SCHEDULED_AT_IN_PAST',
      );
    }
    if (!(await this.leadInTenant(organizationId, leadId))) {
      return this.fail(command, 'Lead não encontrado nesta organização.', 'LEAD_NOT_IN_TENANT');
    }
    const prior = await this.priorActivity(command);
    if (prior) {
      return {
        commandId: command.id,
        type: 'SCHEDULE_MEETING',
        executed: true,
        verified: true,
        message: 'Comando já executado anteriormente (idempotente).',
        data: { activityId: prior.id, duplicate: true },
      };
    }
    const title = boundedText(parameters.title, 'Reunião Agendada via SDR de Voz', 200);
    const notes = boundedText(parameters.notes, 'Reunião agendada durante chamada autônoma de voz.', 1000);

    const activity = await prisma.activity.create({
      data: {
        organizationId,
        leadId,
        type: 'Reuniao' as never,
        status: 'Agendada' as never,
        date: scheduledDate,
        owner: 'SDR de Voz com IA',
        observations: `${title}\n${notes}\n[voice-command-id: ${command.id}]`,
      },
    });

    await AuditService.log({
      action: 'AGENT_EXECUTED' as AuditAction,
      entity: 'Activity',
      entityId: activity.id,
      organizationId,
      afterState: {
        activityId: activity.id,
        leadId,
        date: scheduledDate.toISOString(),
        commandId: command.id,
      },
    });

    return {
      commandId: command.id,
      type: 'SCHEDULE_MEETING',
      executed: true,
      verified: true,
      message: `Reunião agendada com sucesso para ${scheduledDate.toISOString()}.`,
      data: { activityId: activity.id, scheduledDate: scheduledDate.toISOString() },
    };
  }

  private async handleQualifyLead(
    command: VoiceCommandRequest,
  ): Promise<VoiceCommandExecutionResult> {
    const { organizationId, leadId, parameters } = command;
    if (!leadId) {
      return {
        commandId: command.id,
        type: 'QUALIFY_LEAD',
        executed: false,
        verified: false,
        message: 'Lead ID obrigatório para qualificação.',
        error: 'MISSING_LEAD_ID',
      };
    }

    const reason = boundedText(parameters.reason, 'Qualificado pelo agente autônomo de voz.', 1000);
    // Sem score explícito não há qualificação a gravar: o padrão 80
    // inventava uma nota que ninguém atribuiu ao lead.
    if (typeof parameters.score !== 'number') {
      return this.fail(
        command,
        'Score explícito obrigatório para qualificação, sem score padrão.',
        'MISSING_SCORE',
      );
    }
    const score = parameters.score;
    // Lead.score é Int: fracionário não é nota gravável, falha sem gravar.
    if (!Number.isInteger(score) || score < 0 || score > 100) {
      return this.fail(command, 'Score de qualificação fora da faixa 0–100.', 'INVALID_SCORE');
    }
    const prior = await this.priorActivity(command);
    if (prior) {
      return {
        commandId: command.id,
        type: 'QUALIFY_LEAD',
        executed: true,
        verified: true,
        message: 'Comando já executado anteriormente (idempotente).',
        data: { leadId, score, activityId: prior.id, duplicate: true },
      };
    }

    const updated = await prisma.lead.updateMany({
      where: { id: leadId, organizationId },
      data: {
        score,
        updatedAt: new Date(),
      },
    });
    if (updated.count === 0) {
      return this.fail(command, 'Lead não encontrado nesta organização.', 'LEAD_NOT_IN_TENANT');
    }

    const activity = await prisma.activity.create({
      data: {
        organizationId,
        leadId,
        type: 'Outro' as never,
        status: 'Concluida' as never,
        owner: 'SDR de Voz com IA',
        date: new Date(),
        observations: `Lead qualificado com nota ${score}.\nMotivo: ${reason}\n[voice-command-id: ${command.id}]`,
      },
    });

    return {
      commandId: command.id,
      type: 'QUALIFY_LEAD',
      executed: true,
      verified: true,
      message: `Lead ${leadId} qualificado com sucesso (score: ${score}).`,
      data: { leadId, score, activityId: activity.id },
    };
  }

  private async handleUpdateStatus(
    command: VoiceCommandRequest,
  ): Promise<VoiceCommandExecutionResult> {
    const { organizationId, leadId, parameters } = command;
    if (!leadId) {
      return {
        commandId: command.id,
        type: 'UPDATE_STATUS',
        executed: false,
        verified: false,
        message: 'Lead ID obrigatório para alteração de status.',
        error: 'MISSING_LEAD_ID',
      };
    }

    const newStatus =
      typeof parameters.status === 'string' && parameters.status.trim()
        ? parameters.status.trim().slice(0, 80)
        : '';
    if (!newStatus) {
      return this.fail(
        command,
        'Status de destino explícito obrigatório, sem status padrão.',
        'MISSING_STATUS',
      );
    }
    // Status fora do enum LeadStatus (rótulo ou identificador Prisma)
    // não pode ir ao banco via cast: falha tipada sem gravar.
    const statusLabel = (LEAD_STATUS as readonly string[]).includes(newStatus)
      ? newStatus
      : fromPrismaLeadStatus(newStatus);
    if (!(LEAD_STATUS as readonly string[]).includes(statusLabel)) {
      return this.fail(command, `Status de lead inválido: ${newStatus}.`, 'INVALID_STATUS');
    }
    const updated = await prisma.lead.updateMany({
      where: { id: leadId, organizationId },
      data: {
        status: toPrismaLeadStatus(statusLabel as never) as never,
        updatedAt: new Date(),
      },
    });
    if (updated.count === 0) {
      return this.fail(command, 'Lead não encontrado nesta organização.', 'LEAD_NOT_IN_TENANT');
    }

    return {
      commandId: command.id,
      type: 'UPDATE_STATUS',
      executed: true,
      verified: true,
      message: `Status do Lead ${leadId} atualizado para ${newStatus}.`,
      data: { leadId, newStatus },
    };
  }

  private async handleOptOut(command: VoiceCommandRequest): Promise<VoiceCommandExecutionResult> {
    const { organizationId, leadId, parameters } = command;
    const phone = [parameters.phone, parameters.phoneNumber].find(
      (value): value is string => typeof value === 'string' && value.trim().length > 0,
    );
    const reason = boundedText(parameters.reason, 'Solicitado pelo contato durante ligação de voz', 1000);

    if (!phone && !leadId) {
      return {
        commandId: command.id,
        type: 'OPT_OUT',
        executed: false,
        verified: false,
        message: 'Telefone ou Lead ID obrigatório para registrar opt-out.',
        error: 'MISSING_IDENTIFIER',
      };
    }

    let targetPhone = phone;
    if (!targetPhone && leadId) {
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId },
        include: { contact: true },
      });
      targetPhone = lead?.contact?.phone || lead?.contact?.whatsapp || '';
    }

    if (!targetPhone) {
      return {
        commandId: command.id,
        type: 'OPT_OUT',
        executed: false,
        verified: false,
        message: 'Telefone discado não encontrado para registrar supressão.',
        error: 'PHONE_NOT_FOUND',
      };
    }

    if (leadId && !(await this.leadInTenant(organizationId, leadId))) {
      return this.fail(command, 'Lead não encontrado nesta organização.', 'LEAD_NOT_IN_TENANT');
    }
    const recorded = await recordOptOut({
      organizationId,
      phone: targetPhone,
      source: 'call-opt-out',
      reason,
      leadId: leadId || undefined,
    });
    if (recorded === false) {
      return this.fail(
        command,
        'Opt-out não registrado: telefone não normalizável para bloqueio.',
        'OPT_OUT_NOT_RECORDED',
      );
    }

    await AuditService.log({
      action: 'AGENT_EXECUTED' as AuditAction,
      entity: 'CallSuppression',
      organizationId,
      afterState: {
        leadId,
        reason,
        commandId: command.id,
      },
    });

    return {
      commandId: command.id,
      type: 'OPT_OUT',
      executed: true,
      verified: true,
      message: 'Opt-out registrado com sucesso no banco e lista de supressão.',
      data: { reason },
    };
  }

  private async handleSendProposal(
    command: VoiceCommandRequest,
  ): Promise<VoiceCommandExecutionResult> {
    const { organizationId, leadId, parameters } = command;
    if (!leadId) {
      return {
        commandId: command.id,
        type: 'SEND_PROPOSAL',
        executed: false,
        verified: false,
        message: 'Lead ID obrigatório para envio de proposta.',
        error: 'MISSING_LEAD_ID',
      };
    }

    if (!(await this.leadInTenant(organizationId, leadId))) {
      return this.fail(command, 'Lead não encontrado nesta organização.', 'LEAD_NOT_IN_TENANT');
    }
    const prior = await this.priorActivity(command);
    if (prior) {
      return {
        commandId: command.id,
        type: 'SEND_PROPOSAL',
        executed: true,
        verified: false,
        message:
          'Solicitação já registrada anteriormente (idempotente); proposta não enviada por este comando.',
        data: { activityId: prior.id, duplicate: true },
      };
    }
    const proposalTitle = boundedText(parameters.title, 'Proposta Comercial - Apresentação de Soluções', 200);
    const activity = await prisma.activity.create({
      data: {
        organizationId,
        leadId,
        type: 'Email' as never,
        status: 'Pendente' as never,
        owner: 'SDR de Voz com IA',
        date: new Date(),
        observations: `Solicitação de envio de proposta registrada: ${proposalTitle}\n[voice-command-id: ${command.id}]`,
      },
    });

    return {
      commandId: command.id,
      type: 'SEND_PROPOSAL',
      executed: true,
      // Apenas a solicitação foi registrada; nenhum envio real ocorreu aqui.
      verified: false,
      message: 'Solicitação de envio de proposta registrada; proposta ainda não enviada.',
      data: { activityId: activity.id, title: proposalTitle },
    };
  }

  private async handleTransferCall(
    command: VoiceCommandRequest,
  ): Promise<VoiceCommandExecutionResult> {
    const rawTargetExtension = command.parameters.targetExtension;
    const targetExtension = typeof rawTargetExtension === 'string' ? rawTargetExtension.trim() : '';
    if (!targetExtension) {
      logger.warn(
        { commandId: command.id, organizationId: command.organizationId },
        '[VoiceCommandExecutor] TRANSFER_CALL sem ramal de destino real (fail-closed).',
      );
      return {
        commandId: command.id,
        type: 'TRANSFER_CALL',
        executed: false,
        verified: false,
        message:
          'Transferência de chamada não executada: ramal de destino real obrigatório, sem ramal padrão.',
        error: 'MISSING_TARGET_EXTENSION',
      };
    }

    if (command.parameters.simulation === true) {
      logger.warn(
        { commandId: command.id, organizationId: command.organizationId, targetExtension },
        '[VoiceCommandExecutor] B-07: TRANSFER_CALL em modo simulação rejeitado (fail-closed).',
      );
      return {
        commandId: command.id,
        type: 'TRANSFER_CALL',
        executed: false,
        verified: false,
        simulated: true,
        message: 'Transferência de chamada bloqueada: modo simulação não permitido (B-07).',
        error: 'EXECUTOR_SIMULATION_NOT_ALLOWED',
        data: { targetExtension },
      };
    }

    // Fail-closed (B-07): nenhum executor SIP/telefonia real está conectado para TRANSFER_CALL.
    // Retornar executed: true sem efeito real violaria o bloqueador B-07.
    logger.warn(
      { commandId: command.id, organizationId: command.organizationId, targetExtension },
      '[VoiceCommandExecutor] B-07: TRANSFER_CALL sem executor SIP real conectado (fail-closed).',
    );
    return {
      commandId: command.id,
      type: 'TRANSFER_CALL',
      executed: false,
      verified: false,
      simulated: true,
      message: `Transferência de chamada para o ramal ${targetExtension} não executada: provedor SIP/telefonia real não conectado.`,
      error: 'TRANSFER_CALL_EXECUTOR_NOT_CONNECTED',
      data: { targetExtension },
    };
  }
}

export const voiceCommandExecutorService = new VoiceCommandExecutorService();
