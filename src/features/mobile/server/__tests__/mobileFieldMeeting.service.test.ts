import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FieldMeetingAudioPayload } from '../../offlineSync.service.js';

const mocks = vi.hoisted(() => ({
  s3Send: vi.fn(),
  leadFindFirst: vi.fn(),
  conversationUpdate: vi.fn(),
  conversationFindFirst: vi.fn(),
  runInTransaction: vi.fn(),
  deleteObject: vi.fn(),
  auditLog: vi.fn(),
  txConversationCreate: vi.fn(),
  txConsentCreate: vi.fn(),
  txSegmentCreate: vi.fn(),
}));

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class {
    send = mocks.s3Send;
  },
  PutObjectCommand: class {
    constructor(public input: unknown) {}
  },
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: mocks.leadFindFirst },
    copilotoConversation: {
      update: mocks.conversationUpdate,
      findFirst: mocks.conversationFindFirst,
    },
  },
  runInTransaction: mocks.runInTransaction,
}));

vi.mock('../../../../lib/storage/index.js', () => ({
  deleteObject: mocks.deleteObject,
}));

vi.mock('../../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: mocks.auditLog },
}));

vi.mock('../../../../shared/di/container.js', () => ({
  container: {
    resolve: () => {
      throw new Error('not registered');
    },
  },
}));

import { MobileFieldMeetingService } from '../mobileFieldMeeting.service.js';

function validPayload(overrides: Partial<FieldMeetingAudioPayload> = {}): FieldMeetingAudioPayload {
  const recordedAt = new Date(Date.now() - 60_000);
  return {
    title: 'Reunião de campo',
    leadId: 'lead-1',
    audioData: Buffer.from('abc').toString('base64'),
    audioMimeType: 'audio/webm;codecs=opus',
    audioSizeBytes: 3,
    durationMs: 1000,
    recordedAt: recordedAt.toISOString(),
    consentGranted: true,
    consentGrantedAt: new Date(recordedAt.getTime() - 1000).toISOString(),
    participantNames: ['Maria Silva'],
    consentMethod: 'FIELD_VERBAL_CONSENT',
    textVersion: 'v1.0',
    ...overrides,
  };
}

describe('MobileFieldMeetingService.syncFieldMeeting (sem falso sucesso)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STORAGE_ACCESS_KEY_ID = 'test-access';
    process.env.STORAGE_SECRET_ACCESS_KEY = 'test-secret';
    mocks.s3Send.mockResolvedValue({});
    mocks.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    mocks.conversationUpdate.mockResolvedValue({});
    mocks.conversationFindFirst.mockResolvedValue(null);
    mocks.deleteObject.mockResolvedValue(true);
    mocks.auditLog.mockResolvedValue(undefined);
    mocks.txConversationCreate.mockImplementation(async ({ data }: any) => ({
      id: data.id,
      title: data.title,
    }));
    mocks.txConsentCreate.mockResolvedValue({});
    mocks.txSegmentCreate.mockResolvedValue({});
    mocks.runInTransaction.mockImplementation(async (fn: any) =>
      fn({
        copilotoConversation: { create: mocks.txConversationCreate },
        copilotoConsentRecord: { create: mocks.txConsentCreate },
        copilotoTranscriptSegment: { create: mocks.txSegmentCreate },
      }),
    );
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('recusa sem áudio, tamanho divergente, consentimento posterior e sem lead', async () => {
    const service = new MobileFieldMeetingService();
    await expect(
      service.syncFieldMeeting('org-1', validPayload({ audioData: '' }), 'user-1'),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.syncFieldMeeting('org-1', validPayload({ audioSizeBytes: 99 }), 'user-1'),
    ).rejects.toMatchObject({ statusCode: 400 });
    const payload = validPayload();
    await expect(
      service.syncFieldMeeting(
        'org-1',
        validPayload({
          consentGrantedAt: new Date(
            new Date(payload.recordedAt!).getTime() + 10 * 60 * 1000,
          ).toISOString(),
        }),
        'user-1',
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.syncFieldMeeting('org-1', validPayload({ leadId: undefined }), 'user-1'),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.syncFieldMeeting('org-1', validPayload({ consentMethod: 'livre' }), 'user-1'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.s3Send).not.toHaveBeenCalled();
    expect(mocks.runInTransaction).not.toHaveBeenCalled();
  });

  it('lead fora da organização: 404 sem persistir áudio', async () => {
    mocks.leadFindFirst.mockResolvedValue(null);
    const service = new MobileFieldMeetingService();
    await expect(service.syncFieldMeeting('org-1', validPayload(), 'user-1')).rejects.toMatchObject(
      { statusCode: 404 },
    );
    expect(mocks.s3Send).not.toHaveBeenCalled();
  });

  it('sem credenciais de storage: 503 e nenhum registro criado', async () => {
    delete process.env.STORAGE_ACCESS_KEY_ID;
    delete process.env.STORAGE_SECRET_ACCESS_KEY;
    delete process.env.MINIO_ACCESS_KEY;
    delete process.env.MINIO_SECRET_KEY;
    const service = new MobileFieldMeetingService();
    await expect(service.syncFieldMeeting('org-1', validPayload(), 'user-1')).rejects.toMatchObject(
      { statusCode: 503 },
    );
    expect(mocks.runInTransaction).not.toHaveBeenCalled();
  });

  it('falha no S3: 503 e nenhum registro criado (item fica na fila)', async () => {
    mocks.s3Send.mockRejectedValue(new Error('s3 down'));
    const service = new MobileFieldMeetingService();
    await expect(service.syncFieldMeeting('org-1', validPayload(), 'user-1')).rejects.toMatchObject(
      { statusCode: 503 },
    );
    expect(mocks.runInTransaction).not.toHaveBeenCalled();
  });

  it('sucesso só após persistir áudio; consentimento vinculado ao titular com horário real', async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const service = new MobileFieldMeetingService({
      enqueueTranscribeConversationJob: enqueue,
    } as any);
    const payload = validPayload({ meetingNotes: 'nota de campo' });

    const result = await service.syncFieldMeeting('org-1', payload, 'user-1', '127.0.0.1');

    expect(result).toMatchObject({
      status: 'PROCESSING',
      audioPersisted: true,
      transcriptionQueued: true,
      leadId: 'lead-1',
    });
    expect(mocks.s3Send).toHaveBeenCalledTimes(1);
    const conversationData = mocks.txConversationCreate.mock.calls[0][0].data;
    expect(conversationData).toMatchObject({
      organizationId: 'org-1',
      leadId: 'lead-1',
      consentStatus: 'GRANTED',
      audioMimeType: 'audio/webm',
      audioSizeBytes: 3,
    });
    const consentData = mocks.txConsentCreate.mock.calls[0][0].data;
    expect(consentData.actorId).toBe('lead-1');
    expect(consentData.grantedAt.toISOString()).toBe(payload.consentGrantedAt);
    expect(mocks.auditLog).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('falha ao enfileirar transcrição: estado FAILED verdadeiro, áudio persistido', async () => {
    const service = new MobileFieldMeetingService({
      enqueueTranscribeConversationJob: vi.fn().mockRejectedValue(new Error('queue down')),
    } as any);

    const result = await service.syncFieldMeeting('org-1', validPayload(), 'user-1');

    expect(result.status).toBe('FAILED');
    expect(result.audioPersisted).toBe(true);
    expect(result.transcriptionQueued).toBe(false);
    expect(mocks.conversationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'FAILED' }),
      }),
    );
  });

  it('retry com mesma chave de idempotência deduplica sem persistir de novo', async () => {
    const key = 'idem_123e4567-e89b-12d3-a456-426614174000';
    mocks.conversationFindFirst.mockResolvedValue({
      id: 'conv-existing',
      title: 'Reunião de campo',
      status: 'PROCESSING',
      leadId: 'lead-1',
      audioObjectKey: 'copiloto-ia/org-1/conv-existing/audio.webm',
    });
    const service = new MobileFieldMeetingService();
    const result = await service.syncFieldMeeting(
      'org-1',
      validPayload(),
      'user-1',
      undefined,
      key,
    );
    expect(result).toMatchObject({ id: 'conv-existing', deduplicated: true, audioPersisted: true });
    expect(mocks.s3Send).not.toHaveBeenCalled();
    expect(mocks.runInTransaction).not.toHaveBeenCalled();
  });

  it('chave de idempotência inválida é recusada e chave válida é gravada na conversa', async () => {
    const service = new MobileFieldMeetingService({
      enqueueTranscribeConversationJob: vi.fn().mockResolvedValue(undefined),
    } as any);
    await expect(
      service.syncFieldMeeting('org-1', validPayload(), 'user-1', undefined, 'chave-livre'),
    ).rejects.toMatchObject({ statusCode: 400 });

    const key = 'idem_123e4567-e89b-12d3-a456-426614174000';
    const result = await service.syncFieldMeeting(
      'org-1',
      validPayload(),
      'user-1',
      undefined,
      key,
    );
    expect(result.deduplicated).toBe(false);
    expect(mocks.txConversationCreate.mock.calls[0][0].data.externalMeetingId).toBe(key);
  });

  it('falha na transação remove o objeto órfão e propaga o erro', async () => {
    mocks.runInTransaction.mockRejectedValue(new Error('tx failed'));
    const service = new MobileFieldMeetingService();
    await expect(service.syncFieldMeeting('org-1', validPayload(), 'user-1')).rejects.toThrow(
      'tx failed',
    );
    expect(mocks.deleteObject).toHaveBeenCalledTimes(1);
  });
});
