/**
 * Secure Voice Recording Storage (Squad 60 - Agente 62 Sol, Fatia A)
 *
 * Caminho único de storage de gravações de áudio: chave escopada por tenant,
 * SSE-KMS obrigatório em todo upload, URLs pré-assinadas curtas e exclusão
 * idempotente. Consolida o que o legado `src/lib/voice-hub/infrastructure/
 * objectStorage.ts` (Agente 60) tinha de bom — chave `tenants/<org>/...`,
 * anti-traversal e TTL com teto — com a exigência de KMS deste módulo.
 *
 * Retenção NÃO é declarada aqui: nenhum prazo é hardcoded. Quem grava informa
 * o `retentionPolicyId` vigente da organização; o prazo executável
 * (`retentionUntil`) e o expurgo são das Fatias B/C do desenho
 * `preparacao/62-sol-gravacao-audio-segura.md`. A antiga string de metadado
 * `voice-call-recordings-7y` foi removida por não ter fundamentação nem
 * mecanismo que a aplicasse.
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

/**
 * Segmento seguro de chave: sem `..`, sem `/`, sem byte nulo — nada que deixe
 * o segmento de um tenant escapar para o prefixo de outro.
 */
const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXTENSION = /^[a-zA-Z0-9]{1,10}$/;

export class MissingKmsEncryptionError extends Error {
  constructor(reason: string) {
    super(
      `Segurança de Voz [Sol]: Rejeitado upload de áudio sem criptografia SSE-KMS obrigatória. Motivo: ${reason}`,
    );
    this.name = 'MissingKmsEncryptionError';
  }
}

export class InvalidRecordingKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidRecordingKeyError';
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

/**
 * Constrói a chave do objeto escopada a um único tenant:
 * `tenants/<organizationId>/recordings/<callId>.<ext>`.
 * Toda gravação escrita ou lida por este módulo passa por aqui (ou tem a
 * chave conferida por `assertRecordingKeyBelongsToTenant`).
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
 * Defesa em profundidade: mesmo quando a chave foi supostamente construída
 * por `buildRecordingObjectKey` em outro lugar, confere no ponto de uso que
 * ela pertence ao tenant solicitante antes de assinar URL ou excluir.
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

export interface VoiceUploadParams {
  bucket: string;
  key: string;
  audioBuffer: Buffer | Uint8Array;
  organizationId: string;
  callSid: string;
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
  };
}

function assertRetentionPolicyId(retentionPolicyId: string): void {
  if (!retentionPolicyId?.trim()) {
    throw new MissingRetentionPolicyError();
  }
}

/**
 * Constrói e valida o payload de envio para o S3 garantindo SSE-KMS estrito,
 * chave do tenant e política de retenção declarada.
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
    retentionPolicyId,
    serverSideEncryption,
    ssekmsKeyId,
    contentType = 'audio/wav',
  } = params;

  assertRecordingKeyBelongsToTenant(organizationId, key);
  assertRetentionPolicyId(retentionPolicyId);

  if (!contentType.startsWith('audio/')) {
    throw new InvalidRecordingKeyError(
      `ContentType de gravação deve ser audio/*, recebido: "${contentType}"`,
    );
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
    { organizationId, callSid, bucket, key, ssekmsKeyId: effectiveKmsKey, retentionPolicyId },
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
    },
  };
}

export interface PresignedRecordingUploadParams {
  bucket: string;
  key: string;
  organizationId: string;
  callSid: string;
  retentionPolicyId: string;
  ssekmsKeyId?: string;
  contentType?: string;
  expiresInSeconds?: number;
}

/**
 * URL pré-assinada de PUT direto ao bucket, já com SSE-KMS e metadados de
 * retenção embutidos na assinatura — o cliente não consegue subir o objeto
 * sem a criptografia nem trocar a política declarada.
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
    retentionPolicyId,
    ssekmsKeyId,
    contentType = 'audio/wav',
    expiresInSeconds = DEFAULT_RECORDING_URL_TTL_SECONDS,
  } = params;

  assertRecordingKeyBelongsToTenant(organizationId, key);
  assertRetentionPolicyId(retentionPolicyId);
  if (!contentType.startsWith('audio/')) {
    throw new InvalidRecordingKeyError(
      `ContentType de gravação deve ser audio/*, recebido: "${contentType}"`,
    );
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
