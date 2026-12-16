/**
 * Secure Voice Recording Storage (Squad 60 - Agente 62 Sol)
 *
 * Upload de gravação de chamada só é preparado quando TODOS os gates passam,
 * em ordem fail-closed:
 * 1. Consentimento/aviso ao interlocutor comprovado (ressalva B2-19): sem
 *    prova válida do mesmo tenant e da mesma chamada, nada é armazenado.
 * 2. Política de retenção vigente declarada: nenhum prazo é hardcoded aqui.
 * 3. Criptografia SSE-KMS obrigatória.
 *
 * Este é o segundo gate (defesa em profundidade). O primeiro é anterior à
 * captura, no discador/provedor (Nando 61): sem aviso/consentimento, a
 * gravação nem começa. Aqui garantimos que, mesmo se algo for capturado,
 * ele não entra no storage sem a prova.
 */

import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { logger } from '../../../lib/logger.js';

export const DEFAULT_VOICE_KMS_KEY_ALIAS = 'alias/birthhub-voice-recordings';

/** TTL padrão de URL pré-assinada: suficiente p/ upload/download normal. */
export const DEFAULT_RECORDING_URL_TTL_SECONDS = 15 * 60; // 15 minutos
/** Teto duro: nenhum chamador pode pedir URL mais longa, nem explicitamente. */
export const MAX_RECORDING_URL_TTL_SECONDS = 60 * 60; // 1 hora

const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXTENSION = /^[a-zA-Z0-9]{1,10}$/;

export class InvalidRecordingKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidRecordingKeyError';
  }
}

/**
 * Chave do objeto escopada a um único tenant:
 * `tenants/<organizationId>/recordings/<callId>.<ext>`. Segmentos com
 * `..`, `/` ou byte nulo são rejeitados: nada escapa para outro tenant.
 */
export function buildRecordingObjectKey(
  organizationId: string,
  callId: string,
  extension = 'wav',
): string {
  if (!SAFE_SEGMENT.test(organizationId)) {
    throw new InvalidRecordingKeyError(
      `organizationId inválido para chave de gravação: "${organizationId}"`,
    );
  }
  if (!SAFE_SEGMENT.test(callId)) {
    throw new InvalidRecordingKeyError(`callId inválido para chave de gravação: "${callId}"`);
  }
  const ext = extension.replace(/^\./, '');
  if (!SAFE_EXTENSION.test(ext)) {
    throw new InvalidRecordingKeyError(`Extensão de áudio inválida: "${extension}"`);
  }
  return `tenants/${organizationId}/recordings/${callId}.${ext}`;
}

/**
 * Defesa em profundidade no ponto de uso: mesmo que a chave tenha sido
 * montada em outro lugar, ela precisa pertencer ao tenant solicitante
 * antes de assinar URL, preparar upload ou excluir.
 */
export function assertRecordingKeyBelongsToTenant(organizationId: string, key: string): void {
  const expectedPrefix = `tenants/${organizationId}/recordings/`;
  if (!key.startsWith(expectedPrefix) || key.includes('..')) {
    throw new InvalidRecordingKeyError(
      `Chave de gravação "${key}" não pertence ao tenant "${organizationId}" — acesso negado.`,
    );
  }
}

export function clampRecordingUrlTtl(expiresInSeconds: number): number {
  if (!Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) {
    return DEFAULT_RECORDING_URL_TTL_SECONDS;
  }
  return Math.min(expiresInSeconds, MAX_RECORDING_URL_TTL_SECONDS);
}

function assertAudioContentType(contentType: string): void {
  if (!contentType.startsWith('audio/')) {
    throw new InvalidRecordingKeyError(
      `ContentType de gravação deve ser audio/*, recebido: "${contentType}"`,
    );
  }
}

/**
 * Prova de aviso + consentimento do interlocutor para ESTA chamada.
 * `status` só aceita 'granted': recusa, revogação ou ausência de aviso
 * devem ser representadas pela ausência de prova válida, nunca por um
 * status alternativo que o storage pudesse aceitar por engano.
 */
export interface RecordingConsentProof {
  consentRecordId: string;
  organizationId: string;
  callSid: string;
  /** Versão do texto do aviso reproduzido ao interlocutor. */
  noticeVersion: string;
  /** ISO 8601: quando o aviso foi reproduzido. */
  noticePlayedAt: string;
  /** ISO 8601: quando o consentimento foi concedido (após o aviso). */
  consentGrantedAt: string;
  status: 'granted';
}

export interface VoiceUploadParams {
  bucket: string;
  key: string;
  audioBuffer: Buffer | Uint8Array;
  organizationId: string;
  callSid: string;
  /** Prova de aviso/consentimento (B2-19). Obrigatória, sem default. */
  consent: RecordingConsentProof;
  /** Política de retenção vigente da organização. Obrigatória, sem default. */
  retentionPolicyId: string;
  serverSideEncryption?: 'aws:kms';
  ssekmsKeyId?: string;
  contentType?: string;
}

export interface S3PutObjectEncryptedPayload {
  Bucket: string;
  Key: string;
  Body: Buffer | Uint8Array;
  ContentType: string;
  ServerSideEncryption: 'aws:kms';
  SSEKMSKeyId: string;
  Metadata: {
    organizationId: string;
    callSid: string;
    encryptedAt: string;
    retentionPolicyId: string;
    consentRecordId: string;
    noticeVersion: string;
  };
}

export class MissingRecordingConsentError extends Error {
  constructor(reason: string) {
    super(
      `Segurança de Voz [Sol]: Rejeitado armazenamento de gravação sem consentimento/aviso comprovado ao interlocutor. Motivo: ${reason}`,
    );
    this.name = 'MissingRecordingConsentError';
  }
}

export class MissingRetentionPolicyError extends Error {
  constructor() {
    super(
      'Segurança de Voz [Sol]: retentionPolicyId é obrigatório — gravação sem política de retenção vigente não é armazenada.',
    );
    this.name = 'MissingRetentionPolicyError';
  }
}

export class MissingKmsEncryptionError extends Error {
  constructor(reason: string) {
    super(
      `Segurança de Voz [Sol]: Rejeitado upload de áudio sem criptografia SSE-KMS obrigatória. Motivo: ${reason}`,
    );
    this.name = 'MissingKmsEncryptionError';
  }
}

function assertRecordingConsent(
  consent: RecordingConsentProof | undefined,
  organizationId: string,
  callSid: string,
): RecordingConsentProof {
  if (!consent) {
    throw new MissingRecordingConsentError('prova de consentimento ausente.');
  }
  if (consent.status !== 'granted') {
    throw new MissingRecordingConsentError(
      `status de consentimento "${String(consent.status)}" não autoriza gravação.`,
    );
  }
  if (!consent.consentRecordId?.trim() || !consent.noticeVersion?.trim()) {
    throw new MissingRecordingConsentError(
      'consentRecordId e noticeVersion são obrigatórios para rastreabilidade.',
    );
  }
  if (consent.organizationId !== organizationId || consent.callSid !== callSid) {
    throw new MissingRecordingConsentError(
      'prova de consentimento pertence a outro tenant ou a outra chamada.',
    );
  }
  const noticeAt = Date.parse(consent.noticePlayedAt);
  const grantedAt = Date.parse(consent.consentGrantedAt);
  if (!Number.isFinite(noticeAt) || !Number.isFinite(grantedAt)) {
    throw new MissingRecordingConsentError(
      'noticePlayedAt/consentGrantedAt devem ser datas ISO 8601 válidas.',
    );
  }
  if (grantedAt < noticeAt) {
    throw new MissingRecordingConsentError(
      'consentimento anterior ao aviso não é válido: o aviso precede a concessão.',
    );
  }
  return consent;
}

/**
 * Constrói e valida o payload de envio para o S3 garantindo consentimento
 * comprovado, política de retenção declarada e SSE-KMS estrito.
 */
export function buildSecureVoiceRecordingUpload(
  params: VoiceUploadParams,
): S3PutObjectEncryptedPayload {
  const {
    bucket,
    key,
    audioBuffer,
    organizationId,
    callSid,
    consent,
    retentionPolicyId,
    serverSideEncryption,
    ssekmsKeyId,
    contentType = 'audio/wav',
  } = params;

  const validConsent = assertRecordingConsent(consent, organizationId, callSid);
  assertRecordingKeyBelongsToTenant(organizationId, key);
  assertAudioContentType(contentType);

  if (!retentionPolicyId?.trim()) {
    throw new MissingRetentionPolicyError();
  }

  if (serverSideEncryption !== 'aws:kms') {
    logger.error(
      { organizationId, callSid, serverSideEncryption },
      'VoiceRecordingStorage: Tentativa de upload sem ServerSideEncryption="aws:kms". Upload bloqueado!',
    );
    throw new MissingKmsEncryptionError('O cabeçalho ServerSideEncryption deve ser "aws:kms".');
  }

  const effectiveKmsKey = ssekmsKeyId || DEFAULT_VOICE_KMS_KEY_ALIAS;
  if (!effectiveKmsKey) {
    throw new MissingKmsEncryptionError(
      'Chave KMS (SSEKMSKeyId) é obrigatória para gravações de áudio.',
    );
  }

  logger.info(
    {
      organizationId,
      callSid,
      bucket,
      key,
      ssekmsKeyId: effectiveKmsKey,
      retentionPolicyId,
      consentRecordId: validConsent.consentRecordId,
      noticeVersion: validConsent.noticeVersion,
    },
    'VoiceRecordingStorage: Upload de áudio criptografado com SSE-KMS preparado com sucesso.',
  );

  return {
    Bucket: bucket,
    Key: key,
    Body: audioBuffer,
    ContentType: contentType,
    ServerSideEncryption: 'aws:kms',
    SSEKMSKeyId: effectiveKmsKey,
    Metadata: {
      organizationId,
      callSid,
      encryptedAt: new Date().toISOString(),
      retentionPolicyId,
      consentRecordId: validConsent.consentRecordId,
      noticeVersion: validConsent.noticeVersion,
    },
  };
}

export interface PresignedRecordingUploadParams {
  bucket: string;
  key: string;
  organizationId: string;
  callSid: string;
  consent: RecordingConsentProof;
  retentionPolicyId: string;
  ssekmsKeyId?: string;
  contentType?: string;
  expiresInSeconds?: number;
}

/**
 * URL pré-assinada de PUT direto ao bucket, com os mesmos gates do upload
 * server-side (consentimento B2-19, retenção, chave do tenant) e SSE-KMS +
 * metadados embutidos na assinatura: o cliente não sobe o objeto sem a
 * criptografia nem troca a política/consentimento declarados.
 */
export async function getPresignedRecordingUploadUrl(
  client: S3Client,
  params: PresignedRecordingUploadParams,
): Promise<string> {
  const {
    bucket,
    key,
    organizationId,
    callSid,
    consent,
    retentionPolicyId,
    ssekmsKeyId,
    contentType = 'audio/wav',
    expiresInSeconds = DEFAULT_RECORDING_URL_TTL_SECONDS,
  } = params;

  const validConsent = assertRecordingConsent(consent, organizationId, callSid);
  assertRecordingKeyBelongsToTenant(organizationId, key);
  assertAudioContentType(contentType);
  if (!retentionPolicyId?.trim()) {
    throw new MissingRetentionPolicyError();
  }

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ServerSideEncryption: 'aws:kms',
    SSEKMSKeyId: ssekmsKeyId || DEFAULT_VOICE_KMS_KEY_ALIAS,
    Metadata: {
      organizationId,
      callSid,
      encryptedAt: new Date().toISOString(),
      retentionPolicyId,
      consentRecordId: validConsent.consentRecordId,
      noticeVersion: validConsent.noticeVersion,
    },
  });
  return getSignedUrl(client, command, { expiresIn: clampRecordingUrlTtl(expiresInSeconds) });
}

/**
 * URL pré-assinada de download. Nunca devolve URL pública permanente:
 * gravação de chamada só é alcançável por link fresco, do tenant, expirável.
 */
export async function getPresignedRecordingDownloadUrl(
  client: S3Client,
  params: {
    bucket: string;
    key: string;
    organizationId: string;
    expiresInSeconds?: number;
  },
): Promise<string> {
  assertRecordingKeyBelongsToTenant(params.organizationId, params.key);
  const command = new GetObjectCommand({ Bucket: params.bucket, Key: params.key });
  return getSignedUrl(client, command, {
    expiresIn: clampRecordingUrlTtl(params.expiresInSeconds ?? DEFAULT_RECORDING_URL_TTL_SECONDS),
  });
}

/**
 * Exclui a gravação do tenant. Idempotente: objeto já ausente é sucesso
 * (expurgo e erasure podem repetir sem erro). Qualquer outra falha sobe —
 * exclusão que falhou não pode ser reportada como cumprida.
 */
export async function deleteRecording(
  client: S3Client,
  params: { bucket: string; key: string; organizationId: string },
): Promise<{ deleted: true; alreadyAbsent: boolean }> {
  assertRecordingKeyBelongsToTenant(params.organizationId, params.key);
  try {
    await client.send(new DeleteObjectCommand({ Bucket: params.bucket, Key: params.key }));
    return { deleted: true, alreadyAbsent: false };
  } catch (error: unknown) {
    const name = (error as { name?: string })?.name;
    const statusCode = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
      ?.httpStatusCode;
    if (name === 'NoSuchKey' || statusCode === 404) {
      return { deleted: true, alreadyAbsent: true };
    }
    throw error;
  }
}
