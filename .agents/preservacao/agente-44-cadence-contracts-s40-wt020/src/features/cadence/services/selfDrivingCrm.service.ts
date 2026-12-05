/**
 * STATUS: CONTRATO DORMENTE (inventário POS3-44-CONTRACTS, Onda 4).
 * `SelfDrivingCrmService` implementa `ISelfDrivingCrmPort`
 * (`src/shared/contracts/selfDrivingCrm.contract.ts`, Onda 03) mas NÃO possui nenhum
 * consumidor de produção — só testes (`tests/unit/cadence/selfDrivingCrm.service.test.ts`,
 * `tests/integration/onda03ComprehensiveFlow.integration.test.ts` e os `__tests__` desta
 * feature). A decisão de manter (em vez de remover) já está registrada e resolvida no handoff
 * `.agents/handoffs/onda-WB1/02a-para-17-selfdrivingcrm-orfao.md`: integração só após o
 * desbloqueio do NO-GO de cadência (DEBT-0008…0011), e exigirá persistência real de
 * signals/recommendations (hoje parcialmente em `Map`/Prisma híbrido) e um consumidor real
 * no runtime do Enxame (Squad 70). Não conectar a rotas/jobs sem essa decisão.
 */
import { randomUUID } from 'node:crypto';
import { LeadStatus } from '@prisma/client';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { domainEventMesh } from '../../../lib/queue/domainEventMesh.service.js';
import type {
  CadenceRecommendation,
  EngagementChannel,
  EngagementSignal,
  EngagementSignalType,
  ISelfDrivingCrmPort,
  StagnantLeadAnalysis,
} from '../../../shared/contracts/selfDrivingCrm.contract.js';
import type { OptOutRepository } from '../../../shared/domain/optOut.js';
import { isOptedOut } from '../application/optOutService.js';
import { InMemoryOptOutRepository } from '../infra/InMemoryOptOutRepository.js';
import { prismaOptOutRepository } from '../infra/PrismaOptOutRepository.js';
import { adaptiveMultichannelCadenceService } from './adaptiveMultichannelCadence.service.js';

export class SelfDrivingCrmService implements ISelfDrivingCrmPort {
  private signalsStore = new Map<string, EngagementSignal[]>(); // key: `${orgId}:${leadId}`
  private recommendationsStore = new Map<string, CadenceRecommendation>(); // key: `${orgId}:${recId}`
  private mockLeadsStore = new Map<
    string,
    {
      organizationId?: string;
      leadId: string;
      leadName: string;
      currentStage: string;
      lastActivityAt: Date;
      hasActiveDeal: boolean;
      isWonOrLost: boolean;
    }
  >();

  constructor(private optOutRepo: OptOutRepository = prismaOptOutRepository) {}

  setOptOutRepository(repo: OptOutRepository): void {
    this.optOutRepo = repo;
  }

  getOptOutRepository(): OptOutRepository {
    return this.optOutRepo;
  }

  /**
   * Registra sinal de engajamento auditável com proveniência de canal.
   */
  async registerEngagementSignal(signal: {
    organizationId: string;
    leadId: string;
    dealId?: string;
    channel: EngagementChannel;
    signalType: EngagementSignalType;
    verified?: boolean;
    confidence?: number;
    metadata?: Record<string, unknown>;
  }): Promise<EngagementSignal> {
    if (!signal.organizationId || signal.organizationId.trim() === '') {
      throw new Error('Tenancy violation: organizationId obrigatório');
    }

    const id = `sig-${randomUUID().substring(0, 8)}`;
    const newSignal: EngagementSignal = {
      id,
      organizationId: signal.organizationId,
      leadId: signal.leadId,
      dealId: signal.dealId,
      channel: signal.channel,
      signalType: signal.signalType,
      timestamp: new Date().toISOString(),
      verified: signal.verified ?? true,
      confidence: signal.confidence ?? 0.95,
      metadata: signal.metadata,
    };

    const key = `${signal.organizationId}:${signal.leadId}`;
    const existing = this.signalsStore.get(key) || [];
    existing.push(newSignal);
    this.signalsStore.set(key, existing);

    await domainEventMesh.publish(
      {
        eventType: 'ENGAGEMENT_SIGNAL_RECEIVED',
        eventVersion: '1.0.0',
        organizationId: signal.organizationId,
        correlationId: `eng-evt-${id}`,
        producer: 'self-driving-crm-service',
        aggregateId: signal.leadId,
        payload: {
          signalId: id,
          channel: signal.channel,
          signalType: signal.signalType,
          verified: newSignal.verified,
        },
      },
      { idempotencyKey: `engagement-signal:${id}` },
    );

    return newSignal;
  }

  /**
   * Avalia a necessidade de otimização de cadência baseada nos sinais reais.
   * Se um lead não atende ligações mas respondeu por WhatsApp/e-mail, propõe redução de chamadas.
   */
  async evaluateCadenceOptimization(params: {
    organizationId: string;
    leadId: string;
    recentSignals?: EngagementSignal[];
  }): Promise<CadenceRecommendation | null> {
    const { organizationId, leadId } = params;
    const key = `${organizationId}:${leadId}`;
    let signals = params.recentSignals || this.signalsStore.get(key) || [];

    if (signals.length === 0) {
      try {
        const dbSignals = await prisma.conversationSignal.findMany({
          where: { organizationId, leadId },
          orderBy: { createdAt: 'desc' },
          take: 10,
        });

        if (dbSignals.length > 0) {
          signals = dbSignals.map((ds) => ({
            id: ds.id,
            organizationId: ds.organizationId,
            leadId: ds.leadId,
            channel: (ds.channel === 'whatsapp'
              ? 'whatsapp'
              : ds.channel === 'email'
                ? 'email'
                : 'voice_call') as EngagementChannel,
            signalType: (ds.intent?.includes('interesse') || ds.intent === 'alta_intencao_compra'
              ? ds.channel === 'whatsapp'
                ? 'WHATSAPP_REPLIED'
                : 'EMAIL_REPLIED'
              : 'CALL_UNANSWERED') as EngagementSignalType,
            timestamp: ds.createdAt.toISOString(),
            verified: true,
            confidence: ds.confidence ?? 0.9,
          }));
        }
      } catch {
        // Fallback resiliente se o banco não estiver disponível em teste unitário isolado
      }
    }

    if (signals.length === 0) {
      return null;
    }

    // Contagem de sinais
    const unansweredCalls = signals.filter(
      (s) => s.channel === 'voice_call' && s.signalType === 'CALL_UNANSWERED',
    ).length;
    const answeredCalls = signals.filter(
      (s) => s.channel === 'voice_call' && s.signalType === 'CALL_ANSWERED',
    ).length;
    const whatsappReplies = signals.filter(
      (s) => s.channel === 'whatsapp' && s.signalType === 'WHATSAPP_REPLIED',
    ).length;
    const emailReplies = signals.filter(
      (s) => s.channel === 'email' && s.signalType === 'EMAIL_REPLIED',
    ).length;

    let recommendationAction: CadenceRecommendation['recommendedAction'] | null = null;
    let prioritizedChannel: EngagementChannel = 'email';
    let rationale = '';

    if (unansweredCalls >= 1 && whatsappReplies > 0) {
      recommendationAction = 'reduce_calls_shift_whatsapp';
      prioritizedChannel = 'whatsapp';
      rationale = `Lead não atendeu ${unansweredCalls} tentativa(s) de ligação, porém respondeu ativamente via WhatsApp. Recomendado migrar cadência para WhatsApp e reduzir chamadas de voz.`;
    } else if (unansweredCalls >= 3 && emailReplies > 0) {
      recommendationAction = 'switch_to_email_consultative';
      prioritizedChannel = 'email';
      rationale = `Baixa receptividade por voz (${unansweredCalls} chamadas não atendidas), com engajamento registrado por e-mail. Sugerida abordagem consultiva assíncrona.`;
    } else if (answeredCalls >= 1) {
      recommendationAction = 'accelerate_touchpoints';
      prioritizedChannel = 'voice_call';
      rationale =
        'Chamada atendida com sucesso. Recomenda-se acelerar agendamento de reunião de demonstração.';
    }

    if (!recommendationAction) {
      return null;
    }

    const recId = `rec-${randomUUID().substring(0, 8)}`;
    const recommendation: CadenceRecommendation = {
      id: recId,
      organizationId,
      leadId,
      recommendedAction: recommendationAction,
      prioritizedChannel,
      suggestedContactWindow: '14:00 - 17:00 (Ter-Qui)',
      rationale,
      autonomyLevel: 'DRAFT', // Prepara para revisão humana
      status: 'PENDING_REVIEW',
      proposedTouchAdjustments: [
        { order: 1, channel: prioritizedChannel, delayHoursFromPrevious: 0 },
        { order: 2, channel: prioritizedChannel, delayHoursFromPrevious: 24 },
        { order: 3, channel: 'email', delayHoursFromPrevious: 48 },
      ],
      createdAt: new Date().toISOString(),
    };

    const recKey = `${organizationId}:${recId}`;
    this.recommendationsStore.set(recKey, recommendation);

    await domainEventMesh.publish(
      {
        eventType: 'CADENCE_RECOMMENDATION_CREATED',
        eventVersion: '1.0.0',
        organizationId,
        correlationId: `cad-rec-${recId}`,
        producer: 'self-driving-crm-service',
        aggregateId: leadId,
        payload: {
          recommendationId: recId,
          recommendedAction: recommendation.recommendedAction,
          prioritizedChannel,
          autonomyLevel: recommendation.autonomyLevel,
        },
      },
      { idempotencyKey: `cadence-recommendation:${recId}` },
    );

    return recommendation;
  }

  /**
   * Identifica leads estagnados (> 15 dias sem avanço) e formula propostas de resgate.
   * Regra rígida: opt-out impede qualquer contato de reativação.
   */
  async detectStagnatedLeads(params: {
    organizationId: string;
    inactivityThresholdDays?: number;
    limit?: number;
  }): Promise<StagnantLeadAnalysis[]> {
    const { organizationId, inactivityThresholdDays = 15, limit = 20 } = params;
    const now = new Date();
    const results: StagnantLeadAnalysis[] = [];

    // Isolamento multi-tenant fail-closed: somente leads explicitamente vinculados
    // ao organizationId consultado são considerados. Leads sem organizationId
    // (dado legado/não atribuído) nunca vazam para nenhum tenant.
    // Prioriza leads semeados em memória (testes unitários); em produção, busca
    // diretamente do banco via Prisma com isolamento por organizationId.
    const seededLeads = Array.from(this.mockLeadsStore.values())
      .filter((lead) => lead.organizationId === organizationId)
      .slice(0, limit);

    let leads: Array<{
      organizationId?: string;
      leadId: string;
      leadName: string;
      currentStage: string;
      lastActivityAt: Date;
      hasActiveDeal: boolean;
      isWonOrLost: boolean;
      contactEmail?: string | null;
      contactPhone?: string | null;
    }>;

    if (seededLeads.length > 0) {
      leads = seededLeads;
    } else {
      try {
        const dbLeads = await prisma.lead.findMany({
          where: { organizationId },
          take: limit,
          orderBy: { updatedAt: 'asc' },
          select: {
            id: true,
            title: true,
            status: true,
            lastInteraction: true,
            updatedAt: true,
            createdAt: true,
            contact: { select: { name: true, email: true, whatsapp: true, phone: true } },
            company: { select: { tradeName: true, legalName: true } },
          },
        });

        leads = dbLeads.map((l) => ({
          organizationId,
          leadId: l.id,
          leadName: l.contact?.name || l.company?.tradeName || l.title || 'Lead sem nome',
          currentStage: l.status,
          lastActivityAt: l.lastInteraction || l.updatedAt || l.createdAt,
          hasActiveDeal: false,
          // Identificadores de contato para o sujeito de opt-out completo (handoff 44→17):
          // opt-out gravado só por e-mail/telefone também precisa bloquear a reativação.
          contactEmail: l.contact?.email ?? null,
          contactPhone: l.contact?.whatsapp ?? l.contact?.phone ?? null,
          isWonOrLost:
            l.status === LeadStatus.Negocios_Ganhos ||
            l.status === LeadStatus.Negocios_Perdidos ||
            l.status === LeadStatus.Lead_Desqualificado,
        }));
      } catch {
        leads = [];
      }
    }

    for (const lead of leads) {
      const daysInactive = Math.floor(
        (now.getTime() - lead.lastActivityAt.getTime()) / (1000 * 60 * 60 * 24),
      );

      if (daysInactive >= inactivityThresholdDays) {
        // Verificar trava mandatória de Opt-Out — sujeito completo (leadId + e-mail + telefone
        // do contato): `subjectsMatch` só casa por identificador compartilhado, então um
        // opt-out gravado apenas por e-mail/telefone (sem leadId) não seria detectado com
        // `{ leadId }` sozinho (achado da auditoria ONDA3-44 — correção do handoff 44→17).
        const optOutSubject = {
          leadId: lead.leadId,
          email: lead.contactEmail ?? null,
          phoneE164: lead.contactPhone ?? null,
        };
        const [optedOutVoice, optedOutEmail, optedOutWhatsApp] = await Promise.all([
          isOptedOut(this.optOutRepo, organizationId, optOutSubject, 'voice'),
          isOptedOut(this.optOutRepo, organizationId, optOutSubject, 'email'),
          isOptedOut(this.optOutRepo, organizationId, optOutSubject, 'whatsapp'),
        ]);
        const isOptedOutFlag =
          optedOutVoice ||
          optedOutEmail ||
          optedOutWhatsApp ||
          (await adaptiveMultichannelCadenceService.isLeadOptedOut(organizationId, lead.leadId));

        let eligible = !isOptedOutFlag && !lead.isWonOrLost;
        let ineligibilityReason: string | undefined;

        if (isOptedOutFlag) {
          eligible = false;
          ineligibilityReason = 'Lead solicitou opt-out formal (Art. 18 LGPD). Contato vedado.';
        } else if (lead.isWonOrLost) {
          eligible = false;
          ineligibilityReason =
            'Lead já encerrado formalmente no CRM (Ganho ou Perdido Definitivo).';
        }

        let strategy: StagnantLeadAnalysis['recommendedStrategy'];
        let copySubject: string | undefined;
        let bodySnippet: string | undefined;

        if (eligible) {
          if (daysInactive > 45) {
            strategy = 'consultative_breakup_email';
            copySubject = `Encerramento de contato consultivo — ${lead.leadName}`;
            bodySnippet =
              'Imagino que suas prioridades mudaram neste trimestre. Gostaria de encerrar nossos contatos para não sobrecarregar sua caixa de entrada.';
          } else if (daysInactive > 25) {
            strategy = 'share_relevant_case_study';
            copySubject = `Como empresas similares reduziram custos operacionais em 28%`;
            bodySnippet =
              'Compartilhando um estudo de caso recente que espelha o gargalo que conversamos anteriormente.';
          } else {
            strategy = 'diagnostic_refresh';
            copySubject = `Atualização rápida sobre o cenário da ${lead.leadName}`;
            bodySnippet =
              'Faz algumas semanas desde nossa última conversa. Gostaria de verificar se houve evolução no diagnóstico da operação.';
          }
        }

        const analysis: StagnantLeadAnalysis = {
          leadId: lead.leadId,
          leadName: lead.leadName,
          organizationId,
          daysInactive,
          currentStage: lead.currentStage,
          isOptedOut: isOptedOutFlag,
          hasActiveNegotiation: lead.hasActiveDeal,
          eligibleForReactivation: eligible,
          ineligibilityReason,
          recommendedStrategy: strategy,
          suggestedCopySubject: copySubject,
          suggestedBodySnippet: bodySnippet,
          confidence: eligible ? 0.9 : 1.0,
          analyzedAt: now.toISOString(),
        };

        results.push(analysis);

        await domainEventMesh.publish(
          {
            eventType: 'LEAD_STAGNATED',
            eventVersion: '1.0.0',
            organizationId,
            correlationId: `stag-${lead.leadId}`,
            producer: 'self-driving-crm-service',
            aggregateId: lead.leadId,
            payload: {
              leadId: lead.leadId,
              daysInactive,
              eligibleForReactivation: eligible,
            },
          },
          { idempotencyKey: `lead-stagnated:${lead.leadId}:${daysInactive}` },
        );

        if (eligible) {
          await domainEventMesh.publish(
            {
              eventType: 'LEAD_REACTIVATION_SUGGESTED',
              eventVersion: '1.0.0',
              organizationId,
              correlationId: `react-${lead.leadId}`,
              producer: 'self-driving-crm-service',
              aggregateId: lead.leadId,
              payload: {
                leadId: lead.leadId,
                strategy,
              },
            },
            { idempotencyKey: `lead-reactivation-suggested:${lead.leadId}:${daysInactive}` },
          );
        }
      }
    }

    return results;
  }

  /**
   * Aprovação humana e aplicação da recomendação de cadência.
   */
  async approveCadenceRecommendation(params: {
    organizationId: string;
    recommendationId: string;
    approvedBy: string;
  }): Promise<{
    success: boolean;
    recommendation: CadenceRecommendation;
    executionLog: string;
  }> {
    const { organizationId, recommendationId, approvedBy } = params;
    const recKey = `${organizationId}:${recommendationId}`;
    const rec = this.recommendationsStore.get(recKey);

    if (!rec) {
      throw new Error(
        `Recomendação ${recommendationId} não encontrada no tenant ${organizationId}.`,
      );
    }

    rec.status = 'APPROVED';
    rec.approvedAt = new Date().toISOString();
    rec.approvedBy = approvedBy;
    this.recommendationsStore.set(recKey, rec);

    await domainEventMesh.publish(
      {
        eventType: 'CADENCE_CHANGE_APPROVED',
        eventVersion: '1.0.0',
        organizationId,
        correlationId: `appr-${recommendationId}`,
        producer: 'self-driving-crm-service',
        aggregateId: rec.leadId,
        payload: {
          recommendationId,
          approvedBy,
          actionApplied: rec.recommendedAction,
        },
      },
      { idempotencyKey: `cadence-change-approved:${recommendationId}` },
    );

    await domainEventMesh.publish(
      {
        eventType: 'LEAD_REACTIVATED',
        eventVersion: '1.0.0',
        organizationId,
        correlationId: `react-exec-${rec.leadId}`,
        producer: 'self-driving-crm-service',
        aggregateId: rec.leadId,
        payload: {
          leadId: rec.leadId,
          newChannel: rec.prioritizedChannel,
        },
      },
      { idempotencyKey: `lead-reactivated:${rec.leadId}:${recommendationId}` },
    );

    logger.info(
      `[SelfDrivingCRM] Recomendação ${recommendationId} aprovada por ${approvedBy} para o lead ${rec.leadId}. Toques reajustados para ${rec.prioritizedChannel}.`,
    );

    return {
      success: true,
      recommendation: rec,
      executionLog: `Cadência ajustada com sucesso para priorizar canal ${rec.prioritizedChannel}. Supervisão validada por ${approvedBy}.`,
    };
  }

  // Utilitário para testes e simulação com suporte a multi-tenancy
  seedLead(lead: {
    organizationId?: string;
    leadId: string;
    leadName: string;
    currentStage: string;
    lastActivityAt: Date;
    hasActiveDeal: boolean;
    isWonOrLost: boolean;
  }): void {
    // Chave sempre prefixada pelo tenant para nunca colidir entre organizações.
    // Leads sem organizationId ficam sob um namespace isolado (`__unscoped__`)
    // e, por serem invisíveis ao filtro fail-closed de detectStagnatedLeads,
    // não vazam para nenhum tenant.
    const key = `${lead.organizationId ?? '__unscoped__'}:${lead.leadId}`;
    this.mockLeadsStore.set(key, lead);
  }

  clear(): void {
    this.signalsStore.clear();
    this.recommendationsStore.clear();
    this.mockLeadsStore.clear();
    this.optOutRepo = new InMemoryOptOutRepository();
  }
}

export const selfDrivingCrmService = new SelfDrivingCrmService();
