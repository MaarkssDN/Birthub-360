import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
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
import {
  isOptedOut,
  normalizeOptOutSubject,
  type OptOutRepository,
  type OptOutSubject,
  recordOptOut,
} from '../application/optOutService.js';
import { hasLeadReplied } from '../infra/hasLeadReplied.js';
import { prismaOptOutRepository } from '../infra/PrismaOptOutRepository.js';

/**
 * Porta de despacho real de um passo adaptativo. Quem integra um canal de verdade
 * (e-mail/WhatsApp/voz) injeta esta função; ela só resolve com o identificador REAL
 * devolvido pelo provedor. Sem dispatcher injetado, `executeNextStep` é fail-closed:
 * nenhum sucesso é declarado, nenhum `messageId` é fabricado e o passo não avança
 * (antes: "execução simulada bem-sucedida" com `msg-<uuid>` inventado — verdade de
 * envio falsa, residual MOD-07 FIX-CADENCIAS-2).
 */
export type AdaptiveStepDispatcher = (params: {
  organizationId: string;
  enrollment: MultichannelCadenceEnrollment;
  step: CadenceStep;
}) => Promise<{ messageId?: string; callId?: string }>;

export class AdaptiveMultichannelCadenceService implements IMultichannelCadencePort {
  private cadenceStepsStore = new Map<string, CadenceStep[]>();

  constructor(
    private readonly enrollmentsStore: IMultichannelCadenceEnrollmentStore = prismaMultichannelCadenceEnrollmentStore,
    private readonly optOutRepo: OptOutRepository = prismaOptOutRepository,
    private readonly hasLeadRepliedFn: (
      organizationId: string,
      leadId: string,
      since: Date,
    ) => Promise<boolean> = hasLeadReplied,
    private readonly stepDispatcher: AdaptiveStepDispatcher | null = null,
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

    // Opt-out é a trava mais forte: matrícula com descadastro em qualquer canal da
    // cadência nem nasce (mesma regra do POST /api/cadence/runs). Sujeito completo
    // leadId+e-mail+telefone para casar opt-out gravado só por um identificador.
    const steps = this.cadenceStepsStore.get(params.cadenceId) || [];
    const subject = await this.resolveOptOutSubject(params.organizationId, params.leadId, {
      email: params.contactEmail,
      phone: params.contactPhone,
    });
    for (const channel of new Set(steps.map((step) => step.channel))) {
      if (await isOptedOut(this.optOutRepo, params.organizationId, subject, channel)) {
        throw new Error(
          `Matrícula bloqueada: opt-out registrado para o canal '${channel}' (ou global) deste lead.`,
        );
      }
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

    if (enrollment.status !== 'active') {
      return {
        stepNumber: enrollment.currentStep,
        channel: 'email',
        executedAt: new Date().toISOString(),
        success: false,
        suppressedByOptOut: enrollment.status === 'opted_out',
        suppressionReason: `Cadência não está ativa (status: ${enrollment.status}) — nenhum passo executado.`,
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
    // Sujeito completo (leadId + e-mail + telefone): `subjectsMatch` só casa por identificador
    // compartilhado, então consultar só por leadId deixava passar opt-out gravado por e-mail ou
    // telefone sem leadId vinculado (achado da auditoria ONDA3-44 — correção do handoff 44→17).
    const optOutSubject = await this.resolveOptOutSubject(organizationId, enrollment.leadId, {
      email: enrollment.contactEmail,
      phone: enrollment.contactPhone,
    });
    const optedOut = await isOptedOut(this.optOutRepo, organizationId, optOutSubject, step.channel);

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

    // Condição `no_reply`: resposta do lead desde a matrícula encerra a cadência sem
    // executar o passo. O corte é `enrolledAt` (DEBT-0008) — resposta histórica anterior
    // à matrícula nunca encerra. Data de matrícula ilegível é fail-closed.
    if (step.condition === 'no_reply') {
      const enrolledAt = new Date(enrollment.enrolledAt);
      if (Number.isNaN(enrolledAt.getTime())) {
        throw new Error(
          `Enrollment ${enrollmentId} com enrolledAt inválido — passo bloqueado (fail-closed).`,
        );
      }
      if (await this.hasLeadRepliedFn(organizationId, enrollment.leadId, enrolledAt)) {
        await this.enrollmentsStore.update(organizationId, enrollmentId, { status: 'completed' });
        return {
          stepNumber: step.stepNumber,
          channel: step.channel,
          executedAt: new Date().toISOString(),
          success: false,
          suppressedByOptOut: false,
          suppressionReason:
            'Lead respondeu desde a matrícula — cadência encerrada sem novo toque.',
        };
      }
    }

    // Verdade de envio: sem dispatcher real injetado, nada foi enviado — fail-closed
    // sem avançar o passo nem fabricar identificador. Com dispatcher, só avança com o
    // resultado real dele; erro do provedor propaga sem avançar (retry é do chamador).
    if (!this.stepDispatcher) {
      logger.error(
        { organizationId, enrollmentId, leadId: enrollment.leadId, channel: step.channel },
        '[MultichannelCadence] Passo NÃO executado: nenhum dispatcher real configurado (fail-closed).',
      );
      return {
        stepNumber: step.stepNumber,
        channel: step.channel,
        executedAt: new Date().toISOString(),
        success: false,
        suppressedByOptOut: false,
        suppressionReason:
          'Execução não realizada: cadência adaptativa sem dispatcher real configurado (fail-closed, nenhum envio simulado).',
      };
    }

    const dispatched = await this.stepDispatcher({ organizationId, enrollment, step });
    if (!dispatched.messageId && !dispatched.callId) {
      // Dispatcher que não devolve identificador do provedor não prova envio.
      logger.error(
        { organizationId, enrollmentId, leadId: enrollment.leadId, channel: step.channel },
        '[MultichannelCadence] Dispatcher não devolveu messageId/callId — passo não avançado.',
      );
      return {
        stepNumber: step.stepNumber,
        channel: step.channel,
        executedAt: new Date().toISOString(),
        success: false,
        suppressedByOptOut: false,
        suppressionReason:
          'Execução não comprovada: dispatcher não devolveu identificador do provedor.',
      };
    }

    const executedAt = new Date().toISOString();
    await this.enrollmentsStore.update(organizationId, enrollmentId, {
      currentStep: enrollment.currentStep + 1,
      lastActionAt: executedAt,
    });

    logger.info(
      `[MultichannelCadence] Passo ${step.stepNumber} (${step.channel}) despachado para lead ${enrollment.leadId}.`,
    );

    return {
      stepNumber: step.stepNumber,
      channel: step.channel,
      executedAt,
      success: true,
      suppressedByOptOut: false,
      messageId: dispatched.messageId,
      callId: dispatched.callId,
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
   * Monta o sujeito de opt-out mais completo possível: leadId sempre, mais e-mail/telefone do
   * contato atual do lead (fonte mais fresca, escopada por tenant) com fallback para os
   * identificadores gravados no enrollment. Se a leitura do lead falhar (ex.: banco indisponível
   * num caminho de teste), degrada para os identificadores do enrollment — nunca para "sem
   * opt-out", e nunca derruba o passo por causa da consulta extra.
   */
  private async resolveOptOutSubject(
    organizationId: string,
    leadId: string,
    enrollmentContact?: { email?: string | null; phone?: string | null },
  ): Promise<OptOutSubject> {
    let email = enrollmentContact?.email?.trim() || null;
    let phoneE164 = enrollmentContact?.phone?.trim() || null;
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId, deletedAt: null },
        select: { contact: { select: { email: true, whatsapp: true, phone: true } } },
      });
      // `||` (não `??`): contato pode ter string vazia — ela não pode mascarar o fallback do enrollment.
      email = lead?.contact?.email || email;
      phoneE164 = lead?.contact?.whatsapp || lead?.contact?.phone || phoneE164;
    } catch (err) {
      logger.warn(
        { err, organizationId, leadId },
        '[MultichannelCadence] Falha ao enriquecer sujeito de opt-out com contato do lead — usando apenas identificadores disponíveis.',
      );
    }
    return { leadId, email, phoneE164 };
  }

  /**
   * `true` se existe QUALQUER OptOutRecord do lead no tenant — equivalente ao antigo
   * `optOutRegistry` volátil, agora consultando a tabela durável `OptOutRecord`. O sujeito
   * inclui e-mail/telefone do contato do lead (mesma correção do handoff 44→17): um opt-out
   * gravado só por e-mail/telefone também bloqueia.
   */
  async isLeadOptedOut(organizationId: string, leadId: string): Promise<boolean> {
    const subject = await this.resolveOptOutSubject(organizationId, leadId);
    const matches = await this.optOutRepo.findMatches(
      organizationId,
      normalizeOptOutSubject(subject),
    );
    return matches.length > 0;
  }
}

export const adaptiveMultichannelCadenceService = new AdaptiveMultichannelCadenceService();
