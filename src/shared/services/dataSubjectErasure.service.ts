import { createHash } from 'node:crypto';
import { requestContext } from '../../lib/async-context.js';
import { logger } from '../../lib/logger.js';
import { prisma, runInTransaction } from '../../lib/prisma.js';
import { getRedisClient, isRedisConfigured } from '../../lib/redis/client.js';
import { sanitizeAuditPayload } from '../../lib/security/auditSanitizer.js';
import { deleteObject } from '../../lib/storage/index.js';
import { AppError } from '../middlewares/errorHandler.js';

export interface ErasureTarget {
  organizationId: string;
  contactId: string;
  // Quem exerceu o direito de exclusão em nome do titular (ADMIN/GESTOR autenticado que chamou a
  // rota) — sem isto, o `requestContext` não carrega `userId`, e o UPDATE automático de auditoria
  // dessa extensão do Prisma (ver src/lib/prisma.ts, `auditableModels` inclui `Contact`) grava a
  // anonimização com `actorId` vazio, perdendo justamente o "quem" de uma ação irreversível de
  // LGPD. Opcional só para não quebrar chamadas indiretas (ex.: script/worker) sem ator humano.
  actorUserId?: string;
}

export interface ErasureResult {
  contactId: string;
  whatsAppMessagesMasked: number;
  conversationSignalsRedacted: number;
  timelineEventsRedacted: number;
  voiceCallLogsRedacted: number;
  copilotoTranscriptSegmentsRedacted: number;
  copilotoInsightsRedacted: number;
  copilotoAudiosDeleted: number;
  emailMessagesMasked: number;
  leadsAnonymized: number;
  notesMasked: number;
  activitiesMasked: number;
  attachmentsMasked: number;
  attachmentBlobsDeleted: number;
  attachmentBlobsPendingDeletion: number;
  /** Gravações de voz apagadas do storage próprio pós-commit. */
  voiceRecordingsDeleted: number;
  /**
   * Gravações cuja URL é do provedor externo (ex.: Bland): a referência local
   * foi anulada, mas o blob só o provedor apaga — pendência explícita, nunca
   * sucesso silencioso.
   */
  voiceRecordingsPendingProviderDeletion: number;
  priorAuditLogsPurged?: number;
  alreadyAnonymized: boolean;
}

/** Marca o registro como anonimizado — não é PII, então é seguro deixar visível/pesquisável. */
export const ANONYMIZED_CONTACT_NAME = '[titular anonimizado — LGPD]';

/**
 * Substitui `CopilotoTranscriptSegment.text` (não-nulável no schema — mesmo motivo de
 * `TimelineEvent.description` usar um placeholder em vez de `null`).
 */
export const ANONYMIZED_TRANSCRIPT_SEGMENT_TEXT = '[segmento de transcrição anonimizado — LGPD]';

/**
 * Anonimiza irreversivelmente os dados pessoais de um Contact (titular), a pedido do exercício do
 * direito de exclusão/anonimização do LGPD (Lei 13.709/2018, art. 18).
 *
 * Todas as mutações relacionais ocorrem dentro de uma transação interativa ACID
 * (`prisma.$transaction(async (tx) => { ... })`). Em caso de falha intermediária, nenhuma alteração
 * é commitada e o banco reverte ao estado original sem registros órfãos (DIV-AGENTE-21-001 / B-13).
 */
/**
 * Extrai a chave de storage próprio de uma recordingUrl, ou null se a URL é
 * de provedor externo. Só aceita prefixos conhecidos do nosso bucket —
 * nunca tenta apagar objeto arbitrário a partir de URL de terceiro.
 */
export function extractOwnStorageKey(
  recordingUrl: string,
  organizationId: string,
): string | null {
  let pathname: string;
  try {
    pathname = new URL(recordingUrl).pathname.replace(/^\/+/, '');
  } catch {
    return null;
  }
  const key = decodeURIComponent(pathname);
  if (key.startsWith(`copiloto-ia/${organizationId}/`) || key.startsWith('recordings/')) {
    return key;
  }
  return null;
}

export async function eraseDataSubject(target: ErasureTarget): Promise<ErasureResult> {
  return requestContext.run(
    { tenantId: target.organizationId, userId: target.actorUserId },
    async () => {
      // 1. Executa todas as alterações de banco atomicamente dentro de prisma.$transaction
      const txRunner =
        typeof runInTransaction === 'function'
          ? (fn: (tx: any) => Promise<any>) =>
              runInTransaction(fn, { organizationId: target.organizationId })
          : (fn: (tx: any) => Promise<any>) => fn(prisma);

      const dbResult = await txRunner(async (tx) => {
        const contact = await tx.contact.findFirst({
          where: { id: target.contactId, organizationId: target.organizationId },
        });
        if (!contact) {
          throw new AppError(
            `Contato ${target.contactId} não encontrado na organização ${target.organizationId}.`,
            404,
          );
        }

        const alreadyAnonymized = contact.name === ANONYMIZED_CONTACT_NAME;

        // Leads deste titular nesta organização
        const leads = await tx.lead.findMany({
          where: { contactId: target.contactId, organizationId: target.organizationId },
          select: { id: true },
        });
        const leadIds = leads.map((l: { id: string }) => l.id);

        // Supressão ANTES de destruir e-mail e telefone (DEBT-LGPD-001). Se o opt-out falhar,
        // a anonimização não começa: um retry ainda encontra os identificadores e nenhum canal
        // reabre o contato (B-13 e §27).
        const { toE164BR } = await import('../../lib/phone.js');
        const phoneE164 =
          contact.phone || contact.whatsapp
            ? toE164BR(contact.whatsapp ?? contact.phone ?? undefined)
            : null;
        const emailNormalized = contact.email ? contact.email.trim().toLowerCase() : null;

        if (leadIds.length > 0) {
          for (const leadId of leadIds) {
            await tx.optOutRecord.create({
              data: {
                organizationId: target.organizationId,
                scope: 'Global',
                leadId,
                email: emailNormalized,
                phoneE164,
                originChannel: 'manual',
                reason: 'LGPD Art. 18 - Direito de exclusão exercido pelo titular',
                evidence: 'Exercício de direito do titular sob LGPD',
                requestedBy: target.actorUserId ?? null,
              },
            });
          }
        } else if (emailNormalized || phoneE164) {
          await tx.optOutRecord.create({
            data: {
              organizationId: target.organizationId,
              scope: 'Global',
              leadId: null,
              email: emailNormalized,
              phoneE164,
              originChannel: 'manual',
              reason: 'LGPD Art. 18 - Direito de exclusão exercido pelo titular',
              evidence: 'Exercício de direito do titular sob LGPD',
              requestedBy: target.actorUserId ?? null,
            },
          });
        }

        if (!alreadyAnonymized) {
          await tx.contact.update({
            where: { id: target.contactId },
            data: {
              name: ANONYMIZED_CONTACT_NAME,
              phone: null,
              whatsapp: null,
              email: null,
              linkedin: null,
              birthDate: null,
              observations: null,
              customFields: {},
              // Quasi-identificadores: cargo/departamento/senioridade/fonte
              // reidentificam o titular mesmo sem nome/contato.
              role: null,
              department: null,
              source: null,
              seniority: null,
              emailStatus: null,
              aiProcessingConsent: null,
              // Índices cegos (HMAC) de e-mail/telefone: mantê-los permitiria
              // reconhecer o titular numa futura importação do mesmo dado.
              emailIndex: null,
              emailDomainIndex: null,
              phoneIndex: null,
              phoneLast8Index: null,
              phoneLast9Index: null,
              whatsappIndex: null,
              whatsappLast8Index: null,
              whatsappLast9Index: null,
            },
          });
        }

        // Mensagens de WhatsApp guardam PII própria (telefone/conteúdo).
        // Vínculo por contato, pelos leads dele ou pelo telefone capturado
        // antes da anonimização — mensagem sem contactId não escapa.
        const { count: whatsAppMessagesMasked } = await tx.whatsAppMessage.updateMany({
          where: {
            organizationId: target.organizationId,
            OR: [
              { contactId: target.contactId },
              ...(leadIds.length > 0 ? [{ leadId: { in: leadIds } }] : []),
              ...(phoneE164 ? [{ phoneE164 }] : []),
            ],
          },
          data: { body: null, phoneE164: '+5500000000000' },
        });

        // E-mails guardam PII própria (remetente/destinatário/assunto/corpo) e
        // não eram mascarados. Vínculo por lead do titular ou pelo e-mail
        // capturado antes da anonimização, sempre dentro do tenant.
        let emailMessagesMasked = 0;
        if (tx.emailMessage && typeof tx.emailMessage.updateMany === 'function') {
          const emailWhere: Record<string, unknown>[] = [];
          if (leadIds.length > 0) emailWhere.push({ leadId: { in: leadIds } });
          if (emailNormalized) {
            emailWhere.push({ fromEmail: emailNormalized }, { toEmail: emailNormalized });
          }
          if (emailWhere.length > 0) {
            const { count } = await tx.emailMessage.updateMany({
              where: { organizationId: target.organizationId, OR: emailWhere },
              data: {
                fromEmail: '[anonimizado-lgpd]@invalid',
                toEmail: '[anonimizado-lgpd]@invalid',
                subject: null,
                body: null,
              },
            });
            emailMessagesMasked = count;
          }
        }

        // Linha Lead: qualification/customFields/title/lossReason/tags podem
        // carregar PII do titular (contexto, dor mapeada, observações livres).
        // Valor comercial/status não são dado pessoal e ficam para métricas.
        let leadsAnonymized = 0;
        if (leadIds.length > 0 && typeof tx.lead.updateMany === 'function') {
          const { count } = await tx.lead.updateMany({
            where: { id: { in: leadIds }, organizationId: target.organizationId },
            data: {
              qualification: {},
              customFields: {},
              title: null,
              lossReason: null,
              tags: [],
            },
          });
          leadsAnonymized = count;
        }

        // Notas livres (rich text) ligadas ao contato ou aos leads dele.
        let notesMasked = 0;
        if (tx.note && typeof tx.note.updateMany === 'function') {
          const { count } = await tx.note.updateMany({
            where: {
              OR: [
                { contactId: target.contactId },
                ...(leadIds.length > 0 ? [{ leadId: { in: leadIds } }] : []),
              ],
            },
            data: { content: '[nota anonimizada — LGPD]' },
          });
          notesMasked = count;
        }

        // Atividades: observations é texto livre do SDR sobre o titular.
        let activitiesMasked = 0;
        if (leadIds.length > 0 && tx.activity && typeof tx.activity.updateMany === 'function') {
          const { count } = await tx.activity.updateMany({
            where: { leadId: { in: leadIds }, organizationId: target.organizationId },
            data: { observations: null },
          });
          activitiesMasked = count;
        }

        // Anexos do contato/leads: fileName pode conter PII e o blob é dado
        // do titular. Captura as chaves (só prefixo do tenant) para apagar
        // pós-commit; linha fica soft-deleted com nome mascarado.
        let attachmentsMasked = 0;
        let attachmentObjectKeys: string[] = [];
        if (tx.attachment && typeof tx.attachment.updateMany === 'function') {
          const attachmentWhere = {
            organizationId: target.organizationId,
            OR: [
              { contactId: target.contactId },
              ...(leadIds.length > 0 ? [{ leadId: { in: leadIds } }] : []),
            ],
          };
          if (typeof tx.attachment.findMany === 'function') {
            const rows = await tx.attachment.findMany({
              where: attachmentWhere,
              select: { objectKey: true },
            });
            attachmentObjectKeys = rows
              .map((r: { objectKey: string }) => r.objectKey)
              .filter((k: string) =>
                k.startsWith(`crm-attachments/${target.organizationId}/`),
              );
          }
          const { count } = await tx.attachment.updateMany({
            where: attachmentWhere,
            data: {
              fileName: '[anexo anonimizado — LGPD]',
              deletedAt: new Date(),
              deleteReason: 'LGPD art. 18 — erasure do titular',
            },
          });
          attachmentsMasked = count;
        }

        // Flywheel: approachText é a mensagem enviada ao titular (pode conter
        // nome/contexto) e o few-shot ativo continua alimentando prompts.
        // O embedding derivado não é anulável via Prisma (Unsupported) —
        // resíduo declarado para expurgo SQL com Pietro 11/Vera 12.
        if (leadIds.length > 0) {
          if (tx.flywheelApproachRecord?.updateMany) {
            await tx.flywheelApproachRecord.updateMany({
              where: { leadId: { in: leadIds }, organizationId: target.organizationId },
              data: { approachText: '[abordagem anonimizada — LGPD]', humanFeedbackNotes: null },
            });
          }
          if (tx.flywheelFewShotExample?.updateMany) {
            await tx.flywheelFewShotExample.updateMany({
              where: { leadId: { in: leadIds }, organizationId: target.organizationId },
              data: {
                approachText: '[abordagem anonimizada — LGPD]',
                humanFeedbackNotes: null,
                attributionEvidence: {},
                isActive: false,
              },
            });
          }
        }

        // DecisionMaker: quasi-identificadores do titular na empresa.
        if (tx.decisionMaker?.updateMany) {
          await tx.decisionMaker.updateMany({
            where: { contactId: target.contactId, organizationId: target.organizationId },
            data: { department: null, seniority: null, sourceUrl: null },
          });
        }
        // Snapshot de saúde do deal: fatores/motivos derivados da conversa.
        if (leadIds.length > 0 && tx.copilotoDealHealthSnapshot?.updateMany) {
          await tx.copilotoDealHealthSnapshot.updateMany({
            where: { leadId: { in: leadIds }, organizationId: target.organizationId },
            data: { factorsJson: {}, forecastReasons: [] },
          });
        }

        let conversationSignalsRedacted = 0;
        let timelineEventsRedacted = 0;
        let voiceCallLogsRedacted = 0;
        let voiceRecordingUrls: string[] = [];

        // Conversas do Copiloto Comercial IA ligadas a este titular
        const copilotoConversations = await tx.copilotoConversation.findMany({
          where: {
            organizationId: target.organizationId,
            OR: [
              { contactId: target.contactId },
              ...(leadIds.length > 0 ? [{ leadId: { in: leadIds } }] : []),
            ],
          },
          select: { id: true, audioObjectKey: true },
        });
        const copilotoConversationIds = copilotoConversations.map((c: { id: string }) => c.id);

        let copilotoTranscriptSegmentsRedacted = 0;
        let copilotoInsightsRedacted = 0;

        if (copilotoConversationIds.length > 0) {
          await tx.copilotoConversation.updateMany({
            where: {
              id: { in: copilotoConversationIds },
              organizationId: target.organizationId,
            },
            data: {
              // title costuma trazer nome do participante; externalMeetingId
              // religa a conversa à reunião de origem.
              title: null,
              externalMeetingId: null,
              audioObjectKey: null,
              audioDurationMs: null,
              audioSizeBytes: null,
              deletedAt: new Date(),
              deleteReason: 'LGPD Art. 18 - Titular Anonimizado',
            },
          });

          const { count: segmentsCount } = await tx.copilotoTranscriptSegment.updateMany({
            where: {
              conversationId: { in: copilotoConversationIds },
              organizationId: target.organizationId,
            },
            data: {
              text: ANONYMIZED_TRANSCRIPT_SEGMENT_TEXT,
              speakerLabel: null,
            },
          });
          copilotoTranscriptSegmentsRedacted = segmentsCount;

          const { count: insightsCount } = await tx.copilotoInsight.updateMany({
            where: {
              conversationId: { in: copilotoConversationIds },
              organizationId: target.organizationId,
            },
            // evidenceSegmentIds religa o insight aos segmentos da conversa.
            data: { valueJson: {}, evidenceSegmentIds: [] },
          });
          copilotoInsightsRedacted = insightsCount;

          await tx.copilotoCrmFieldSuggestion.updateMany({
            where: {
              conversationId: { in: copilotoConversationIds },
              organizationId: target.organizationId,
            },
            data: {
              previousValue: null,
              suggestedValue: '[valor anonimizado — LGPD]',
            },
          });

          await tx.copilotoCoachingEvaluation.updateMany({
            where: {
              conversationId: { in: copilotoConversationIds },
              organizationId: target.organizationId,
            },
            data: {
              rubricJson: {},
              overallScore: 0,
            },
          });
        }

        if (leadIds.length > 0) {
          const { count: signalsCount } = await tx.conversationSignal.updateMany({
            where: { leadId: { in: leadIds }, organizationId: target.organizationId },
            data: {
              summary: null,
              nextStep: null,
              objections: [],
              rawModelOutput: {},
            },
          });
          conversationSignalsRedacted = signalsCount;

          const { count: timelineCount } = await tx.timelineEvent.updateMany({
            where: { leadId: { in: leadIds } },
            data: { description: '[evento anonimizado — LGPD]' },
          });
          timelineEventsRedacted = timelineCount;

          if (typeof tx.voiceCallLog.findMany === 'function') {
            const recordings = await tx.voiceCallLog.findMany({
              where: {
                leadId: { in: leadIds },
                organizationId: target.organizationId,
                recordingUrl: { not: null },
              },
              select: { recordingUrl: true },
            });
            voiceRecordingUrls = recordings
              .map((r: { recordingUrl: string | null }) => r.recordingUrl)
              .filter((u: string | null): u is string => Boolean(u));
          }
          const { count: voiceCallLogsCount } = await tx.voiceCallLog.updateMany({
            where: { leadId: { in: leadIds }, organizationId: target.organizationId },
            data: {
              transcript: null,
              summary: null,
              recordingUrl: null,
            },
          });
          voiceCallLogsRedacted = voiceCallLogsCount;

          // DEBT-LGPD-002: memórias conversacionais de agentes (AgentMemory).
          // Vínculo estruturado leadId (DEM-20261211-010) além do padrão
          // legado em sessionId; errorMessage também pode conter PII.
          await tx.agentMemory.updateMany({
            where: {
              organizationId: target.organizationId,
              OR: [
                { leadId: { in: leadIds } },
                ...leadIds.map((leadId) => ({ sessionId: { contains: `lead_${leadId}` } })),
              ],
            },
            data: {
              messages: [],
              errorMessage: null,
            },
          });
        }

        // Anonimiza também memórias de agentes com chave direta de titular
        await tx.agentMemory.updateMany({
          where: {
            organizationId: target.organizationId,
            contactId: target.contactId,
          },
          data: {
            messages: [],
            errorMessage: null,
          },
        });

        // 1.5. Conservação regulatória de logs de auditoria (LGPD Art. 16, I / Agente 08 - Dora):
        // AuditLog é estritamente append-only e imutável por gatilho de banco (auditlog_no_mutation /
        // migration 20261114160000_auditlog_append_only_immutability).
        // Sob a LGPD (Art. 16, I), os registros de auditoria são mantidos para cumprimento de obrigação
        // legal pelo controlador. A imutabilidade do log é preservada sem mutação/deleção, e a comprovação
        // do exercício do direito é garantida pelo append do evento ERASURE_LGPD_ART_18 abaixo (sem PII direta,
        // apenas hash criptográfico SHA-256 do titular).
        const priorAuditLogsPurged = 0;

        // 2. Registro de auditoria imutável (sem PII direta) comprovando data, hora e hash do titular expurgado
        if (tx.auditLog && typeof tx.auditLog.create === 'function') {
          const subjectHash = createHash('sha256')
            .update(`${target.organizationId}:${target.contactId}`)
            .digest('hex');

          await tx.auditLog.create({
            data: {
              action: 'ERASURE_LGPD_ART_18',
              entity: 'Contact',
              entityId: target.contactId,
              actorId: target.actorUserId ?? null,
              tenantId: target.organizationId,
              details: JSON.stringify(
                sanitizeAuditPayload({
                  subjectHash,
                  whatsAppMessagesMasked,
                  conversationSignalsRedacted,
                  timelineEventsRedacted,
                  voiceCallLogsRedacted,
                  copilotoTranscriptSegmentsRedacted,
                  copilotoInsightsRedacted,
                  executedAt: new Date().toISOString(),
                }),
              ),
            },
          });
        }

        return {
          contactId: target.contactId,
          whatsAppMessagesMasked,
          conversationSignalsRedacted,
          timelineEventsRedacted,
          voiceCallLogsRedacted,
          copilotoTranscriptSegmentsRedacted,
          copilotoInsightsRedacted,
          priorAuditLogsPurged,
          alreadyAnonymized,
          copilotoConversations,
          emailMessagesMasked,
          leadsAnonymized,
          notesMasked,
          activitiesMasked,
          attachmentsMasked,
          attachmentObjectKeys,
          voiceRecordingUrls,
        };
      });

      // 3. Exclui fisicamente do Object Storage (MinIO/S3) os arquivos de áudio gravados (após commit da tx)
      let copilotoAudiosDeleted = 0;
      for (const conv of dbResult.copilotoConversations) {
        if (conv.audioObjectKey) {
          if (conv.audioObjectKey.startsWith(`copiloto-ia/${target.organizationId}/`)) {
            await deleteObject(conv.audioObjectKey);
            copilotoAudiosDeleted++;
          }
        }
      }

      // 3.1 Gravações de voz: apaga do storage próprio quando a URL é nossa;
      // URL de provedor externo vira pendência explícita (só ele apaga o blob).
      let voiceRecordingsDeleted = 0;
      let voiceRecordingsPendingProviderDeletion = 0;
      for (const url of dbResult.voiceRecordingUrls ?? []) {
        const key = extractOwnStorageKey(url, target.organizationId);
        if (!key) {
          voiceRecordingsPendingProviderDeletion++;
          continue;
        }
        try {
          await deleteObject(key);
          voiceRecordingsDeleted++;
        } catch (err) {
          voiceRecordingsPendingProviderDeletion++;
          logger.error(
            { err, contactId: target.contactId },
            '[lgpd] Falha ao apagar gravação de voz do storage próprio — reconciliar',
          );
        }
      }
      if (voiceRecordingsPendingProviderDeletion > 0) {
        logger.warn(
          {
            organizationId: target.organizationId,
            contactId: target.contactId,
            voiceRecordingsPendingProviderDeletion,
          },
          '[lgpd] Gravações de voz pendentes de exclusão no provedor/storage',
        );
      }

      // 3.2 Blobs de anexos do titular (chaves já filtradas por prefixo do tenant).
      let attachmentBlobsDeleted = 0;
      let attachmentBlobsPendingDeletion = 0;
      for (const key of dbResult.attachmentObjectKeys ?? []) {
        try {
          await deleteObject(key);
          attachmentBlobsDeleted++;
        } catch (err) {
          attachmentBlobsPendingDeletion++;
          logger.error(
            { err, contactId: target.contactId },
            '[lgpd] Falha ao apagar blob de anexo do titular — reconciliar',
          );
        }
      }

      // 4. Limpa chaves de cache no Redis associadas ao titular expurgado
      if (isRedisConfigured()) {
        try {
          const redis = getRedisClient();
          if (redis && typeof redis.del === 'function') {
            await redis.del(
              `contact:${target.organizationId}:${target.contactId}`,
              `titular:${target.contactId}`,
            );
          }
        } catch (cacheErr) {
          logger.warn(
            { cacheErr, contactId: target.contactId },
            'Falha não-bloqueante ao limpar cache Redis do titular',
          );
        }
      }

      logger.info(
        {
          organizationId: target.organizationId,
          contactId: target.contactId,
          whatsAppMessagesMasked: dbResult.whatsAppMessagesMasked,
          conversationSignalsRedacted: dbResult.conversationSignalsRedacted,
          timelineEventsRedacted: dbResult.timelineEventsRedacted,
          voiceCallLogsRedacted: dbResult.voiceCallLogsRedacted,
          copilotoTranscriptSegmentsRedacted: dbResult.copilotoTranscriptSegmentsRedacted,
          copilotoInsightsRedacted: dbResult.copilotoInsightsRedacted,
          copilotoAudiosDeleted,
          alreadyAnonymized: dbResult.alreadyAnonymized,
        },
        '[lgpd] Titular anonimizado transacionalmente a pedido de exercício de direito (LGPD art. 18).',
      );

      return {
        contactId: dbResult.contactId,
        whatsAppMessagesMasked: dbResult.whatsAppMessagesMasked,
        conversationSignalsRedacted: dbResult.conversationSignalsRedacted,
        timelineEventsRedacted: dbResult.timelineEventsRedacted,
        voiceCallLogsRedacted: dbResult.voiceCallLogsRedacted,
        copilotoTranscriptSegmentsRedacted: dbResult.copilotoTranscriptSegmentsRedacted,
        copilotoInsightsRedacted: dbResult.copilotoInsightsRedacted,
        copilotoAudiosDeleted,
        emailMessagesMasked: dbResult.emailMessagesMasked ?? 0,
        leadsAnonymized: dbResult.leadsAnonymized ?? 0,
        notesMasked: dbResult.notesMasked ?? 0,
        activitiesMasked: dbResult.activitiesMasked ?? 0,
        attachmentsMasked: dbResult.attachmentsMasked ?? 0,
        attachmentBlobsDeleted,
        attachmentBlobsPendingDeletion,
        voiceRecordingsDeleted,
        voiceRecordingsPendingProviderDeletion,
        priorAuditLogsPurged: dbResult.priorAuditLogsPurged,
        alreadyAnonymized: dbResult.alreadyAnonymized,
      };
    },
  );
}
