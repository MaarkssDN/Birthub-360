import { logger } from '../../../lib/logger.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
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
import {
  normalizeOptOutChannel,
  normalizeOptOutIdentifier,
} from '../../../shared/domain/optOut.js';
import { prismaMultichannelCadenceEnrollmentStore } from '../../../shared/infra/PrismaMultichannelCadenceEnrollmentStore.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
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

/**
 * FIX-CADENCIAS-31: identificador do provedor só-espaços ou só com caractere
 * invisível (zero-width/BOM/hífen suave, artefato de cópia) é truthy, mas não
 * prova envio — a cadência adaptativa avançava o passo e declarava sucesso com
 * prova em branco, diferente dos demais canais (FIX-CADENCIAS-24/25/29/30).
 * Só-branco vale como ausente; invisível dentro de id real é removido e as
 * bordas são aparadas antes de devolver.
 */
function nonBlank(value: string | null | undefined): string | undefined {
  const trimmed = value?.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
  return trimmed ? trimmed : undefined;
}

/**
 * FIX-CADENCIAS-38: campo máquina copiado (PDF/planilha/página) não é outro
 * tenant/cadência/lead/status — largura total dobra para ASCII (NFKC) e
 * zero-width/BOM/hífen suave somem. Sem isso, cadenceId na variante esvaziava
 * a lista de passos e a matrícula nascia SEM checagem de opt-out, status
 * legado na variante concluía a cadência em falso e tenant/lead só-invisível
 * declarava halt sem gravar registro (bypass de consentimento, R626-2).
 * Só-invisível vale como ausente.
 */
function cleanCopy(value: string | null | undefined): string | null {
  return normalizeOptOutIdentifier(value);
}

function cleanCopyLower(value: string | null | undefined): string | null {
  return cleanCopy(value)?.toLowerCase() ?? null;
}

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
    const organizationId = cleanCopy(params.organizationId);
    const cadenceId = cleanCopy(params.cadenceId);
    const leadId = cleanCopy(params.leadId);
    if (!organizationId) {
      throw new Error('Tenancy violation: organizationId obrigatório para matrícula em cadência');
    }
    if (!cadenceId || !leadId) {
      throw new Error('Matrícula em cadência exige cadenceId e leadId aproveitáveis');
    }
    const contactEmail = cleanCopyLower(params.contactEmail) ?? '';
    const contactPhone = cleanCopy(params.contactPhone) ?? '';

    // Opt-out é a trava mais forte: matrícula com descadastro em qualquer canal da
    // cadência nem nasce (mesma regra do POST /api/cadence/runs). Sujeito completo
    // leadId+e-mail+telefone para casar opt-out gravado só por um identificador.
    // Cadência sem passos conhecidos não prova canal seguro: checa os três.
    const steps = this.cadenceStepsStore.get(cadenceId) || [];
    const channels = new Set(
      steps
        .map((step) => normalizeOptOutChannel(step.channel))
        .filter((channel): channel is CadenceChannel => channel !== null),
    );
    if (channels.size === 0) {
      for (const channel of ['email', 'whatsapp', 'voice'] as const) channels.add(channel);
    }
    const subject = await this.resolveOptOutSubject(organizationId, leadId, {
      email: contactEmail,
      phone: contactPhone,
    });
    for (const channel of channels) {
      if (await isOptedOut(this.optOutRepo, organizationId, subject, channel)) {
        throw new Error(
          `Matrícula bloqueada: opt-out registrado para o canal '${channel}' (ou global) deste lead.`,
        );
      }
    }

    const enrollment = await this.enrollmentsStore.enroll({
      organizationId,
      cadenceId,
      leadId,
      contactEmail,
      contactPhone,
    });

    logger.info(
      `[MultichannelCadence] Lead ${leadId} matriculado na cadência ${cadenceId} no tenant ${organizationId}.`,
    );

    return enrollment;
  }

  /**
   * Executa o próximo passo da cadência, respeitando a trava de opt-out unificado.
   */
  async executeNextStep(
    enrollmentIdInput: string,
    organizationIdInput: string,
  ): Promise<StepDispatchResult> {
    const organizationId = cleanCopy(organizationIdInput);
    const enrollmentId = cleanCopy(enrollmentIdInput);
    const stored =
      organizationId && enrollmentId
        ? await this.enrollmentsStore.get(organizationId, enrollmentId)
        : undefined;

    if (!stored || !organizationId || !enrollmentId) {
      throw new Error(
        `Enrollment ${enrollmentIdInput} não encontrado no tenant ${organizationIdInput}`,
    if (!enrollment) {
      throw new AppError(
        `Enrollment ${enrollmentId} não encontrado no tenant ${organizationId}`,
        404,
      );
    if (!enrollment) {
      throw new AppError(`Enrollment ${enrollmentId} não encontrado no tenant ${organizationId}`, 404);
    }
    // Matrícula legada com campo máquina na variante casa a forma limpa —
    // status/cadência crus concluíam a cadência em falso sem checar opt-out.
    const enrollment: MultichannelCadenceEnrollment = {
      ...stored,
      enrollmentId: cleanCopy(stored.enrollmentId) ?? enrollmentId,
      organizationId,
      cadenceId: cleanCopy(stored.cadenceId) ?? stored.cadenceId,
      leadId: cleanCopy(stored.leadId) ?? stored.leadId,
      contactEmail: cleanCopyLower(stored.contactEmail) ?? '',
      contactPhone: cleanCopy(stored.contactPhone) ?? '',
      status: (cleanCopyLower(stored.status) ??
        stored.status) as MultichannelCadenceEnrollment['status'],
    };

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
    const foundStep = steps.find((s) => s.stepNumber === enrollment.currentStep);
    const step = foundStep
      ? {
          ...foundStep,
          channel: normalizeOptOutChannel(foundStep.channel) ?? foundStep.channel,
          condition: (cleanCopyLower(foundStep.condition) ??
            foundStep.condition) as CadenceStep['condition'],
        }
      : undefined;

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
    const messageId = nonBlank(dispatched.messageId);
    const callId = nonBlank(dispatched.callId);
    if (!messageId && !callId) {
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
      messageId,
      callId,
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
    const organizationId = cleanCopy(params.organizationId);
    const leadId = cleanCopy(params.leadId);
    const channelSource = normalizeOptOutChannel(params.channelSource);
    if (!organizationId) {
      throw new Error('Tenancy violation: organizationId obrigatório');
    }
    if (!leadId) {
      throw new Error('Opt-out exige leadId aproveitável — nada foi bloqueado.');
    }
    if (!channelSource) {
      throw new Error('Opt-out exige canal de origem reconhecível — nada foi bloqueado.');
    }

    // Regra LGPD / Art. 18: Opt-out em um canal cessa imediatamente todos os canais da organização.
    // Persistido na tabela OptOutRecord (scope 'global') — sobrevive a restart e vale para todos
    // os canais que consultam `isOptedOut`/`assertNotOptedOut`.
    const recorded = await recordOptOut(this.optOutRepo, {
      organizationId,
      scope: 'global',
      subject: { leadId },
      originChannel: channelSource,
      reason: params.reason,
    });
    if (!recorded) {
      // Nunca declarar halt sem registro gravado (sucesso falso em LGPD).
      throw new Error('Opt-out não registrado — nenhuma matrícula foi bloqueada.');
    }

    // Marcar todas as matrículas do lead no tenant como opted_out (durável).
    await this.enrollmentsStore.updateByLead(organizationId, leadId, {
      status: 'opted_out',
    });

    await domainEventMesh.publish(
      {
        eventType: 'CROSS_CHANNEL_OPTOUT_ENFORCED',
        eventVersion: '1.0.0',
        organizationId,
        correlationId: `optout-${leadId}`,
        producer: 'multichannel-cadence-engine',
        aggregateId: leadId,
        payload: {
          leadId,
          channelSource,
          reason: params.reason,
        },
      },
      { idempotencyKey: `optout-registered:${leadId}` },
    );

    logger.info(
      `[MultichannelCadence] Opt-out cross-channel registrado para lead ${leadId} via ${channelSource}. Todos os canais bloqueados.`,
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
    const cleanOrganizationId = cleanCopy(organizationId);
    const cleanEnrollmentId = cleanCopy(enrollmentId);
    if (!cleanOrganizationId || !cleanEnrollmentId) return undefined;
    return this.enrollmentsStore.get(cleanOrganizationId, cleanEnrollmentId);
  }

  async findEnrollmentByLead(
    organizationId: string,
    leadId: string,
  ): Promise<MultichannelCadenceEnrollment | undefined> {
    const cleanOrganizationId = cleanCopy(organizationId);
    const cleanLeadId = cleanCopy(leadId);
    if (!cleanOrganizationId || !cleanLeadId) return undefined;
    return this.enrollmentsStore.findByLead(cleanOrganizationId, cleanLeadId);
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
    const cleanOrganizationId = cleanCopy(organizationId);
    const cleanLeadId = cleanCopy(leadId);
    let email = cleanCopyLower(enrollmentContact?.email);
    let phoneE164 = cleanCopy(enrollmentContact?.phone);
    try {
      const lead =
        cleanOrganizationId && cleanLeadId
          ? await prisma.lead.findFirst({
              where: { id: cleanLeadId, organizationId: cleanOrganizationId, deletedAt: null },
              select: { contact: { select: { email: true, whatsapp: true, phone: true } } },
            })
          : null;
      // Contato só-invisível/vazio não mascara o fallback do enrollment.
      email = cleanCopyLower(lead?.contact?.email) ?? email;
      phoneE164 =
        cleanCopy(lead?.contact?.whatsapp) ?? cleanCopy(lead?.contact?.phone) ?? phoneE164;
    } catch (err) {
      logger.warn(
        { err, organizationId: cleanOrganizationId, leadId: cleanLeadId },
        '[MultichannelCadence] Falha ao enriquecer sujeito de opt-out com contato do lead — usando apenas identificadores disponíveis.',
      );
    }
    return { leadId: cleanLeadId, email, phoneE164 };
  }

  /**
   * `true` se existe QUALQUER OptOutRecord do lead no tenant — equivalente ao antigo
   * `optOutRegistry` volátil, agora consultando a tabela durável `OptOutRecord`. O sujeito
   * inclui e-mail/telefone do contato do lead (mesma correção do handoff 44→17): um opt-out
   * gravado só por e-mail/telefone também bloqueia.
   */
  async isLeadOptedOut(organizationId: string, leadId: string): Promise<boolean> {
    const cleanOrganizationId = cleanCopy(organizationId);
    const cleanLeadId = cleanCopy(leadId);
    // Sem tenant/lead real não há prova de elegibilidade: fail-closed.
    if (!cleanOrganizationId || !cleanLeadId) return true;
    const subject = await this.resolveOptOutSubject(cleanOrganizationId, cleanLeadId);
    const matches = await this.optOutRepo.findMatches(
      cleanOrganizationId,
      normalizeOptOutSubject(subject),
    );
    return matches.length > 0;
  }
}

export const adaptiveMultichannelCadenceService = new AdaptiveMultichannelCadenceService();
