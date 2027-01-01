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
  MAX_RECORDING_CONTENT_LENGTH_BYTES,
  MissingRetentionPolicyError,
  RecordingConsentRequiredError,
  type VoiceUploadParams,
} from '../../../../src/features/voice-hub/recording/storage.js';

const ORG = 'tenant-voice';
const KEY = buildRecordingObjectKey(ORG, 'call-123');
const POLICY = 'retencao-sintetica-v1';
const CONSENT = { status: 'granted' as const, grantedAt: '2026-12-13T12:00:00.000Z', evidenceId: 'consent-sintetico-1' };

function validParams(overrides: Partial<VoiceUploadParams> = {}): VoiceUploadParams {
  return {
    bucket: 'birthhub-voice-vault',
    key: KEY,
    audioBuffer: Buffer.from('RIFF....WAVEfmt '),
    organizationId: ORG,
    callSid: 'CA123456789',
    retentionPolicyId: POLICY,
    consent: CONSENT,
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
    expect(payload.ContentLength).toBeGreaterThan(0);
    expect(payload.IfNoneMatch).toBe('*');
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
      consent: CONSENT,
      contentLengthBytes: 12345,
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
      consent: CONSENT,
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
        consent: CONSENT,
      }),
    ).rejects.toThrow(InvalidRecordingKeyError);
    await expect(
      getPresignedRecordingUploadUrl(client, {
        bucket: 'birthhub-voice-vault',
        key: KEY,
        organizationId: ORG,
        callSid: 'CA1',
        retentionPolicyId: '',
        consent: CONSENT,
        contentLengthBytes: 10,
      }),
    ).rejects.toThrow(MissingRetentionPolicyError);
  });
});

describe('Consent gate + validações (Sol 62, lote consent-gate)', () => {
  it('fail-closed sem opt-in explícito vigente em upload, presigned PUT e GET', async () => {
    for (const consent of [
      { status: 'denied' as const },
      { status: 'revoked' as const, grantedAt: CONSENT.grantedAt, evidenceId: 'ev-1' },
      { status: 'unknown' as const },
      { status: 'granted' as const },
      { status: 'granted' as const, grantedAt: '2999-01-01T00:00:00.000Z', evidenceId: 'ev-1' },
    ]) {
      expect(() => buildSecureVoiceRecordingUpload(validParams({ consent }))).toThrow(
        RecordingConsentRequiredError,
      );
    }
    const client = syntheticClient();
    await expect(
      getPresignedRecordingUploadUrl(client, {
        bucket: 'b', key: KEY, organizationId: ORG, callSid: 'CA1',
        retentionPolicyId: POLICY, consent: { status: 'denied' }, contentLengthBytes: 10,
      }),
    ).rejects.toThrow(RecordingConsentRequiredError);
    await expect(
      getPresignedRecordingDownloadUrl(client, {
        bucket: 'b', key: KEY, organizationId: ORG, consent: { status: 'revoked' },
      }),
    ).rejects.toThrow(RecordingConsentRequiredError);
  });

  it('valida organizationId, sufixo da chave e formato/allowlist da retenção', () => {
    expect(() => assertRecordingKeyBelongsToTenant('org/evil', KEY)).toThrow(InvalidRecordingKeyError);
    expect(() =>
      assertRecordingKeyBelongsToTenant(ORG, `tenants/${ORG}/recordings/sub/call.wav`),
    ).toThrow(InvalidRecordingKeyError);
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ retentionPolicyId: 'x' })),
    ).toThrow(MissingRetentionPolicyError);
    expect(() =>
      buildSecureVoiceRecordingUpload(
        validParams({ allowedRetentionPolicyIds: ['outra-politica-v1'] }),
      ),
    ).toThrow(MissingRetentionPolicyError);
    expect(
      buildSecureVoiceRecordingUpload(validParams({ allowedRetentionPolicyIds: [POLICY] }))
        .Metadata.retentionPolicyId,
    ).toBe(POLICY);
  });

  it('presigned PUT assina tamanho exato e recusa acima do teto', async () => {
    const client = syntheticClient();
    const url = await getPresignedRecordingUploadUrl(client, {
      bucket: 'b', key: KEY, organizationId: ORG, callSid: 'CA1',
      retentionPolicyId: POLICY, consent: CONSENT, contentLengthBytes: 12345,
    });
    expect(url.toLowerCase()).toContain('content-length');
    await expect(
      getPresignedRecordingUploadUrl(client, {
        bucket: 'b', key: KEY, organizationId: ORG, callSid: 'CA1',
        retentionPolicyId: POLICY, consent: CONSENT,
        contentLengthBytes: MAX_RECORDING_CONTENT_LENGTH_BYTES + 1,
      }),
    ).rejects.toThrow(InvalidRecordingKeyError);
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
