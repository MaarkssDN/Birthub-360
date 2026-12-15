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
  MissingRetentionPolicyError,
  type VoiceUploadParams,
} from '../../../../src/features/voice-hub/recording/storage.js';

const ORG = 'tenant-voice';
const KEY = buildRecordingObjectKey(ORG, 'call-123');
const POLICY = 'retencao-sintetica-v1';

function validParams(overrides: Partial<VoiceUploadParams> = {}): VoiceUploadParams {
  return {
    bucket: 'birthhub-voice-vault',
    key: KEY,
    audioBuffer: Buffer.from('RIFF....WAVEfmt '),
    organizationId: ORG,
    callSid: 'CA123456789',
    retentionPolicyId: POLICY,
    serverSideEncryption: 'aws:kms',
    ...overrides,
  };
}

/** Cliente S3 sintético: assinar URL é criptografia local, sem rede. */
function syntheticClient(): S3Client {
  return new S3Client({
    region: 'sa-east-1',
    endpoint: 'http://127.0.0.1:9000',
    forcePathStyle: true,
    credentials: { accessKeyId: 'sintetico', secretAccessKey: 'sintetico' },
  });
}

describe('Voice Recording SSE-KMS Encryption (Agente 62 Sol)', () => {
  it('rejects voice upload when ServerSideEncryption is missing or not aws:kms', () => {
    const invalidParams = validParams({ serverSideEncryption: undefined });

    expect(() => buildSecureVoiceRecordingUpload(invalidParams)).toThrow(
      MissingKmsEncryptionError,
    );
  });

  it('generates compliant S3 PutObject payload with SSE-KMS enforced when params are valid', () => {
    const payload = buildSecureVoiceRecordingUpload(
      validParams({
        ssekmsKeyId: 'arn:aws:kms:sa-east-1:123456789012:key/voice-custom-key',
      }),
    );

    expect(payload.ServerSideEncryption).toBe('aws:kms');
    expect(payload.SSEKMSKeyId).toBe('arn:aws:kms:sa-east-1:123456789012:key/voice-custom-key');
    expect(payload.Key).toBe('tenants/tenant-voice/recordings/call-123.wav');
    expect(payload.Metadata.organizationId).toBe(ORG);
    expect(payload.Metadata.callSid).toBe('CA123456789');
    expect(payload.Metadata.encryptedAt).toBeDefined();
    expect(payload.Metadata.retentionPolicyId).toBe(POLICY);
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

  it('rejects non-audio content type', () => {
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ contentType: 'application/pdf' })),
    ).toThrow(InvalidRecordingKeyError);
  });
});

describe('Recording object key tenancy (Agente 62 Sol, Fatia A)', () => {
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

  it('denies cross-tenant key at point of use', () => {
    expect(() => assertRecordingKeyBelongsToTenant('org-2', KEY)).toThrow(
      InvalidRecordingKeyError,
    );
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ organizationId: 'org-2' })),
    ).toThrow(InvalidRecordingKeyError);
    // Chave legada sem prefixo de tenant não é mais aceita.
    expect(() =>
      assertRecordingKeyBelongsToTenant(ORG, 'recordings/call-123.wav'),
    ).toThrow(InvalidRecordingKeyError);
  });
});

describe('Presigned recording URLs (Agente 62 Sol, Fatia A)', () => {
  it('clamps TTL to default and hard ceiling', () => {
    expect(clampRecordingUrlTtl(0)).toBe(DEFAULT_RECORDING_URL_TTL_SECONDS);
    expect(clampRecordingUrlTtl(Number.NaN)).toBe(DEFAULT_RECORDING_URL_TTL_SECONDS);
    expect(clampRecordingUrlTtl(60)).toBe(60);
    expect(clampRecordingUrlTtl(999_999)).toBe(MAX_RECORDING_URL_TTL_SECONDS);
  });

  it('signs upload URL bound to tenant key and download URL with clamped expiry', async () => {
    const client = syntheticClient();
    const uploadUrl = await getPresignedRecordingUploadUrl(client, {
      bucket: 'birthhub-voice-vault',
      key: KEY,
      organizationId: ORG,
      callSid: 'CA123456789',
      retentionPolicyId: POLICY,
      expiresInSeconds: 999_999,
    });
    expect(uploadUrl).toContain('/tenants/tenant-voice/recordings/call-123.wav?');
    expect(uploadUrl).toContain(`X-Amz-Expires=${MAX_RECORDING_URL_TTL_SECONDS}`);
    // SSE-KMS e política de retenção vão assinados: cliente não troca nenhum dos dois.
    expect(uploadUrl).toContain('x-amz-server-side-encryption');
    expect(uploadUrl).toContain('x-amz-meta-retentionpolicyid=retencao-sintetica-v1');

    const downloadUrl = await getPresignedRecordingDownloadUrl(client, {
      bucket: 'birthhub-voice-vault',
      key: KEY,
      organizationId: ORG,
    });
    expect(downloadUrl).toContain(`X-Amz-Expires=${DEFAULT_RECORDING_URL_TTL_SECONDS}`);
  });

  it('refuses to sign for another tenant or without retention policy', async () => {
    const client = syntheticClient();
    await expect(
      getPresignedRecordingDownloadUrl(client, {
        bucket: 'birthhub-voice-vault',
        key: KEY,
        organizationId: 'org-2',
      }),
    ).rejects.toThrow(InvalidRecordingKeyError);
    await expect(
      getPresignedRecordingUploadUrl(client, {
        bucket: 'birthhub-voice-vault',
        key: KEY,
        organizationId: ORG,
        callSid: 'CA1',
        retentionPolicyId: '',
      }),
    ).rejects.toThrow(MissingRetentionPolicyError);
  });
});

describe('deleteRecording (Agente 62 Sol, Fatia A)', () => {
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
    const params = { bucket: 'birthhub-voice-vault', key: KEY, organizationId: ORG };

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
      deleteRecording(client, { bucket: 'b', key: KEY, organizationId: ORG }),
    ).rejects.toThrow('storage indisponível');
    await expect(
      deleteRecording(client, { bucket: 'b', key: KEY, organizationId: 'org-2' }),
    ).rejects.toThrow(InvalidRecordingKeyError);
  });
});
