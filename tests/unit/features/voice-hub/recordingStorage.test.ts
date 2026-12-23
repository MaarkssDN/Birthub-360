import { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import {
  assertRecordingKeyBelongsToTenant,
  buildRecordingObjectKey,
  evaluateRecordingRetention,
  listTenantRecordings,
  selectRecordingPurgeCandidates,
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
  MissingRecordingConsentError,
  quarantineRecording,
  RecordingIntegrityError,
  RecordingQuarantineError,
  verifyRecordingObject,
  type RecordingConsentProof,
  type VoiceUploadParams,
} from '../../../../src/features/voice-hub/recording/storage.js';

const ORG = 'tenant-voice';
const KEY = buildRecordingObjectKey(ORG, 'call-123');
const POLICY = 'retencao-sintetica-v1';
const CONSENT = { status: 'granted' as const, grantedAt: '2026-12-13T12:00:00.000Z', evidenceId: 'consent-sintetico-1' };
const CALL = 'CA123456789';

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
    key: KEY,
    audioBuffer: Buffer.from('RIFF....WAVEfmt '),
    organizationId: ORG,
    callSid: 'CA123456789',
    retentionPolicyId: POLICY,
    consent: CONSENT,
    key: buildRecordingObjectKey(ORG, 'call-123'),
    callSid: CALL,
    consent: validConsent(),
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
    expect(payload.Key).toBe('tenants/tenant-voice/recordings/call-123.wav');
    expect(payload.Metadata.organizationId).toBe(ORG);
    expect(payload.Metadata.callSid).toBe('CA123456789');
    expect(payload.Metadata.encryptedAt).toBeDefined();
    expect(payload.Metadata.retentionPolicyId).toBe(POLICY);
    expect(payload.ContentLength).toBeGreaterThan(0);
    expect(payload.IfNoneMatch).toBe('*');
    expect(payload.Metadata.callSid).toBe(CALL);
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

  it('rejects non-audio content type', () => {
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ contentType: 'application/pdf' })),
    ).toThrow(InvalidRecordingKeyError);
  });
});

describe('Recording object key tenancy (Agente 62 Sol, Fatia A)', () => {
  quarantineRecording,
  RecordingIntegrityError,
  RecordingQuarantineError,
  verifyRecordingObject,
describe('Recording consent gate B2-19 (Agente 62 Sol)', () => {
  it('rejects storage when consent proof is absent', () => {
    const params = validParams();
    // Simula chamador legado que ainda não envia a prova.
    delete (params as Partial<VoiceUploadParams>).consent;
    expect(() => buildSecureVoiceRecordingUpload(params)).toThrow(MissingRecordingConsentError);
  it('rejects storage when consent was not granted', () => {
    const denied = validConsent({ status: 'denied' as RecordingConsentProof['status'] });
    expect(() => buildSecureVoiceRecordingUpload(validParams({ consent: denied }))).toThrow(
      MissingRecordingConsentError,
  it('rejects consent proof from another tenant or another call', () => {
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ organizationId: 'outro-tenant' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ callSid: 'CA-outra-chamada' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
  it('rejects consent granted before the notice was played', () => {
    const inverted = validConsent({
      noticePlayedAt: '2026-12-16T09:00:05.000Z',
      consentGrantedAt: '2026-12-16T09:00:00.000Z',
    });
    expect(() => buildSecureVoiceRecordingUpload(validParams({ consent: inverted }))).toThrow(
      MissingRecordingConsentError,
  it('rejects consent proof without traceability ids or valid timestamps', () => {
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ consentRecordId: ' ' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ noticeVersion: '' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
      buildSecureVoiceRecordingUpload(
        validParams({ consent: validConsent({ consentGrantedAt: 'nao-e-data' }) }),
      ),
    ).toThrow(MissingRecordingConsentError);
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
  it('denies cross-tenant or legacy unscoped key at point of use', () => {
    const key = buildRecordingObjectKey(ORG, 'call-123');
    expect(() => assertRecordingKeyBelongsToTenant('org-2', key)).toThrow(
    expect(() => assertRecordingKeyBelongsToTenant(ORG, 'recordings/call-123.wav')).toThrow(
      buildSecureVoiceRecordingUpload(validParams({ key: 'recordings/call-123.wav' })),
  });

  it('rejects non-audio content type', () => {
      buildSecureVoiceRecordingUpload(validParams({ contentType: 'application/pdf' })),
    ).toThrow(InvalidRecordingKeyError);
  });
});

describe('Presigned recording URLs (Agente 62 Sol, Fatia A)', () => {
/** Cliente S3 sintético: assinar URL é criptografia local, sem rede. */
function syntheticClient(): S3Client {
  return new S3Client({
    region: 'sa-east-1',
    endpoint: 'http://127.0.0.1:9000',
    forcePathStyle: true,
    credentials: { accessKeyId: 'sintetico', secretAccessKey: 'sintetico' },
  });
}

/** Head íntegro sintético p/ revalidação pré-download; send mockado, sem rede. */
function downloadClient(headOverrides: Record<string, unknown> = {}): {
  client: S3Client;
  send: ReturnType<typeof vi.fn>;
} {
  const client = syntheticClient();
  const send = vi.fn().mockResolvedValue({
    ContentLength: 12345,
    ContentType: 'audio/wav',
    ServerSideEncryption: 'aws:kms',
    ETag: '"etag-sintetico"',
    Metadata: {
      organizationid: ORG,
      callsid: CALL,
      consentrecordid: 'consent-sintetico-1',
      retentionpolicyid: POLICY,
    },
    ...headOverrides,
  });
  client.send = send as unknown as S3Client['send'];
  return { client, send };
}

function downloadParams(key: string) {
  return {
    bucket: 'birthhub-voice-vault',
    key,
    organizationId: ORG,
    callSid: CALL,
    consent: validConsent(),
    retentionPolicyId: POLICY,
  };
}

describe('Presigned recording URLs (Agente 62 Sol)', () => {
  const key = buildRecordingObjectKey(ORG, 'call-123');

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
    expect(clampRecordingUrlTtl(90.9)).toBe(90);
    expect(clampRecordingUrlTtl(0.5)).toBe(DEFAULT_RECORDING_URL_TTL_SECONDS);
  it('signs upload URL bound to tenant key, KMS, retention and consent metadata', async () => {
      key,
      callSid: CALL,
      consent: validConsent(),
      contentLength: 12345,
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
    expect(uploadUrl).toContain('x-amz-meta-consentrecordid=consent-sintetico-1');
    const { client: dlClient, send } = downloadClient();
    const downloadUrl = await getPresignedRecordingDownloadUrl(dlClient, downloadParams(key));
    expect(send).toHaveBeenCalledTimes(1);
  it('refuses to sign upload without consent/retention or download cross-tenant', async () => {
        key,
        callSid: CALL,
        consent: validConsent({ organizationId: 'outro-tenant' }),
        retentionPolicyId: POLICY,
        contentLength: 12345,
    ).rejects.toThrow(MissingRecordingConsentError);
        key,
        callSid: CALL,
        consent: validConsent(),
        contentLength: 12345,
        ...downloadParams(key),
        consent: validConsent({ organizationId: 'org-2' }),
  it('refuses download without vigente consent, retention or intact object', async () => {
    // Revogado/recusado/ausente: sem prova 'granted', sem URL e sem Head.
      validConsent({ status: 'revoked' as RecordingConsentProof['status'] }),
      validConsent({ callSid: 'CA-outra-chamada' }),
      undefined as unknown as RecordingConsentProof,
      const { client, send } = downloadClient();
      await expect(
        getPresignedRecordingDownloadUrl(client, { ...downloadParams(key), consent }),
      ).rejects.toThrow(MissingRecordingConsentError);
      expect(send).not.toHaveBeenCalled();
    const { client: noPolicy, send: noPolicySend } = downloadClient();
      getPresignedRecordingDownloadUrl(noPolicy, { ...downloadParams(key), retentionPolicyId: '' }),
    expect(noPolicySend).not.toHaveBeenCalled();
    // Objeto adulterado/divergente (outro consentimento, sem KMS): sem URL.
    for (const head of [
      {
        Metadata: {
          organizationid: ORG,
          callsid: CALL,
          consentrecordid: 'outro-consentimento',
          retentionpolicyid: POLICY,
        },
      },
      { ServerSideEncryption: 'AES256' },
      { ContentLength: 0 },
      const { client } = downloadClient(head);
      await expect(getPresignedRecordingDownloadUrl(client, downloadParams(key))).rejects.toThrow(
        RecordingIntegrityError,
describe('presigned upload size/bucket gates (Agente 62 Sol)', () => {
  const key = buildRecordingObjectKey(ORG, 'call-123');
  const base = {
    bucket: 'birthhub-voice-vault',
    key,
    organizationId: ORG,
    callSid: CALL,
    consent: validConsent(),
    retentionPolicyId: POLICY,
    contentLength: 12345,
  };
  it('refuses presigned upload without positive integer contentLength or bucket', async () => {
    for (const contentLength of [0, -1, 1.5, Number.NaN]) {
      await expect(
        getPresignedRecordingUploadUrl(client, { ...base, contentLength }),
      ).rejects.toThrow(InvalidRecordingKeyError);
      getPresignedRecordingUploadUrl(client, { ...base, bucket: '  ' }),
      getPresignedRecordingDownloadUrl(client, { ...downloadParams(key), bucket: '' }),
  it('rejects bare audio/ content type and preserves quarantine content type', async () => {
      buildSecureVoiceRecordingUpload(validParams({ contentType: 'audio/' })),
    const send = vi.fn().mockResolvedValue({});
    const client = { send } as unknown as S3Client;
    await quarantineRecording(client, {
      key,
      callSid: CALL,
      consentRecordId: 'consent-sintetico-1',
      retentionPolicyId: POLICY,
      noticeVersion: 'aviso-gravacao-v1',
      reason: 'integrity_failed',
    expect(send.mock.calls[0][0].input.ContentType).toBe('audio/wav');
  it('keeps retention evaluation reason in the error message', () => {
      evaluateRecordingRetention({ recordedAt: 'invalido', retentionDays: 90 }),
    ).toThrow(/recordedAt inválido/);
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
    const params = { bucket: 'birthhub-voice-vault', key: KEY, organizationId: ORG };
    const params = { bucket: 'birthhub-voice-vault', key, organizationId: ORG };

    await expect(deleteRecording(client, params)).resolves.toEqual({
      deleted: true,
      alreadyAbsent: false,
      deleteMarker: false,
      versionsPurged: true,
    });
    await expect(deleteRecording(client, params)).resolves.toEqual({
      deleted: true,
      alreadyAbsent: true,
      deleteMarker: false,
      versionsPurged: true,
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('bucket versionado: delete marker não é expurgo de versões', async () => {
    const client = {
      send: vi.fn().mockResolvedValue({ DeleteMarker: true, VersionId: 'marker-1' }),
    } as unknown as S3Client;
    await expect(
      deleteRecording(client, { bucket: 'birthhub-voice-vault', key, organizationId: ORG }),
    ).resolves.toEqual({
      deleted: true,
      alreadyAbsent: false,
      deleteMarker: true,
      versionsPurged: false,
    });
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
      deleteRecording(client, { bucket: 'b', key, organizationId: ORG }),
      deleteRecording(client, { bucket: 'b', key, organizationId: 'org-2' }),
});

describe('Storage hardening lote 40 (Agente 62 Sol)', () => {
  it('rejects malformed keys that only match the tenant prefix', () => {
    const malformed = [
      `tenants/${ORG}/recordings/`,
      `tenants/${ORG}/recordings/a/b.wav`,
      `tenants/${ORG}/recordings/.wav`,
      `tenants/${ORG}/recordings/call-123`,
      `tenants/${ORG}/recordings/call 123.wav`,
      `tenants/${ORG}/recordings/%2e%2e.wav`,
    ];
    for (const key of malformed) {
      expect(() => assertRecordingKeyBelongsToTenant(ORG, key)).toThrow(
        InvalidRecordingKeyError,
      );
    }

  it('rejects organizationId with path separators in tenant assertion', () => {
    expect(() =>
      assertRecordingKeyBelongsToTenant('org-1/recordings', 'tenants/org-1/recordings/recordings/call-123.wav'),
    ).toThrow(InvalidRecordingKeyError);
    expect(() => assertRecordingKeyBelongsToTenant('../org-2', 'tenants/../org-2/recordings/call-123.wav')).toThrow(
      InvalidRecordingKeyError,
    );

  it('rejects consent proof timestamped in the future', () => {
    const future = validConsent({
      noticePlayedAt: '2999-01-01T00:00:00.000Z',
      consentGrantedAt: '2999-01-01T00:00:05.000Z',
    });
    expect(() => buildSecureVoiceRecordingUpload(validParams({ consent: future }))).toThrow(
      MissingRecordingConsentError,
    );

  it('rejects empty audio buffer and empty bucket', () => {
    expect(() =>
      buildSecureVoiceRecordingUpload(validParams({ audioBuffer: Buffer.alloc(0) })),
    ).toThrow(InvalidRecordingKeyError);
    expect(() => buildSecureVoiceRecordingUpload(validParams({ bucket: '  ' }))).toThrow(
      InvalidRecordingKeyError,
    );
});

describe('verifyRecordingObject pós-upload (Agente 62 Sol)', () => {
  const key = buildRecordingObjectKey(ORG, 'call-123');
  const params = {
    bucket: 'birthhub-voice-vault',
    key,
    organizationId: ORG,
    callSid: CALL,
    consentRecordId: 'consent-sintetico-1',
    retentionPolicyId: POLICY,
  };
  const goodHead = {
    ContentLength: 12345,
    ContentType: 'audio/wav',
    ServerSideEncryption: 'aws:kms',
    ETag: '"etag-sintetico"',
    LastModified: new Date('2026-12-16T09:01:00.000Z'),
    Metadata: {
      organizationid: ORG,
      callsid: CALL,
      consentrecordid: 'consent-sintetico-1',
      retentionpolicyid: POLICY,
    },
  };

  it('approves object with size, audio type, SSE-KMS and matching metadata', async () => {
    const client = { send: vi.fn().mockResolvedValue(goodHead) } as unknown as S3Client;
    await expect(verifyRecordingObject(client, params)).resolves.toMatchObject({
      key,
      contentLength: 12345,
      contentType: 'audio/wav',
      etag: '"etag-sintetico"',
    });

  it('rejects empty, non-audio or non-KMS object with all reasons', async () => {
    const client = {
      send: vi.fn().mockResolvedValue({
        ...goodHead,
        ContentLength: 0,
        ContentType: 'application/pdf',
        ServerSideEncryption: 'AES256',
      }),
    } as unknown as S3Client;
    const error = await verifyRecordingObject(client, params).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RecordingIntegrityError);
    expect((error as RecordingIntegrityError).reasons).toHaveLength(3);

  it('rejects metadata mismatch (consent/retention/tenant/call)', async () => {
    const client = {
      send: vi.fn().mockResolvedValue({
        ...goodHead,
        Metadata: { ...goodHead.Metadata, consentrecordid: 'outro-consentimento' },
      }),
    } as unknown as S3Client;
    await expect(verifyRecordingObject(client, params)).rejects.toThrow(RecordingIntegrityError);

  it('denies cross-tenant key before any storage call', async () => {
    const send = vi.fn();
    const client = { send } as unknown as S3Client;
      verifyRecordingObject(client, { ...params, organizationId: 'org-2' }),
    expect(send).not.toHaveBeenCalled();
});

describe('quarantineRecording (Agente 62 Sol)', () => {
  const key = buildRecordingObjectKey(ORG, 'call-123');
  const params = {
    bucket: 'birthhub-voice-vault',
    key,
    organizationId: ORG,
    callSid: CALL,
    consentRecordId: 'consent-sintetico-1',
    retentionPolicyId: POLICY,
    noticeVersion: 'aviso-gravacao-v1',
    reason: 'consent_revoked' as const,
  };

  it('copies to tenant quarantine prefix with KMS/metadata, then deletes original', async () => {
    const send = vi.fn().mockResolvedValue({});
    const client = { send } as unknown as S3Client;

    await expect(quarantineRecording(client, params)).resolves.toEqual({
      quarantinedKey: `tenants/${ORG}/quarantine/call-123.wav`,
      originalDeleted: true,
      originalVersionsPurged: true,
    });
    expect(send).toHaveBeenCalledTimes(2);
    const copyInput = send.mock.calls[0][0].input;
    expect(copyInput.Key).toBe(`tenants/${ORG}/quarantine/call-123.wav`);
    expect(copyInput.ServerSideEncryption).toBe('aws:kms');
    expect(copyInput.Metadata.quarantineReason).toBe('consent_revoked');
    expect(copyInput.Metadata.originalKey).toBe(key);
    const deleteInput = send.mock.calls[1][0].input;
    expect(deleteInput.Key).toBe(key);

  it('does not delete original when the quarantine copy fails', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('copy indisponível'));
    const client = { send } as unknown as S3Client;

    await expect(quarantineRecording(client, params)).rejects.toThrow('copy indisponível');
    expect(send).toHaveBeenCalledTimes(1);

  it('reports incident explicitly when copy succeeds but original delete fails', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('delete indisponível'));
    const client = { send } as unknown as S3Client;

    const error = await quarantineRecording(client, params).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RecordingQuarantineError);
    expect((error as RecordingQuarantineError).quarantinedKey).toBe(
      `tenants/${ORG}/quarantine/call-123.wav`,
    );
    expect((error as RecordingQuarantineError).originalDeleted).toBe(false);

  it('denies cross-tenant quarantine before any storage call', async () => {
    const send = vi.fn();
    const client = { send } as unknown as S3Client;
      quarantineRecording(client, { ...params, organizationId: 'org-2' }),
    expect(send).not.toHaveBeenCalled();
});

describe('evaluateRecordingRetention / purge candidates (Agente 62 Sol)', () => {
  const now = new Date('2026-12-16T12:00:00.000Z');

  it('marks expired recording purge-eligible only after retentionUntil', () => {
    const evaluation = evaluateRecordingRetention({
      recordedAt: '2026-09-01T12:00:00.000Z',
      retentionDays: 90,
      now,
    });
    expect(evaluation.retentionUntil).toBe('2026-11-30T12:00:00.000Z');
    expect(evaluation).toMatchObject({
      expired: true,
      purgeEligible: true,
      reason: 'retention_expired',
    });

  it('keeps recording within retention not eligible', () => {
    expect(
      evaluateRecordingRetention({
        recordedAt: '2026-12-01T12:00:00.000Z',
        retentionDays: 90,
        now,
      }),
    ).toMatchObject({ expired: false, purgeEligible: false, reason: 'within_retention' });

  it('legal hold overrides expiration', () => {
    expect(
      evaluateRecordingRetention({
        recordedAt: '2020-01-01T00:00:00.000Z',
        retentionDays: 90,
        legalHold: true,
        now,
      }),
    ).toMatchObject({ expired: true, purgeEligible: false, reason: 'legal_hold' });

  it('fails closed on invalid date or retention days', () => {
    expect(() =>
      evaluateRecordingRetention({ recordedAt: 'não-é-data', retentionDays: 90, now }),
    ).toThrow(MissingRetentionPolicyError);
    for (const retentionDays of [0, -1, 1.5, Number.NaN, 36_501]) {
      expect(() =>
        evaluateRecordingRetention({
          recordedAt: '2026-12-01T12:00:00.000Z',
          retentionDays,
          now,
        }),
      ).toThrow(MissingRetentionPolicyError);
    }

  it('selects only expired tenant-valid candidates and reports skipped', () => {
    const expiredKey = buildRecordingObjectKey(ORG, 'call-old');
    const freshKey = buildRecordingObjectKey(ORG, 'call-new');
    const result = selectRecordingPurgeCandidates(
      [
        { key: expiredKey, organizationId: ORG, recordedAt: '2026-01-01T00:00:00.000Z', retentionDays: 90 },
        { key: freshKey, organizationId: ORG, recordedAt: '2026-12-10T00:00:00.000Z', retentionDays: 90 },
        { key: expiredKey, organizationId: 'org-2', recordedAt: '2026-01-01T00:00:00.000Z', retentionDays: 90 },
        { key: buildRecordingObjectKey(ORG, 'call-hold'), organizationId: ORG, recordedAt: '2026-01-01T00:00:00.000Z', retentionDays: 90, legalHold: true },
      ],
      now,
    );
    expect(result.eligible.map((c) => c.key)).toEqual([expiredKey]);
    expect(result.skipped).toHaveLength(3);
    expect(result.skipped.map((s) => s.reason)).toContain('legal_hold');
    expect(result.skipped.map((s) => s.reason)).toContain('within_retention');
    expect(result.skipped.map((s) => s.reason)).toContain('InvalidRecordingKeyError');
});

describe('listTenantRecordings (Agente 62 Sol)', () => {
  it('lists only strict tenant keys and reports malformed ones', async () => {
    const send = vi.fn().mockResolvedValue({
      IsTruncated: true,
      NextContinuationToken: 'token-proxima-pagina',
      Contents: [
        { Key: buildRecordingObjectKey(ORG, 'call-1'), Size: 100, ETag: '"a"' },
        { Key: `tenants/${ORG}/recordings/`, Size: 0 },
        { Key: `tenants/${ORG}/recordings/a/b.wav`, Size: 50 },
        { Key: 'tenants/org-2/recordings/call-9.wav', Size: 70 },
        { Key: buildRecordingObjectKey(ORG, 'call-2', 'mp3'), Size: 200 },
      ],
    });
    const client = { send } as unknown as S3Client;

    const result = await listTenantRecordings(client, {
      bucket: 'birthhub-voice-vault',
      organizationId: ORG,
      pageSize: 10_000,
    });
      listTenantRecordings(client, {
        bucket: 'birthhub-voice-vault',
        organizationId: ORG,
        continuationToken: 'x'.repeat(2001),
      }),
    ).rejects.toThrow(/continuationToken/);

    expect(result.recordings.map((r) => r.key)).toEqual([
      buildRecordingObjectKey(ORG, 'call-1'),
      buildRecordingObjectKey(ORG, 'call-2', 'mp3'),
    ]);
    expect(result.skippedKeys).toHaveLength(3);
    expect(result.nextContinuationToken).toBe('token-proxima-pagina');
    const input = send.mock.calls[0][0].input;
    expect(input.Prefix).toBe(`tenants/${ORG}/recordings/`);
    expect(input.MaxKeys).toBe(500);

  it('size inválido vai para skippedKeys, não vira gravação utilizável', async () => {
    const client = {
      send: vi.fn().mockResolvedValue({
        IsTruncated: false,
        Contents: [
          { Key: buildRecordingObjectKey(ORG, 'call-neg'), Size: -5 },
          { Key: buildRecordingObjectKey(ORG, 'call-nan'), Size: Number.NaN },
          { Key: buildRecordingObjectKey(ORG, 'call-ok'), Size: 10 },
        ],
      }),
    } as unknown as S3Client;
    const result = await listTenantRecordings(client, { bucket: 'b', organizationId: ORG });
    expect(result.recordings.map((r) => r.key)).toEqual([buildRecordingObjectKey(ORG, 'call-ok')]);
    expect(result.skippedKeys).toHaveLength(2);

  it('LastModified inválido vai para skippedKeys', async () => {
    const client = {
      send: vi.fn().mockResolvedValue({
        IsTruncated: false,
        Contents: [
          { Key: buildRecordingObjectKey(ORG, 'call-bad-date'), Size: 10, LastModified: new Date('inválida') },
          { Key: buildRecordingObjectKey(ORG, 'call-bad-etag'), Size: 10, ETag: 'x'.repeat(201) },
          { Key: buildRecordingObjectKey(ORG, 'call-ok'), Size: 10, LastModified: new Date() },
        ],
      }),
    } as unknown as S3Client;
    const result = await listTenantRecordings(client, { bucket: 'b', organizationId: ORG });
    expect(result.recordings.map((r) => r.key)).toEqual([buildRecordingObjectKey(ORG, 'call-ok')]);
    expect(result.skippedKeys).toHaveLength(2);

  it('rejects invalid organizationId before any storage call', async () => {
    const send = vi.fn();
    const client = { send } as unknown as S3Client;
      listTenantRecordings(client, {
        bucket: 'birthhub-voice-vault',
        organizationId: '../org-2',
      }),
    expect(send).not.toHaveBeenCalled();

  it('returns empty page without continuation when bucket has no recordings', async () => {
    const client = {
      send: vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] }),
    } as unknown as S3Client;
      listTenantRecordings(client, { bucket: 'b', organizationId: ORG }),
    ).resolves.toEqual({
      recordings: [],
      skippedKeys: [],
      nextContinuationToken: undefined,
      isTruncated: false,
    });

  it('bucket longo é rejeitado sem chamar S3', async () => {
    const send = vi.fn();
    const client = { send } as unknown as S3Client;
      listTenantRecordings(client, { bucket: 'b'.repeat(201), organizationId: ORG }),
    expect(send).not.toHaveBeenCalled();

  it('região longa é rejeitada sem chamar o S3', async () => {
    const send = vi.fn(async () => ({}));
    await expect(listTenantRecordings(
      { organizationId: 'org-1' },
      { client: { send } as never, bucket: 'birthub-recordings', region: 'r'.repeat(201) },
    )).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();

  it('endpoint longo é rejeitado sem chamar o S3', async () => {
    const send = vi.fn(async () => ({}));
    await expect(listTenantRecordings(
      { organizationId: 'org-1' },
      { client: { send } as never, bucket: 'birthub-recordings', endpoint: 'e'.repeat(2001) },
    )).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();

  it('pageSize negativo cai no mínimo', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: -5 });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(1);

  it('pageSize fracionário cai no inteiro', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: 1.9 });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(1);

  it('pageSize zero cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: 0 });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('pageSize enorme cai no teto', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: 100000 });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(500);

  it('pageSize NaN cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: Number.NaN });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('pageSize infinito cai no teto', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: Number.POSITIVE_INFINITY });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(500);

  it('pageSize -infinito cai no mínimo', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: Number.NEGATIVE_INFINITY });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(1);

  it('pageSize string cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: '50' as any });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('pageSize objeto cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: {} as any });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('pageSize array cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: [] as any });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('pageSize booleano cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: true as any });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('pageSize null cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: null as any });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('pageSize undefined cai no padrão', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, pageSize: undefined as any });
    expect(send.mock.calls[0][0].input.MaxKeys).toBe(100);

  it('cursor longo cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: 'x'.repeat(2001) } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor null cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: null } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor undefined cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: undefined } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor booleano cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: true } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor array cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: ['x'] } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor object cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: { value: 'x' } } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor Date cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: new Date() } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor RegExp cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: /x/ } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor Promise cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: Promise.resolve('x') } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor Map cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: new Map([['x', 1]]) } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();

  it('cursor Set cai no padrão sem chamar com token', async () => {
    const send = vi.fn().mockResolvedValue({ IsTruncated: false, Contents: [] });
    const client = { send } as unknown as S3Client;
    await listTenantRecordings(client, { bucket: 'b', organizationId: ORG, cursor: new Set(['x']) } as any);
    expect(send.mock.calls[0][0].input.ContinuationToken).toBeUndefined();
});
