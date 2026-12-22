import { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import {
  assertRecordingKeyBelongsToTenant,
  buildRecordingObjectKey,
  buildSecureVoiceRecordingUpload,
  clampRecordingUrlTtl,
  DEFAULT_RECORDING_URL_TTL_SECONDS,
  DEFAULT_VOICE_KMS_KEY_ALIAS,
  deleteRecording,
  getPresignedRecordingDownloadUrl,
  getPresignedRecordingUploadUrl,
  InvalidRecordingKeyError,
  MAX_RECORDING_URL_TTL_SECONDS,
  MissingKmsEncryptionError,
  MissingRecordingConsentError,
  MissingRetentionPolicyError,
  type RecordingConsentProof,
  type VoiceUploadParams,
} from '../../../../src/features/voice-hub/recording/storage.js';

const ORG = 'tenant-voice';
const CALL = 'CA123456789';
const POLICY = 'retencao-sintetica-v1';

function validConsent(overrides: Partial<RecordingConsentProof> = {}): RecordingConsentProof {
  return {
    consentRecordId: 'consent-sintetico-1',
    organizationId: ORG,
    callSid: CALL,
    noticeVersion: 'aviso-gravacao-v1',
    noticePlayedAt: '2026-12-16T09:00:00.000Z',
    consentGrantedAt: '2026-12-16T09:00:05.000Z',
    status: 'granted',
    ...overrides,
  };
}

function validParams(overrides: Partial<VoiceUploadParams> = {}): VoiceUploadParams {
  return {
    bucket: 'birthhub-voice-vault',
    key: buildRecordingObjectKey(ORG, 'call-123'),
    audioBuffer: Buffer.from('RIFF....WAVEfmt '),
    organizationId: ORG,
    callSid: CALL,
    consent: validConsent(),
    retentionPolicyId: POLICY,
    serverSideEncryption: 'aws:kms',
    ...overrides,
  };
}

describe('Voice Recording SSE-KMS Encryption (Agente 62 Sol)', () => {
  it('rejects voice upload when ServerSideEncryption is missing or not aws:kms', () => {
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ serverSideEncryption: undefined })),
    ).toThrow(MissingKmsEncryptionError);
  });

  it('generates compliant S3 PutObject payload with SSE-KMS enforced when params are valid', () => {
    const payload = buildSecureVoiceRecordingUpload(
      validParams({
        ssekmsKeyId: 'arn:aws:kms:sa-east-1:123456789012:key/voice-custom-key',
      }),
    );

    expect(payload.ServerSideEncryption).toBe('aws:kms');
    expect(payload.SSEKMSKeyId).toBe('arn:aws:kms:sa-east-1:123456789012:key/voice-custom-key');
    expect(payload.Metadata.organizationId).toBe(ORG);
    expect(payload.Metadata.callSid).toBe(CALL);
    expect(payload.Metadata.encryptedAt).toBeDefined();
    expect(payload.Metadata.retentionPolicyId).toBe(POLICY);
    expect(payload.Metadata.consentRecordId).toBe('consent-sintetico-1');
    expect(payload.Metadata.noticeVersion).toBe('aviso-gravacao-v1');
    // Nenhum prazo hardcoded volta ao payload (a string 7y foi removida).
    expect(JSON.stringify(payload.Metadata)).not.toContain('7y');
  });

  it('uses default voice KMS key alias when specific key ID is not overridden', () => {
    const payload = buildSecureVoiceRecordingUpload(validParams());

    expect(payload.ServerSideEncryption).toBe('aws:kms');
    expect(payload.SSEKMSKeyId).toBe(DEFAULT_VOICE_KMS_KEY_ALIAS);
  });

  it('rejects upload without a retention policy', () => {
    expect(() => buildSecureVoiceRecordingUpload(validParams({ retentionPolicyId: '  ' }))).toThrow(
      MissingRetentionPolicyError,
    );
  });
});

describe('Recording consent gate B2-19 (Agente 62 Sol)', () => {
  it('rejects storage when consent proof is absent', () => {
    const params = validParams();
    // Simula chamador legado que ainda não envia a prova.
    delete (params as Partial<VoiceUploadParams>).consent;
    expect(() => buildSecureVoiceRecordingUpload(params)).toThrow(MissingRecordingConsentError);
  });

  it('rejects storage when consent was not granted', () => {
    const denied = validConsent({ status: 'denied' as RecordingConsentProof['status'] });
    expect(() => buildSecureVoiceRecordingUpload(validParams({ consent: denied }))).toThrow(
      MissingRecordingConsentError,
    );
  });

  it('rejects consent proof from another tenant or another call', () => {
    expect(() =>
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ organizationId: 'outro-tenant' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
    expect(() =>
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ callSid: 'CA-outra-chamada' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
  });

  it('rejects consent granted before the notice was played', () => {
    const inverted = validConsent({
      noticePlayedAt: '2026-12-16T09:00:05.000Z',
      consentGrantedAt: '2026-12-16T09:00:00.000Z',
    });
    expect(() => buildSecureVoiceRecordingUpload(validParams({ consent: inverted }))).toThrow(
      MissingRecordingConsentError,
    );
  });

  it('rejects consent proof without traceability ids or valid timestamps', () => {
    expect(() =>
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ consentRecordId: ' ' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
    expect(() =>
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ noticeVersion: '' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
    expect(() =>
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ consentGrantedAt: 'nao-e-data' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
  });
});

describe('Recording object key tenancy (Agente 62 Sol)', () => {
  it('builds tenant-scoped key and rejects traversal segments', () => {
    expect(buildRecordingObjectKey('org-1', 'call_9', '.opus')).toBe(
      'tenants/org-1/recordings/call_9.opus',
    );
    expect(() => buildRecordingObjectKey('../org-2', 'call-1')).toThrow(InvalidRecordingKeyError);
    expect(() => buildRecordingObjectKey('org-1', 'a/b')).toThrow(InvalidRecordingKeyError);
    expect(() => buildRecordingObjectKey('org-1', 'call-1', 'wav/evil')).toThrow(
      InvalidRecordingKeyError,
    );
  });

  it('denies cross-tenant or legacy unscoped key at point of use', () => {
    const key = buildRecordingObjectKey(ORG, 'call-123');
    expect(() => assertRecordingKeyBelongsToTenant('org-2', key)).toThrow(
      InvalidRecordingKeyError,
    );
    expect(() => assertRecordingKeyBelongsToTenant(ORG, 'recordings/call-123.wav')).toThrow(
      InvalidRecordingKeyError,
    );
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ key: 'recordings/call-123.wav' })),
    ).toThrow(InvalidRecordingKeyError);
  });

  it('rejects non-audio content type', () => {
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ contentType: 'application/pdf' })),
    ).toThrow(InvalidRecordingKeyError);
  });
});

/** Cliente S3 sintético: assinar URL é criptografia local, sem rede. */
function syntheticClient(): S3Client {
  return new S3Client({
    region: 'sa-east-1',
    endpoint: 'http://127.0.0.1:9000',
    forcePathStyle: true,
    credentials: { accessKeyId: 'sintetico', secretAccessKey: 'sintetico' },
  });
}

describe('Presigned recording URLs (Agente 62 Sol)', () => {
  const key = buildRecordingObjectKey(ORG, 'call-123');

  it('clamps TTL to default and hard ceiling', () => {
    expect(clampRecordingUrlTtl(0)).toBe(DEFAULT_RECORDING_URL_TTL_SECONDS);
    expect(clampRecordingUrlTtl(Number.NaN)).toBe(DEFAULT_RECORDING_URL_TTL_SECONDS);
    expect(clampRecordingUrlTtl(60)).toBe(60);
    expect(clampRecordingUrlTtl(999_999)).toBe(MAX_RECORDING_URL_TTL_SECONDS);
  });

  it('signs upload URL bound to tenant key, KMS, retention and consent metadata', async () => {
    const client = syntheticClient();
    const uploadUrl = await getPresignedRecordingUploadUrl(client, {
      bucket: 'birthhub-voice-vault',
      key,
      organizationId: ORG,
      callSid: CALL,
      consent: validConsent(),
      retentionPolicyId: POLICY,
      expiresInSeconds: 999_999,
    });
    expect(uploadUrl).toContain('/tenants/tenant-voice/recordings/call-123.wav?');
    expect(uploadUrl).toContain(`X-Amz-Expires=${MAX_RECORDING_URL_TTL_SECONDS}`);
    expect(uploadUrl).toContain('x-amz-server-side-encryption');
    expect(uploadUrl).toContain('x-amz-meta-retentionpolicyid=retencao-sintetica-v1');
    expect(uploadUrl).toContain('x-amz-meta-consentrecordid=consent-sintetico-1');

    const downloadUrl = await getPresignedRecordingDownloadUrl(client, {
      bucket: 'birthhub-voice-vault',
      key,
      organizationId: ORG,
    });
    expect(downloadUrl).toContain(`X-Amz-Expires=${DEFAULT_RECORDING_URL_TTL_SECONDS}`);
  });

  it('refuses to sign upload without consent/retention or download cross-tenant', async () => {
    const client = syntheticClient();
    await expect(
      getPresignedRecordingUploadUrl(client, {
        bucket: 'birthhub-voice-vault',
        key,
        organizationId: ORG,
        callSid: CALL,
        consent: validConsent({ organizationId: 'outro-tenant' }),
        retentionPolicyId: POLICY,
      }),
    ).rejects.toThrow(MissingRecordingConsentError);
    await expect(
      getPresignedRecordingUploadUrl(client, {
        bucket: 'birthhub-voice-vault',
        key,
        organizationId: ORG,
        callSid: CALL,
        consent: validConsent(),
        retentionPolicyId: '',
      }),
    ).rejects.toThrow(MissingRetentionPolicyError);
    await expect(
      getPresignedRecordingDownloadUrl(client, {
        bucket: 'birthhub-voice-vault',
        key,
        organizationId: 'org-2',
      }),
    ).rejects.toThrow(InvalidRecordingKeyError);
  });
});

describe('deleteRecording (Agente 62 Sol)', () => {
  const key = buildRecordingObjectKey(ORG, 'call-123');

  it('deletes and is idempotent when object is already absent', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(
        Object.assign(new Error('not found'), {
          name: 'NoSuchKey',
          $metadata: { httpStatusCode: 404 },
        }),
      );
    const client = { send } as unknown as S3Client;
    const params = { bucket: 'birthhub-voice-vault', key, organizationId: ORG };

    await expect(deleteRecording(client, params)).resolves.toEqual({
      deleted: true,
      alreadyAbsent: false,
    });
    await expect(deleteRecording(client, params)).resolves.toEqual({
      deleted: true,
      alreadyAbsent: true,
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('propagates real failures and denies cross-tenant delete', async () => {
    const client = {
      send: vi.fn().mockRejectedValue(new Error('storage indisponível')),
    } as unknown as S3Client;

    await expect(
      deleteRecording(client, { bucket: 'b', key, organizationId: ORG }),
    ).rejects.toThrow('storage indisponível');
    await expect(
      deleteRecording(client, { bucket: 'b', key, organizationId: 'org-2' }),
    ).rejects.toThrow(InvalidRecordingKeyError);
  });
});
