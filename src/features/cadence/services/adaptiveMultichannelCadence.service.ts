import { randomUUID } from 'node:crypto';
import { logger } from '../../../lib/logger.js';
import { domainEventMesh } from '../../../lib/queue/domainEventMesh.service.js';
import type {
  CadenceChannel,
  CadenceStep,
  IMultichannelCadenceEnrollmentStore,
  IMultichannelCadencePort,
  MultichannelCadenceEnrollment,
  StepDispatchResult,
} from '../../../shared/contracts/multichannelCadence.contract.js';
import { prismaMultichannelCadenceEnrollmentStore } from '../../../shared/infra/PrismaMultichannelCadenceEnrollmentStore.js';
import type { LeadSubjectResolver } from '../application/cadenceService.js';
import {
  isOptedOut,
  normalizeOptOutSubject,
  type OptOutRepository,
  type OptOutSubject,
  recordOptOut,
} from '../application/optOutService.js';
import { prismaLeadSubjectResolver } from '../infra/PrismaLeadSubjectResolver.js';
import { prismaOptOutRepository } from '../infra/PrismaOptOutRepository.js';

export class AdaptiveMultichannelCadenceService implements IMultichannelCadencePort {
  private cadenceStepsStore = new Map<string, CadenceStep[]>();

  constructor(
    private readonly enrollmentsStore: IMultichannelCadenceEnrollmentStore = prismaMultichannelCadenceEnrollmentStore,
    private readonly optOutRepo: OptOutRepository = prismaOptOutRepository,
    private readonly subjectResolver: LeadSubjectResolver = prismaLeadSubjectResolver,
  ) {
    // Configurar uma cadência modelo padrão (Passo 1: E-mail -> Passo 2: WhatsApp -> Passo 3: Voz)
    this.cadenceStepsStore.set('default-b2b-cadence', [
      {
        stepNumber: 1,
        channel: 'email',
        action: 'send_email',
        delayHoursAfterPrevious: 0,
        condition: 'always',
      },
      {
        stepNumber: 2,
        channel: 'whatsapp',
        action: 'send_whatsapp',
        delayHoursAfterPrevious: 24,
        condition: 'no_reply',
      },
      {
        stepNumber: 3,
        channel: 'voice',
        action: 'initiate_voice_call',
        delayHoursAfterPrevious: 48,
        condition: 'no_reply',
      },
    ]);
  }

  /**
   * Matricula um lead em uma cadência multicanal.
   */
  async enrollLead(params: {
    organizationId: string;
    cadenceId: string;
    leadId: string;
    contactEmail: string;
    contactPhone: string;
  }): Promise<MultichannelCadenceEnrollment> {
    if (!params.organizationId || params.organizationId.trim() === '') {
      throw new Error('Tenancy violation: organizationId obrigatório para matrícula em cadência');
    }

    const enrollment = await this.enrollmentsStore.enroll({
      organizationId: params.organizationId,
      cadenceId: params.cadenceId,
      leadId: params.leadId,
      contactEmail: params.contactEmail,
      contactPhone: params.contactPhone,
    });

    logger.info(
      `[MultichannelCadence] Lead ${params.leadId} matriculado na cadência ${params.cadenceId} no tenant ${params.organizationId}.`,
    );

    return enrollment;
  }

  /**
   * Executa o próximo passo da cadência, respeitando a trava de opt-out unificado.
   */
  async executeNextStep(enrollmentId: string, organizationId: string): Promise<StepDispatchResult> {
    const enrollment = await this.enrollmentsStore.get(organizationId, enrollmentId);

    if (!enrollment) {
      throw new Error(`Enrollment ${enrollmentId} não encontrado no tenant ${organizationId}`);
    }

    if (enrollment.status === 'opted_out' || enrollment.status === 'completed') {
      return {
        stepNumber: enrollment.currentStep,
        channel: 'email',
        executedAt: new Date().toISOString(),
        success: false,
        suppressedByOptOut: true,
        suppressionReason: `Cadência já finalizada ou suspensa por opt-out prévio (status: ${enrollment.status})`,
      };
    }

    const steps = this.cadenceStepsStore.get(enrollment.cadenceId) || [];
    const step = steps.find((s) => s.stepNumber === enrollment.currentStep);

    if (!step) {
      await this.enrollmentsStore.update(organizationId, enrollmentId, { status: 'completed' });
      return {
        stepNumber: enrollment.currentStep,
        channel: 'email',
        executedAt: new Date().toISOString(),
        success: true,
        suppressedByOptOut: false,
      };
    }

    // Checagem de Opt-Out Cross-Channel (persistente — tabela OptOutRecord, não mais Map volátil).
    // ONDA-027/PEND-136: o sujeito consultado é o COMPLETO (leadId + e-mail + telefone) — um
    // opt-out gravado só por e-mail ou só por telefone (ex.: resposta "SAIR" a um e-mail de
    // cadência, STOP no WhatsApp) precisa casar mesmo quando o registro não tem leadId
    // (`subjectsMatch` exige identificador compartilhado). Os identificadores do enrollment
    // têm prioridade (são os contatos que a cadência vai efetivamente usar); o que faltar é
    // enriquecido pelo contato do Lead no banco. Falha na resolução degrada para o que o
    // enrollment já tem — nunca derruba o passo por causa de uma leitura auxiliar.
    const subject = await this.resolveOptOutSubject(organizationId, enrollment.leadId, {
      email: enrollment.contactEmail,
      phone: enrollment.contactPhone,
    });
    const optedOut = await isOptedOut(this.optOutRepo, organizationId, subject, step.channel);

    if (optedOut) {
      logger.warn(
        `[MultichannelCadence] Disparo suprimido no canal [${step.channel}] para lead ${enrollment.leadId} por solicitação de opt-out unificado.`,
      );

      await this.enrollmentsStore.update(organizationId, enrollmentId, { status: 'opted_out' });

      await domainEventMesh.publish(
        {
          eventType: 'CROSS_CHANNEL_OPTOUT_ENFORCED',
          eventVersion: '1.0.0',
          organizationId,
          correlationId: `optout-${enrollment.leadId}`,
          producer: 'multichannel-cadence-engine',
          aggregateId: enrollment.leadId,
          payload: {
            leadId: enrollment.leadId,
            channel: step.channel,
            reason: 'Opt-out unificado detectado e aplicado a todos os canais',
          },
        },
        { idempotencyKey: `optout-step-enforced:${enrollment.enrollmentId}:${step.stepNumber}` },
      );

      return {
        stepNumber: step.stepNumber,
        channel: step.channel,
        executedAt: new Date().toISOString(),
        success: false,
        suppressedByOptOut: true,
        suppressionReason: `Disparo retido: titular solicitou opt-out cross-channel para o canal ${step.channel}.`,
      };
    }

    // Execução simulada bem-sucedida do passo
    const executedAt = new Date().toISOString();
    await this.enrollmentsStore.update(organizationId, enrollmentId, {
      currentStep: enrollment.currentStep + 1,
      lastActionAt: executedAt,
    });

    logger.info(
      `[MultichannelCadence] Passo ${step.stepNumber} (${step.channel}) executado com sucesso para lead ${enrollment.leadId}.`,
    );

    return {
      stepNumber: step.stepNumber,
      channel: step.channel,
      executedAt,
      success: true,
      suppressedByOptOut: false,
      messageId: `msg-${randomUUID()}`,
    };
  }

  /**
   * Registra opt-out formal e bloqueia imediatamente todos os canais para o lead.
   */
  async registerOptOutAndHalt(params: {
    organizationId: string;
    leadId: string;
    channelSource: CadenceChannel;
    reason: string;
  }): Promise<{ halted: boolean; channelsSuppressed: CadenceChannel[] }> {
    if (!params.organizationId) {
      throw new Error('Tenancy violation: organizationId obrigatório');
    }

    // Regra LGPD / Art. 18: Opt-out em um canal cessa imediatamente todos os canais da organização.
    // Persistido na tabela OptOutRecord (scope 'global') — sobrevive a restart e vale para todos
    // os canais que consultam `isOptedOut`/`assertNotOptedOut`.
    await recordOptOut(this.optOutRepo, {
      organizationId: params.organizationId,
      scope: 'global',
      subject: { leadId: params.leadId },
      originChannel: params.channelSource,
      reason: params.reason,
    });

    // Marcar todas as matrículas do lead no tenant como opted_out (durável).
    await this.enrollmentsStore.updateByLead(params.organizationId, params.leadId, {
      status: 'opted_out',
    });

    await domainEventMesh.publish(
      {
        eventType: 'CROSS_CHANNEL_OPTOUT_ENFORCED',
        eventVersion: '1.0.0',
        organizationId: params.organizationId,
        correlationId: `optout-${params.leadId}`,
        producer: 'multichannel-cadence-engine',
        aggregateId: params.leadId,
        payload: {
          leadId: params.leadId,
          channelSource: params.channelSource,
          reason: params.reason,
        },
      },
      { idempotencyKey: `optout-registered:${params.leadId}` },
    );

    logger.info(
      `[MultichannelCadence] Opt-out cross-channel registrado para lead ${params.leadId} via ${params.channelSource}. Todos os canais bloqueados.`,
    );

    return {
      halted: true,
      channelsSuppressed: ['email', 'whatsapp', 'voice'],
    };
  }

  async getEnrollment(
    organizationId: string,
    enrollmentId: string,
  ): Promise<MultichannelCadenceEnrollment | undefined> {
    return this.enrollmentsStore.get(organizationId, enrollmentId);
  }

  async findEnrollmentByLead(
    organizationId: string,
    leadId: string,
  ): Promise<MultichannelCadenceEnrollment | undefined> {
    return this.enrollmentsStore.findByLead(organizationId, leadId);
  }

  /**
   * Monta o sujeito de opt-out completo (leadId + e-mail + telefone) para as checagens de
   * supressão. Identificadores do enrollment/contato conhecido têm prioridade; o que faltar é
   * buscado no `Lead.contact` via `LeadSubjectResolver` (mesma fonte usada por
   * `advanceCadenceRun`). Uma falha na resolução nunca propaga — é logada e a consulta segue
   * com os identificadores já conhecidos (o leadId está sempre presente), porque derrubar o
   * disparo por erro de leitura auxiliar esconderia a falha real sem ganho de proteção.
   */
  private async resolveOptOutSubject(
    organizationId: string,
    leadId: string,
    contact?: { email?: string | null; phone?: string | null },
  ): Promise<OptOutSubject> {
    let resolved: OptOutSubject | null = null;
    try {
      resolved = await this.subjectResolver.resolve(organizationId, leadId);
    } catch (err: any) {
      logger.warn(
        { err, organizationId, leadId },
        '[MultichannelCadence] Falha ao resolver contato do lead para opt-out — seguindo com os identificadores conhecidos.',
      );
    }
    return {
      leadId,
      email: contact?.email || resolved?.email || null,
      phoneE164: contact?.phone || resolved?.phoneE164 || null,
    };
  }

  /**
   * `true` se existe QUALQUER OptOutRecord do lead no tenant — equivalente ao antigo
   * `optOutRegistry` volátil, agora consultando a tabela durável `OptOutRecord`.
   * ONDA-027/PEND-136: a consulta usa o sujeito completo (leadId + e-mail + telefone do
   * contato), para que opt-outs gravados sem leadId — só por e-mail ou telefone — também
   * contem como supressão deste lead.
   */
  async isLeadOptedOut(organizationId: string, leadId: string): Promise<boolean> {
    const enrollment = await this.enrollmentsStore.findByLead(organizationId, leadId);
    const subject = await this.resolveOptOutSubject(organizationId, leadId, {
      email: enrollment?.contactEmail,
      phone: enrollment?.contactPhone,
    });
    const matches = await this.optOutRepo.findMatches(
      organizationId,
      normalizeOptOutSubject(subject),
    );
    return matches.length > 0;
  }
}

export const adaptiveMultichannelCadenceService = new AdaptiveMultichannelCadenceService();
