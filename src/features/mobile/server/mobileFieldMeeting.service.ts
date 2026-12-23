/**
 * mobileFieldMeeting.service.ts
 *
 * Serviço de backend para ingestão e conciliação de reuniões de campo gravadas offline (Capacidade 6 - Mobile).
 * Conecta o payload gerado pelo OfflineSyncService à infraestrutura de Copiloto IA,
 * garantindo isolamento multi-tenant (RLS), consentimento LGPD auditável e transcrição automática.
 *
 * Verdade de estado: a sincronização só retorna sucesso depois que o áudio foi
 * persistido no storage de objetos e conversa + consentimento + auditoria foram
 * gravados na mesma transação. Falha de storage/validação rejeita a requisição
 * e o item permanece na fila offline do aparelho (sem falso sucesso).
 */

import { randomUUID } from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { logger } from '../../../lib/logger.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { deleteObject } from '../../../lib/storage/index.js';
import type { CopilotoTranscriptionQueuePort } from '../../../shared/contracts/copilotoTranscription.contract.js';
import type { LiveCallRiskPort } from '../../../shared/contracts/liveCallRisk.contract.js';
import { container } from '../../../shared/di/container.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { optionalTrimmedString } from '../../../shared/http/stringInput.js';
import {
  fieldMeetingAudioExtension,
  isFieldMeetingConsentMethod,
  isFieldMeetingConsentTextVersion,
  MAX_FIELD_MEETING_AUDIO_BYTES,
  MAX_FIELD_MEETING_DURATION_MS,
  MAX_FIELD_MEETING_NOTES_CHARS,
  MAX_FIELD_MEETING_TITLE_CHARS,
  MIN_FIELD_MEETING_DURATION_MS,
  normalizeFieldMeetingAudioMimeType,
  normalizeFieldMeetingParticipantNames,
  parseFieldMeetingTimestamp,
} from '../fieldMeetingConsent.js';
import type { FieldMeetingAudioPayload } from '../offlineSync.service.js';

export interface MobileFieldMeetingSyncResult {
  id: string;
  title: string;
  status: string;
  consentGranted: boolean;
  leadId: string;
  audioObjectKey: string;
  audioPersisted: true;
  transcriptionQueued: boolean;
  deduplicated: boolean;
  hasNotes: boolean;
}

const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const IDEMPOTENCY_KEY_PATTERN =
  /^idem_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class MobileFieldMeetingService {
  constructor(
    private transcriptionPort?: CopilotoTranscriptionQueuePort,
    private liveCallRiskPort?: LiveCallRiskPort,
  ) {}

  private getTranscriptionPort(): CopilotoTranscriptionQueuePort | null {
    if (this.transcriptionPort) return this.transcriptionPort;
    try {
      return container.resolve<CopilotoTranscriptionQueuePort>('CopilotoTranscriptionQueuePort');
    } catch {
      return null;
    }
  }

  private getLiveCallRiskPort(): LiveCallRiskPort | null {
    if (this.liveCallRiskPort) return this.liveCallRiskPort;
    try {
      return container.resolve<LiveCallRiskPort>('LiveCallRiskPort');
    } catch {
      return null;
    }
  }

  /**
   * Sincroniza uma reunião presencial de campo originada no app mobile.
   */
  async syncFieldMeeting(
    organizationId: string,
    input: FieldMeetingAudioPayload,
    userId?: string,
    clientIp?: string,
    idempotencyKey?: string,
  ): Promise<MobileFieldMeetingSyncResult> {
    if (idempotencyKey !== undefined && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new AppError('Chave de idempotência inválida.', 400);
    }
    if (!optionalTrimmedString(input.title, 'title')) {
      throw new AppError('Título da reunião de campo é obrigatório.', 400);
    }
    // Tipos validados ANTES de qualquer escrita (valor não-string → 400, nunca 500 tardio).
    const meetingNotes = optionalTrimmedString(input.meetingNotes, 'meetingNotes');
    if (
      !input.title?.trim() ||
      input.title.trim().length > MAX_FIELD_MEETING_TITLE_CHARS ||
      (meetingNotes?.length ?? 0) > MAX_FIELD_MEETING_NOTES_CHARS
    ) {
      throw new AppError('Título/anotações da reunião de campo fora dos limites.', 400);
    }
    const leadId = optionalTrimmedString(input.leadId, 'leadId');
    if (!leadId) {
      // Sem vínculo com o titular, erasure/retenção LGPD não alcançam a gravação.
      throw new AppError('Lead titular é obrigatório para gravação de campo (LGPD).', 400);
    }

    if (input.consentGranted !== true) {
      throw new AppError(
        'Gravação de reunião de campo rejeitada: ausência de consentimento verbal prévio do titular (LGPD).',
        400,
      );
    }
    const consentMethod = input.consentMethod || 'FIELD_VERBAL_CONSENT';
    const textVersion = input.textVersion || 'v1.0';
    if (!isFieldMeetingConsentMethod(consentMethod)) {
      throw new AppError('Método de consentimento não reconhecido.', 400);
    }
    if (!isFieldMeetingConsentTextVersion(textVersion)) {
      throw new AppError('Versão do texto de consentimento não reconhecida.', 400);
    }
    const participantNames = normalizeFieldMeetingParticipantNames(input.participantNames);
    if (!participantNames) {
      throw new AppError('Participantes que consentiram são obrigatórios (LGPD).', 400);
    }
    const consentGrantedAt = parseFieldMeetingTimestamp(input.consentGrantedAt);
    const recordedAt = parseFieldMeetingTimestamp(input.recordedAt);
    if (!consentGrantedAt || !recordedAt) {
      throw new AppError('Horários de consentimento/gravação são obrigatórios e válidos.', 400);
    }
    const now = new Date();
    if (
      consentGrantedAt.getTime() > recordedAt.getTime() + CLOCK_SKEW_TOLERANCE_MS ||
      recordedAt.getTime() > now.getTime() + CLOCK_SKEW_TOLERANCE_MS
    ) {
      throw new AppError('Consentimento deve preceder a gravação (LGPD).', 400);
    }

    const mimeType = normalizeFieldMeetingAudioMimeType(input.audioMimeType);
    if (!mimeType) {
      throw new AppError('Formato de áudio não suportado.', 400);
    }
    const durationMs = input.durationMs;
    if (
      typeof durationMs !== 'number' ||
      !Number.isFinite(durationMs) ||
      durationMs < MIN_FIELD_MEETING_DURATION_MS ||
      durationMs > MAX_FIELD_MEETING_DURATION_MS
    ) {
      throw new AppError('Duração do áudio inválida ou acima do limite.', 400);
    }
    if (
      typeof input.audioData !== 'string' ||
      input.audioData.length === 0 ||
      !BASE64_PATTERN.test(input.audioData)
    ) {
      throw new AppError('Áudio da reunião é obrigatório (base64 válido).', 400);
    }
    const audioBuffer = Buffer.from(input.audioData, 'base64');
    if (
      audioBuffer.length === 0 ||
      audioBuffer.length > MAX_FIELD_MEETING_AUDIO_BYTES ||
      audioBuffer.length !== input.audioSizeBytes
    ) {
      throw new AppError('Tamanho do áudio inválido ou divergente do declarado.', 400);
    }

    // Idempotência: retry da fila offline após sucesso com resposta perdida
    // não pode duplicar conversa/áudio/consentimento. A chave estável do item
    // (X-Idempotency-Key) é gravada em externalMeetingId, único por organização.
    if (idempotencyKey) {
      const existing = await prisma.copilotoConversation.findFirst({
        where: { organizationId, externalMeetingId: idempotencyKey },
        select: {
          id: true,
          title: true,
          status: true,
          leadId: true,
          audioObjectKey: true,
        },
      });
      if (existing?.audioObjectKey && existing.leadId) {
        return {
          id: existing.id,
          title: existing.title || input.title,
          status: existing.status,
          consentGranted: true,
          leadId: existing.leadId,
          audioObjectKey: existing.audioObjectKey,
          audioPersisted: true,
          transcriptionQueued: existing.status === 'PROCESSING' || existing.status === 'READY',
          deduplicated: true,
          hasNotes: Boolean(meetingNotes),
        };
      }
    }

    // Valida existência do lead nesta organização (titular vinculado).
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: { id: true },
    });
    if (!lead) {
      throw new AppError('Lead associado não encontrado nesta organização.', 404);
    }

    const conversationId = randomUUID();
    const extension = fieldMeetingAudioExtension(mimeType);
    const objectKey = `copiloto-ia/${organizationId}/${conversationId}/${randomUUID()}.${extension}`;
    const endedAt = new Date(recordedAt.getTime() + durationMs);

    // 1. Persiste o áudio ANTES de qualquer registro: falha aqui rejeita a
    // sincronização e o item continua na fila offline (sem falso sucesso).
    await this.persistAudioBuffer(objectKey, audioBuffer, mimeType);

    // 2. Conversa + consentimento + auditoria + notas na mesma transação.
    // AuditService dentro de runInTransaction relança em caso de falha:
    // não existe consentimento gravado sem trilha de auditoria.
    let conversation: { id: string; title: string | null };
    try {
      conversation = await runInTransaction(
        async (tx) => {
          const created = await tx.copilotoConversation.create({
            data: {
              id: conversationId,
              organizationId,
              source: 'MANUAL',
              status: 'PROCESSING',
              externalMeetingId: idempotencyKey ?? null,
              title: input.title.trim(),
              leadId,
              consentStatus: 'GRANTED',
              createdBy: userId || null,
              startedAt: recordedAt,
              endedAt,
              audioObjectKey: objectKey,
              audioMimeType: mimeType,
              audioSizeBytes: audioBuffer.length,
              audioDurationMs: Math.round(durationMs),
            },
          });

          await tx.copilotoConsentRecord.create({
            data: {
              organizationId,
              conversationId,
              method: consentMethod,
              textVersion,
              // Titular que concedeu (lead vinculado), não o operador.
              actorId: leadId,
              grantedAt: consentGrantedAt,
            },
          });

          await AuditService.log({
            action: 'CREATE',
            entity: 'COPILOTO_IA_CONSENT',
            entityId: conversationId,
            actorId: userId || 'system_mobile_sync',
            tenantId: organizationId,
            ipAddress: clientIp,
            afterState: {
              granted: true,
              method: consentMethod,
              textVersion,
              leadId,
              participantNames,
            },
          });

          if (meetingNotes) {
            await tx.copilotoTranscriptSegment.create({
              data: {
                organizationId,
                conversationId,
                startMs: 0,
                endMs: Math.round(durationMs),
                text: `[Anotações de Campo]: ${meetingNotes}`,
                speakerLabel: 'Consultor (Campo)',
                confidence: 1.0,
              },
            });
          }

          return created;
        },
        { organizationId },
      );
    } catch (err: any) {
      // Sem registro no banco, o objeto órfão não deve reter o áudio.
      await deleteObject(objectKey).catch(() => false);
      // Corrida de retries simultâneos: unique (organizationId, externalMeetingId)
      // barrou a duplicata; devolve a conversa vencedora como deduplicada.
      if (idempotencyKey && err?.code === 'P2002') {
        const existing = await prisma.copilotoConversation.findFirst({
          where: { organizationId, externalMeetingId: idempotencyKey },
          select: { id: true, title: true, status: true, leadId: true, audioObjectKey: true },
        });
        if (existing?.audioObjectKey && existing.leadId) {
          return {
            id: existing.id,
            title: existing.title || input.title,
            status: existing.status,
            consentGranted: true,
            leadId: existing.leadId,
            audioObjectKey: existing.audioObjectKey,
            audioPersisted: true,
            transcriptionQueued: existing.status === 'PROCESSING' || existing.status === 'READY',
            deduplicated: true,
            hasNotes: Boolean(meetingNotes),
          };
        }
      }
      throw err;
    }

    // 3. Transcrição: áudio já está persistido, então falha de fila não perde
    // a gravação — mas o estado retornado precisa ser verdadeiro (FAILED).
    let status = 'PROCESSING';
    let transcriptionQueued = false;
    try {
      const port = this.getTranscriptionPort();
      if (!port) throw new Error('Fila de transcrição indisponível.');
      await port.enqueueTranscribeConversationJob({ conversationId, organizationId });
      transcriptionQueued = true;
    } catch (jobErr: any) {
      status = 'FAILED';
      logger.warn(
        { err: jobErr, conversationId },
        'Falha ao enfileirar job de transcrição de reunião de campo',
      );
      await prisma.copilotoConversation
        .update({
          where: { id: conversationId, organizationId },
          data: {
            status: 'FAILED',
            transcriptionError: 'Falha ao enfileirar transcrição após sincronização mobile.',
          },
        })
        .catch((updateErr: any) =>
          logger.warn({ err: updateErr, conversationId }, 'Falha ao marcar conversa FAILED'),
        );
    }

    // 4. Elevação de Inteligência (Capacidade 6 Mobile ➔ Capacidade 1 RevOps):
    // Se há anotações de campo, avalia preventivamente riscos imediatos.
    if (meetingNotes) {
      try {
        const riskPort = this.getLiveCallRiskPort();
        if (riskPort) {
          const notesLower = meetingNotes.toLowerCase();
          const competitorMatches = [
            'concorrente',
            'proposta concorrente',
            'outro fornecedor',
          ].filter((c) => notesLower.includes(c));
          const competitorMentioned =
            competitorMatches.length > 0 ? 'Concorrente citado em campo' : null;

          const isNegative =
            notesLower.includes('insatisfeito') ||
            notesLower.includes('caro') ||
            notesLower.includes('rejeit');
          const objectionCategory =
            notesLower.includes('preço') || notesLower.includes('caro')
              ? 'preco_ou_orcamento'
              : competitorMentioned
                ? 'concorrente'
                : null;

          await riskPort.ingestLiveCallInsight(
            organizationId,
            {
              callId: `field-meeting-${conversationId.substring(0, 8)}`,
              dealId: leadId,
              timestamp: now,
              sentimentScore: isNegative ? -0.3 : 0.4,
              objectionCategory,
              competitorMentioned,
              suggestedRebuttal: objectionCategory
                ? 'Agendar alinhamento executivo para demonstrar ROI e diferenciais'
                : null,
            },
            now,
            { notify: true },
          );
        }
      } catch (riskErr: any) {
        logger.warn(
          { err: riskErr, leadId },
          'Detecção de risco preventivo em reunião de campo não bloqueia sincronização',
        );
      }
    }

    logger.info(
      {
        organizationId,
        conversationId,
        leadId,
        durationMs,
        transcriptionQueued,
      },
      'Reunião de campo sincronizada com sucesso no Copiloto IA',
    );

    return {
      id: conversation.id,
      title: conversation.title || input.title,
      status,
      consentGranted: true,
      leadId,
      audioObjectKey: objectKey,
      audioPersisted: true,
      transcriptionQueued,
      deduplicated: false,
      hasNotes: Boolean(meetingNotes),
    };
  }

  private async persistAudioBuffer(
    objectKey: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<void> {
    const accessKey = process.env.STORAGE_ACCESS_KEY_ID || process.env.MINIO_ACCESS_KEY;
    const secretKey = process.env.STORAGE_SECRET_ACCESS_KEY || process.env.MINIO_SECRET_KEY;
    if (!accessKey || !secretKey) {
      throw new AppError(
        'Storage de áudio não configurado; sincronização recusada sem persistir o áudio.',
        503,
      );
    }

    const endpoint =
      process.env.STORAGE_ENDPOINT || process.env.MINIO_ENDPOINT || 'http://localhost:9000';
    const region = process.env.STORAGE_REGION || 'us-east-1';
    const bucket = process.env.STORAGE_BUCKET || 'prospector-assets';

    const s3 = new S3Client({
      endpoint,
      region,
      credentials: {
        accessKeyId: accessKey,
        secretAccessKey: secretKey,
      },
      forcePathStyle: true,
    });

    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Body: buffer,
          ContentType: contentType,
        }),
      );
    } catch (err: any) {
      logger.warn({ err, objectKey }, 'Falha ao persistir áudio de campo no storage');
      throw new AppError('Falha ao persistir áudio da reunião; tente sincronizar novamente.', 503);
    }
  }
}

export const mobileFieldMeetingService = new MobileFieldMeetingService();
