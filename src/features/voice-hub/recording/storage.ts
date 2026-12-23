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
 * Secure Voice Recording Storage (Squad 60 - Agente 62 Sol)
 * Upload de gravação de chamada só é preparado quando TODOS os gates passam,
 * em ordem fail-closed:
 * 1. Consentimento/aviso ao interlocutor comprovado (ressalva B2-19): sem
 *    prova válida do mesmo tenant e da mesma chamada, nada é armazenado.
 * 2. Política de retenção vigente declarada: nenhum prazo é hardcoded aqui.
 * 3. Criptografia SSE-KMS obrigatória.
 * Este é o segundo gate (defesa em profundidade). O primeiro é anterior à
 * captura, no discador/provedor (Nando 61): sem aviso/consentimento, a
 * gravação nem começa. Aqui garantimos que, mesmo se algo for capturado,
 * ele não entra no storage sem a prova.
  CopyObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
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
/** Teto duro de tamanho de uma gravação (100 MiB): presigned PUT assina o tamanho exato. */
export const MAX_RECORDING_CONTENT_LENGTH_BYTES = 100 * 1024 * 1024;
const RETENTION_POLICY_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/;

/**
 * Segmento seguro de chave: sem `..`, sem `/`, sem byte nulo — nada que deixe
 * o segmento de um tenant escapar para o prefixo de outro.
 */
const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXTENSION = /^[a-zA-Z0-9]{1,10}$/;
const SAFE_SEGMENT = /^[a-zA-Z0-9_-]{1,200}$/;
export class InvalidRecordingKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidRecordingKeyError';
  }
}
 * Chave do objeto escopada a um único tenant:
 * `tenants/<organizationId>/recordings/<callId>.<ext>`. Segmentos com
 * `..`, `/` ou byte nulo são rejeitados: nada escapa para outro tenant.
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
 * Defesa em profundidade no ponto de uso: mesmo que a chave tenha sido
 * montada em outro lugar, ela precisa pertencer ao tenant solicitante
 * antes de assinar URL, preparar upload ou excluir.
export function assertRecordingKeyBelongsToTenant(organizationId: string, key: string): void {
  // organizationId com '/' montaria prefixo de outro tenant
  // (ex.: 'org-1/recordings/../../org-2'): segmento precisa ser seguro
  // antes de qualquer comparação de prefixo.
  if (!SAFE_SEGMENT.test(organizationId ?? '')) {
    throw new InvalidRecordingKeyError(
      `organizationId inválido para chave de gravação: "${organizationId}"`,
    );
  }
  // Formato exato de buildRecordingObjectKey: um único segmento de arquivo
  // seguro sob o prefixo do tenant. Só conferir o prefixo aceitaria chave
  // sem arquivo, aninhada (a/b.wav) ou com segmento vazio/oculto.
  const expectedPrefix = `tenants/${organizationId}/recordings/`;
  const fileSegment = key.startsWith(expectedPrefix) ? key.slice(expectedPrefix.length) : '';
  if (!/^[a-zA-Z0-9_-]{1,200}\.[a-zA-Z0-9]{1,10}$/.test(fileSegment)) {
    throw new InvalidRecordingKeyError(
      `Chave de gravação "${key}" não pertence ao tenant "${organizationId}" ou está malformada — acesso negado.`,
    );
  }
}
export function clampRecordingUrlTtl(expiresInSeconds: number): number {
  if (!Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) {
    return DEFAULT_RECORDING_URL_TTL_SECONDS;
  }
  // Presigner espera segundos inteiros: TTL fracionário/sub-segundo não é
  // declarado como válido — arredonda para baixo e abaixo de 1s cai no padrão.
  const wholeSeconds = Math.floor(expiresInSeconds);
  if (wholeSeconds < 1) return DEFAULT_RECORDING_URL_TTL_SECONDS;
  return Math.min(wholeSeconds, MAX_RECORDING_URL_TTL_SECONDS);
}
const AUDIO_CONTENT_TYPE = /^audio\/[a-zA-Z0-9][a-zA-Z0-9.+-]*$/;
function assertAudioContentType(contentType: string): void {
  if (!AUDIO_CONTENT_TYPE.test(contentType)) {
    throw new InvalidRecordingKeyError(
      `ContentType de gravação deve ser audio/*, recebido: "${contentType}"`,
    );
  }
}
function assertRecordingBucket(bucket: string): void {
  if (!bucket?.trim() || bucket.trim().length > 200) {
    throw new InvalidRecordingKeyError('bucket de gravações é obrigatório.');
  }
}
 * Prova de aviso + consentimento do interlocutor para ESTA chamada.
 * `status` só aceita 'granted': recusa, revogação ou ausência de aviso
 * devem ser representadas pela ausência de prova válida, nunca por um
 * status alternativo que o storage pudesse aceitar por engano.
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
  constructor(reason?: string) {
    super(
      reason ??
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

export class InvalidRecordingKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidRecordingKeyError';
  }
}

export class RecordingConsentRequiredError extends Error {
  constructor(reason: string) {
    super(
      `Segurança de Voz [Sol]: gravação bloqueada sem consentimento explícito vigente. Motivo: ${reason}`,
    );
    this.name = 'RecordingConsentRequiredError';
  }
}

/** Evidência de opt-in explícito do interlocutor, anterior à gravação. */
export interface RecordingConsentEvidence {
  status: 'granted' | 'denied' | 'revoked' | 'unknown';
  /** ISO-8601 do opt-in. Obrigatório quando status=granted. */
  grantedAt?: string;
  /** Identificador auditável da evidência (sem PII). Obrigatório quando granted. */
  evidenceId?: string;
}

/** Fail-closed: ausência, recusa, revogação ou evidência incompleta bloqueiam. */
export function assertRecordingConsent(consent: RecordingConsentEvidence | undefined): void {
  if (consent?.status !== 'granted') {
    throw new RecordingConsentRequiredError(`status=${consent?.status ?? 'ausente'}`);
  }
  if (!consent.evidenceId || !SAFE_SEGMENT.test(consent.evidenceId)) {
    throw new RecordingConsentRequiredError('evidenceId ausente ou inválido');
  }
  const grantedAt = consent.grantedAt ? Date.parse(consent.grantedAt) : Number.NaN;
  if (!Number.isFinite(grantedAt) || grantedAt > Date.now()) {
    throw new RecordingConsentRequiredError('grantedAt ausente, inválido ou futuro');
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
  const suffix = key.startsWith(expectedPrefix) ? key.slice(expectedPrefix.length) : '';
  if (!SAFE_SEGMENT.test(organizationId) || !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]{1,10}$/.test(suffix)) {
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
  /** Allowlist de políticas vigentes da org; se informada, o id precisa estar nela. */
  allowedRetentionPolicyIds?: readonly string[];
  consent: RecordingConsentEvidence;
  serverSideEncryption?: 'aws:kms';
  ssekmsKeyId?: string;
  contentType?: string;
}

export interface S3PutObjectEncryptedPayload {
  Bucket: string;
  Key: string;
  Body: Buffer | Uint8Array;
  ContentType: string;
  ContentLength: number;
  IfNoneMatch: '*';
  ServerSideEncryption: 'aws:kms';
  SSEKMSKeyId: string;
  Metadata: {
    organizationId: string;
    callSid: string;
    encryptedAt: string;
    retentionPolicyId: string;
  };
}

function assertRetentionPolicyId(
  retentionPolicyId: string,
  allowedRetentionPolicyIds?: readonly string[],
): void {
  if (!retentionPolicyId || !RETENTION_POLICY_ID.test(retentionPolicyId)) {
    throw new MissingRetentionPolicyError();
  }
  if (
    allowedRetentionPolicyIds !== undefined &&
    !allowedRetentionPolicyIds.includes(retentionPolicyId)
  ) {
    throw new MissingRetentionPolicyError();
  }
}

function assertContentLength(contentLengthBytes: number): void {
  if (
    !Number.isSafeInteger(contentLengthBytes) ||
    contentLengthBytes <= 0 ||
    contentLengthBytes > MAX_RECORDING_CONTENT_LENGTH_BYTES
  ) {
    throw new InvalidRecordingKeyError(
      `ContentLength de gravação inválido ou acima do teto de ${MAX_RECORDING_CONTENT_LENGTH_BYTES} bytes: ${contentLengthBytes}`,
    );
  }
}

/**
 * Constrói e valida o payload de envio para o S3 garantindo SSE-KMS estrito,
 * chave do tenant e política de retenção declarada.
function assertRecordingConsent(
  consent: RecordingConsentProof | undefined,
  callSid: string,
): RecordingConsentProof {
  if (!consent) {
    throw new MissingRecordingConsentError('prova de consentimento ausente.');
  if (consent.status !== 'granted') {
    throw new MissingRecordingConsentError(
      `status de consentimento "${String(consent.status)}" não autoriza gravação.`,
  if (!consent.consentRecordId?.trim() || !consent.noticeVersion?.trim()) {
    throw new MissingRecordingConsentError(
      'consentRecordId e noticeVersion são obrigatórios para rastreabilidade.',
  if (consent.organizationId !== organizationId || consent.callSid !== callSid) {
    throw new MissingRecordingConsentError(
      'prova de consentimento pertence a outro tenant ou a outra chamada.',
  const noticeAt = Date.parse(consent.noticePlayedAt);
  const grantedAt = Date.parse(consent.consentGrantedAt);
  if (!Number.isFinite(noticeAt) || !Number.isFinite(grantedAt)) {
    throw new MissingRecordingConsentError(
      'noticePlayedAt/consentGrantedAt devem ser datas ISO 8601 válidas.',
  if (grantedAt < noticeAt) {
    throw new MissingRecordingConsentError(
      'consentimento anterior ao aviso não é válido: o aviso precede a concessão.',
  // Prova com timestamp no futuro (além da tolerância de relógio) é forjada
  // ou de relógio não confiável: fail-closed.
  const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;
  if (grantedAt > Date.now() + CLOCK_SKEW_TOLERANCE_MS) {
    throw new MissingRecordingConsentError(
      'consentGrantedAt no futuro não é prova válida de consentimento.',
  return consent;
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
    retentionPolicyId,
    allowedRetentionPolicyIds,
    consent,
    serverSideEncryption,
    ssekmsKeyId,
    contentType = 'audio/wav',
  } = params;

  assertRecordingKeyBelongsToTenant(organizationId, key);
  assertRecordingConsent(consent);
  assertRetentionPolicyId(retentionPolicyId, allowedRetentionPolicyIds);
  assertContentLength(audioBuffer.byteLength);

  if (!contentType.startsWith('audio/')) {
    throw new InvalidRecordingKeyError(
      `ContentType de gravação deve ser audio/*, recebido: "${contentType}"`,
    );
  }

  const validConsent = assertRecordingConsent(consent, organizationId, callSid);
  assertAudioContentType(contentType);
  assertRecordingBucket(bucket);
  if (!audioBuffer || audioBuffer.byteLength === 0) {
      'audioBuffer vazio: gravação sem conteúdo não é armazenada nem conta como evidência.',
  if (!retentionPolicyId?.trim()) {
    throw new MissingRetentionPolicyError();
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
    ContentLength: audioBuffer.byteLength,
    IfNoneMatch: '*',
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
  retentionPolicyId: string;
  allowedRetentionPolicyIds?: readonly string[];
  consent: RecordingConsentEvidence;
  /** Tamanho exato assinado no PUT; cliente não sobe objeto maior nem outro tamanho. */
  contentLengthBytes: number;
  consent: RecordingConsentProof;
  /** Tamanho exato do áudio: assinado na URL, cliente não sobe vazio/gigante. */
  contentLength: number;
  ssekmsKeyId?: string;
  contentType?: string;
  expiresInSeconds?: number;
}

/**
 * URL pré-assinada de PUT direto ao bucket, já com SSE-KMS e metadados de
 * retenção embutidos na assinatura — o cliente não consegue subir o objeto
 * sem a criptografia nem trocar a política declarada.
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
    retentionPolicyId,
    allowedRetentionPolicyIds,
    consent,
    contentLengthBytes,
    contentLength,
    ssekmsKeyId,
    contentType = 'audio/wav',
    expiresInSeconds = DEFAULT_RECORDING_URL_TTL_SECONDS,
  } = params;

  assertRecordingKeyBelongsToTenant(organizationId, key);
  assertRecordingConsent(consent);
  assertRetentionPolicyId(retentionPolicyId, allowedRetentionPolicyIds);
  assertContentLength(contentLengthBytes);
  if (!contentType.startsWith('audio/')) {
    throw new InvalidRecordingKeyError(
      `ContentType de gravação deve ser audio/*, recebido: "${contentType}"`,
    );
  }
  const validConsent = assertRecordingConsent(consent, organizationId, callSid);
  assertAudioContentType(contentType);
  assertRecordingBucket(bucket);
  if (!Number.isInteger(contentLength) || contentLength <= 0) {
      'contentLength positivo é obrigatório na URL pré-assinada de upload.',
  if (!retentionPolicyId?.trim()) {
    throw new MissingRetentionPolicyError();

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: contentLengthBytes,
    IfNoneMatch: '*',
    ContentLength: contentLength,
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
    consent: RecordingConsentEvidence;
    expiresInSeconds?: number;
  },
): Promise<string> {
  assertRecordingKeyBelongsToTenant(params.organizationId, params.key);
  assertRecordingConsent(params.consent);
export interface PresignedRecordingDownloadParams {
  bucket: string;
  key: string;
  organizationId: string;
  callSid: string;
  /**
   * Prova vigente de aviso/consentimento (B2-19), revalidada na emissão:
   * revogação/recusa/ausência é representada pela ausência de prova
   * 'granted' do mesmo tenant e da mesma chamada — sem ela, sem URL.
   */
  consent: RecordingConsentProof;
  retentionPolicyId: string;
  expiresInSeconds?: number;
}

 * Antes de assinar, revalida no ponto de emissão o consentimento vigente e
 * a integridade do objeto (existe, tem conteúdo, é audio/*, está sob
 * SSE-KMS e carrega metadados idênticos aos gates de entrada): objeto
 * revogado/quarentenado, adulterado ou de outra chamada/consentimento não
 * ganha URL. A fonte de verdade da revogação (prova vigente) e a
 * autorização de quem pede (RBAC) seguem do chamador — aqui nada é emitido
 * sem a prova e sem o objeto íntegro comprovado.
  params: PresignedRecordingDownloadParams,
  const validConsent = assertRecordingConsent(
    params.consent,
    params.organizationId,
    params.callSid,
  );
  assertRecordingBucket(params.bucket);
  if (!params.retentionPolicyId?.trim()) {
    throw new MissingRetentionPolicyError();
  }
  await verifyRecordingObject(client, {
    bucket: params.bucket,
    key: params.key,
    organizationId: params.organizationId,
    callSid: params.callSid,
    consentRecordId: validConsent.consentRecordId,
    retentionPolicyId: params.retentionPolicyId,
  });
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
): Promise<{
  deleted: true;
  alreadyAbsent: boolean;
  /** Bucket versionado: delete sem VersionId só cria delete marker. */
  deleteMarker: boolean;
  /** false quando só há delete marker — versões antigas seguem no bucket. */
  versionsPurged: boolean;
}> {
  assertRecordingBucket(params.bucket);
    const result = await client.send(
      new DeleteObjectCommand({ Bucket: params.bucket, Key: params.key }),
    );
    // Verdade de estado: em bucket versionado o S3 responde DeleteMarker
    // e as versões anteriores continuam existindo — declarar expurgo
    // cumprido seria falso para erasure/LGPD. Quem chama decide o purge
    // de versões (ListObjectVersions + delete por VersionId).
    const deleteMarker = result.DeleteMarker === true;
    return {
      deleted: true,
      alreadyAbsent: false,
      deleteMarker,
      versionsPurged: !deleteMarker,
    };
  } catch (error: unknown) {
    const name = (error as { name?: string })?.name;
    const statusCode = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
      ?.httpStatusCode;
    if (name === 'NoSuchKey' || statusCode === 404) {
      return { deleted: true, alreadyAbsent: true };
      return { deleted: true, alreadyAbsent: true, deleteMarker: false, versionsPurged: true };
    }
    throw error;
  }
}

export class RecordingIntegrityError extends Error {
  readonly reasons: string[];

  constructor(reasons: string[]) {
    super(
      `Segurança de Voz [Sol]: gravação reprovada na verificação de integridade: ${reasons.join('; ')}`,
    );
    this.name = 'RecordingIntegrityError';
    this.reasons = reasons;
  }
}

export interface VerifiedRecordingObject {
  key: string;
  contentLength: number;
  contentType: string;
  etag: string;
  lastModified?: Date;
}

/**
 * Verificação pós-upload (obrigatória antes de tratar o objeto como
 * gravação válida, transcrever ou expor): o objeto precisa existir, ter
 * conteúdo, ser audio/*, estar sob SSE-KMS e carregar metadados idênticos
 * aos gates de entrada (tenant, chamada, consentimento, retenção).
 * Qualquer divergência reprova fail-closed com todos os motivos — objeto
 * reprovado vai para quarentena/expurgo, nunca para uso.
 */
export async function verifyRecordingObject(
  client: S3Client,
  params: {
    bucket: string;
    key: string;
    organizationId: string;
    callSid: string;
    consentRecordId: string;
    retentionPolicyId: string;
  },
): Promise<VerifiedRecordingObject> {
  assertRecordingKeyBelongsToTenant(params.organizationId, params.key);
  assertRecordingBucket(params.bucket);

  const head = await client.send(new HeadObjectCommand({ Bucket: params.bucket, Key: params.key }));

  const reasons: string[] = [];
  if (!head.ContentLength || head.ContentLength <= 0) {
    reasons.push('objeto vazio ou sem ContentLength');
  }
  if (!head.ContentType || !AUDIO_CONTENT_TYPE.test(head.ContentType)) {
    reasons.push(`ContentType não é audio/*: "${head.ContentType ?? 'ausente'}"`);
  }
  if (head.ServerSideEncryption !== 'aws:kms') {
    reasons.push(`ServerSideEncryption não é aws:kms: "${head.ServerSideEncryption ?? 'ausente'}"`);
  }
  if (!head.ETag) {
    reasons.push('ETag ausente');
  }
  // S3 normaliza chaves de metadados para minúsculas.
  const metadata = head.Metadata ?? {};
  const expected: Record<string, string> = {
    organizationid: params.organizationId,
    callsid: params.callSid,
    consentrecordid: params.consentRecordId,
    retentionpolicyid: params.retentionPolicyId,
  };
  for (const [field, value] of Object.entries(expected)) {
    if (metadata[field] !== value) {
      reasons.push(`metadado ${field} divergente ou ausente`);
    }
  }

  if (reasons.length > 0) {
    logger.error(
      { organizationId: params.organizationId, callSid: params.callSid, key: params.key, reasons },
      'VoiceRecordingStorage: gravação reprovada na verificação de integridade.',
    );
    throw new RecordingIntegrityError(reasons);
  }

  return {
    key: params.key,
    contentLength: head.ContentLength as number,
    contentType: head.ContentType as string,
    etag: head.ETag as string,
    lastModified: head.LastModified,
  };
}

const RECORDING_CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  webm: 'audio/webm',
};

function recordingContentTypeForKey(key: string): string {
  const extension = key.split('.').pop()?.toLowerCase() ?? '';
  return RECORDING_CONTENT_TYPE_BY_EXTENSION[extension] ?? 'audio/octet-stream';
}

export type RecordingQuarantineReason =
  | 'consent_revoked'
  | 'integrity_failed'
  | 'retention_expired';

export class RecordingQuarantineError extends Error {
  readonly quarantinedKey: string;
  readonly originalDeleted: false;

  constructor(quarantinedKey: string, cause: unknown) {
    super(
      `Segurança de Voz [Sol]: cópia de quarentena criada em "${quarantinedKey}", mas a remoção do original falhou — tratar como incidente, original ainda exposto. Causa: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
    this.name = 'RecordingQuarantineError';
    this.quarantinedKey = quarantinedKey;
    this.originalDeleted = false;
  }
}

/**
 * Quarentena de gravação (revogação de consentimento, falha de integridade
 * ou retenção expirada): copia o objeto para
 * `tenants/<org>/quarantine/<arquivo>` sob SSE-KMS, com metadados de
 * rastreabilidade e motivo, e SÓ ENTÃO remove o original do prefixo de
 * gravações. Se a cópia falhar, o original permanece intacto; se a remoção
 * falhar após a cópia, lança RecordingQuarantineError explícito — nunca
 * reporta quarentena cumprida com o original ainda exposto.
 */
export async function quarantineRecording(
  client: S3Client,
  params: {
    bucket: string;
    key: string;
    organizationId: string;
    callSid: string;
    consentRecordId: string;
    retentionPolicyId: string;
    noticeVersion: string;
    reason: RecordingQuarantineReason;
    ssekmsKeyId?: string;
  },
): Promise<{ quarantinedKey: string; originalDeleted: true; originalVersionsPurged: boolean }> {
  assertRecordingKeyBelongsToTenant(params.organizationId, params.key);
  assertRecordingBucket(params.bucket);
  const fileSegment = params.key.slice(`tenants/${params.organizationId}/recordings/`.length);
  const quarantinedKey = `tenants/${params.organizationId}/quarantine/${fileSegment}`;

  await client.send(
    new CopyObjectCommand({
      Bucket: params.bucket,
      Key: quarantinedKey,
      CopySource: encodeURI(`${params.bucket}/${params.key}`),
      // REPLACE descarta os metadados de sistema do original: sem declarar,
      // a cópia viraria application/octet-stream e perderia o tipo de áudio.
      ContentType: recordingContentTypeForKey(params.key),
      ServerSideEncryption: 'aws:kms',
      SSEKMSKeyId: params.ssekmsKeyId || DEFAULT_VOICE_KMS_KEY_ALIAS,
      MetadataDirective: 'REPLACE',
      Metadata: {
        organizationId: params.organizationId,
        callSid: params.callSid,
        consentRecordId: params.consentRecordId,
        retentionPolicyId: params.retentionPolicyId,
        noticeVersion: params.noticeVersion,
        quarantineReason: params.reason,
        quarantinedAt: new Date().toISOString(),
        originalKey: params.key,
      },
    }),
  );

  let originalVersionsPurged = true;
  try {
    const deletion = await deleteRecording(client, {
      bucket: params.bucket,
      key: params.key,
      organizationId: params.organizationId,
    });
    originalVersionsPurged = deletion.versionsPurged;
  } catch (error: unknown) {
    logger.error(
      { organizationId: params.organizationId, key: params.key, quarantinedKey },
      'VoiceRecordingStorage: quarentena copiada mas original não removido.',
    );
    throw new RecordingQuarantineError(quarantinedKey, error);
  }

  logger.info(
    {
      organizationId: params.organizationId,
      callSid: params.callSid,
      quarantinedKey,
      reason: params.reason,
    },
    'VoiceRecordingStorage: gravação movida para quarentena.',
  );
  return { quarantinedKey, originalDeleted: true, originalVersionsPurged };
}

export interface RecordingRetentionInput {
  recordedAt: string;
  /** Prazo da política declarada (retentionPolicyId) — nunca hardcoded aqui. */
  retentionDays: number;
  legalHold?: boolean;
  now?: Date;
}

export interface RecordingRetentionEvaluation {
  retentionUntil: string;
  expired: boolean;
  purgeEligible: boolean;
  reason: 'within_retention' | 'retention_expired' | 'legal_hold';
}

/**
 * Avaliação de retenção fail-closed: prazo/data inválidos lançam
 * MissingRetentionPolicyError (nunca expurga por dúvida); legal hold vence
 * qualquer expiração; elegível a expurgo somente após retentionUntil.
 * A decisão do prazo é da política (Dora 08/Olavo 15), não deste módulo.
 */
export function evaluateRecordingRetention(
  input: RecordingRetentionInput,
): RecordingRetentionEvaluation {
  const recordedAtMs = Date.parse(input.recordedAt);
  if (!Number.isFinite(recordedAtMs)) {
    throw new MissingRetentionPolicyError(
      `recordedAt inválido para avaliação de retenção: "${input.recordedAt}"`,
    );
  }
  if (
    !Number.isInteger(input.retentionDays) ||
    input.retentionDays <= 0 ||
    input.retentionDays > 36_500
  ) {
    throw new MissingRetentionPolicyError(
      `retentionDays inválido para avaliação de retenção: ${input.retentionDays}`,
    );
  }
  const retentionUntilMs = recordedAtMs + input.retentionDays * 24 * 60 * 60 * 1000;
  const nowMs = (input.now ?? new Date()).getTime();
  const expired = nowMs >= retentionUntilMs;

  if (input.legalHold) {
    return {
      retentionUntil: new Date(retentionUntilMs).toISOString(),
      expired,
      purgeEligible: false,
      reason: 'legal_hold',
    };
  }
  return {
    retentionUntil: new Date(retentionUntilMs).toISOString(),
    expired,
    purgeEligible: expired,
    reason: expired ? 'retention_expired' : 'within_retention',
  };
}

export interface RecordingPurgeCandidate {
  key: string;
  organizationId: string;
  recordedAt: string;
  retentionDays: number;
  legalHold?: boolean;
}

/**
 * Seleção de candidatos a expurgo para o job de retenção (Olavo 15):
 * só entram gravações expiradas, sem legal hold e com chave válida do
 * próprio tenant; inválidas são puladas e reportadas, nunca expurgadas.
 */
export function selectRecordingPurgeCandidates(
  candidates: RecordingPurgeCandidate[],
  now: Date = new Date(),
): {
  eligible: Array<RecordingPurgeCandidate & { retentionUntil: string }>;
  skipped: Array<{ key: string; reason: string }>;
} {
  const eligible: Array<RecordingPurgeCandidate & { retentionUntil: string }> = [];
  const skipped: Array<{ key: string; reason: string }> = [];

  for (const candidate of candidates) {
    try {
      assertRecordingKeyBelongsToTenant(candidate.organizationId, candidate.key);
      const evaluation = evaluateRecordingRetention({ ...candidate, now });
      if (evaluation.purgeEligible) {
        eligible.push({ ...candidate, retentionUntil: evaluation.retentionUntil });
      } else {
        skipped.push({ key: candidate.key, reason: evaluation.reason });
      }
    } catch (error: unknown) {
      skipped.push({
        key: candidate.key,
        reason: error instanceof Error ? error.name : 'invalid_candidate',
      });
    }
  }

  eligible.sort((a, b) => a.retentionUntil.localeCompare(b.retentionUntil));
  return { eligible, skipped };
}

export const MAX_RECORDING_LIST_PAGE_SIZE = 500;

export interface ListedRecording {
  key: string;
  size: number;
  lastModified?: Date;
  etag?: string;
}

/**
 * Inventário paginado das gravações de UM tenant: prefixo derivado do
 * tenant validado (nunca prefixo livre do chamador), página limitada e
 * filtro estrito — chave malformada ou fora do formato exato é contada em
 * skippedKeys e nunca devolvida como gravação utilizável.
 */
export async function listTenantRecordings(
  client: S3Client,
  params: {
    bucket: string;
    organizationId: string;
    pageSize?: number;
    continuationToken?: string;
  },
): Promise<{
  recordings: ListedRecording[];
  skippedKeys: string[];
  nextContinuationToken?: string;
  isTruncated: boolean;
}> {
  if (params.organizationId.length > 200 || !/^[a-zA-Z0-9_-]+$/.test(params.organizationId)) {
    throw new InvalidRecordingKeyError(
      `organizationId inválido para listagem de gravações: "${params.organizationId}"`,
    );
  }
  assertRecordingBucket(params.bucket);
  if (params.continuationToken != null && params.continuationToken.length > 2000) {
    throw new InvalidRecordingKeyError('continuationToken inválido para listagem de gravações.');
  }
  const pageSize = Math.min(
    Math.max(1, Math.floor(typeof params.pageSize === 'number' ? params.pageSize : 100) || 100),
    MAX_RECORDING_LIST_PAGE_SIZE,
  );

  const result = await client.send(
    new ListObjectsV2Command({
      Bucket: params.bucket,
      Prefix: `tenants/${params.organizationId}/recordings/`,
      MaxKeys: pageSize,
      ContinuationToken: params.continuationToken,
    }),
  );

  const recordings: ListedRecording[] = [];
  const skippedKeys: string[] = [];
  for (const object of result.Contents ?? []) {
    const key = object.Key ?? '';
    try {
      assertRecordingKeyBelongsToTenant(params.organizationId, key);
      // Size inválido/negativo é metadado corrompido: não vira gravação
      // utilizável com tamanho fabricado.
      if (!Number.isInteger(object.Size) || (object.Size as number) < 0) {
        throw new InvalidRecordingKeyError(`Size inválido para gravação "${key}".`);
      }
      if (object.LastModified && Number.isNaN(object.LastModified.getTime())) {
        throw new InvalidRecordingKeyError(`LastModified inválido para gravação "${key}".`);
      }
      if (object.ETag != null && (!object.ETag.trim() || object.ETag.length > 200)) {
        throw new InvalidRecordingKeyError(`ETag inválido para gravação "${key}".`);
      }
      recordings.push({
        key,
        size: object.Size as number,
        lastModified: object.LastModified,
        etag: object.ETag,
      });
    } catch {
      skippedKeys.push(key);
    }
  }

  return {
    recordings,
    skippedKeys,
    nextContinuationToken:
      result.IsTruncated && result.NextContinuationToken && result.NextContinuationToken.length <= 2000
        ? result.NextContinuationToken
        : undefined,
    isTruncated: Boolean(result.IsTruncated),
  };
}
