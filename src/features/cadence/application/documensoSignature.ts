import type { SignatureStatus } from '../../../shared/domain/signature.js';

/**
 * Documenso fatia 1a (Agente 42 Lívia) — port estendido de assinatura.
 *
 * O `SignatureProviderPort` atual só carrega o draft (tenant/documento/signatário),
 * sem conteúdo. Este port estendido é o contrato que o adapter Documenso implementa:
 * título, PDF real com hash, destinatário, expiração e chave de idempotência.
 *
 * Fatia 1b: transporte HTTP em `infra/HttpDocumensoTransport.ts`, com endpoints/campos
 * conferidos na documentação oficial do Documenso (docs.documenso.com, workflows de API
 * v2, lidos em 2026-12-13). Paridade com a tag/imagem self-hosted fixada (§15) ainda
 * precisa ser confirmada antes de ligar contra serviço real — flag segue desligada.
 *
 * Ressalvas do G4 endereçadas aqui como trava de código, não como decisão:
 * - R1 (validade jurídica): envelope exige `useCase` declarado e
 *   `legalReviewAcknowledged: true` — sem confirmação jurídica do caso de uso, nada envia.
 * - R2 (retenção): envelope exige `retentionDays` explícito e positivo — sem prazo de
 *   retenção definido com Dora/Íris, nada envia. Nenhum padrão é presumido.
 */

export interface DocumensoEnvelopeInput {
  organizationId: string;
  documentId: string;
  /** Id da solicitação interna — chave de idempotência: reenvio não duplica envelope. */
  signatureRequestId: string;
  title: string;
  /** PDF real do documento comercial. Buffer vazio é rejeitado pelo adapter. */
  pdf: Buffer;
  /** SHA-256 hex do PDF, gravado junto à solicitação para a trilha de evidências. */
  pdfSha256: string;
  signerEmail: string;
  signerName: string | null;
  /** Prazo de expiração do envelope; deve estar no futuro. */
  expiresAt: Date;
  /** URL de retorno pós-assinatura, quando houver página pública aprovada. */
  returnUrl: string | null;
  /** R1: caso de uso declarado (ex.: 'proposta-comercial'). Obrigatório. */
  useCase: string;
  /** R1: confirmação de que a validade da assinatura simples foi revisada p/ o caso. */
  legalReviewAcknowledged: boolean;
  /** R2: retenção (dias) do documento assinado e da trilha, definida com Dora/Íris. */
  retentionDays: number;
}

/**
 * Transporte até o serviço Documenso isolado. A implementação HTTP real entra na
 * fatia 1b; testes usam um provedor falso que registra as chamadas.
 */
export interface DocumensoTransportPort {
  createEnvelope(input: DocumensoEnvelopeInput): Promise<{ providerRequestId: string }>;
}

/** Port estendido que o adapter Documenso expõe para a aplicação. */
export interface ExtendedSignatureProviderPort {
  sendEnvelopeForSignature(input: DocumensoEnvelopeInput): Promise<{ providerRequestId: string }>;
}

export class DocumensoDisabledError extends Error {
  constructor() {
    super('Documenso desativado (flag desligada): nenhuma solicitação foi enviada ao provedor.');
    this.name = 'DocumensoDisabledError';
  }
}

export class DocumensoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumensoValidationError';
  }
}

const SHA256_HEX = /^[0-9a-f]{64}$/i;

/** Validação pura do envelope — roda antes de qualquer chamada ao provedor. */
export function validateDocumensoEnvelopeInput(
  input: DocumensoEnvelopeInput,
  now: Date = new Date(),
): void {
  if (!input.organizationId.trim()) {
    throw new DocumensoValidationError('organizationId é obrigatório (tenancy).');
  }
  if (!input.documentId.trim()) {
    throw new DocumensoValidationError('documentId é obrigatório.');
  }
  if (!input.signatureRequestId.trim()) {
    throw new DocumensoValidationError('signatureRequestId é obrigatório (chave de idempotência).');
  }
  if (!input.title.trim()) {
    throw new DocumensoValidationError('title é obrigatório.');
  }
  if (!input.pdf || input.pdf.length === 0) {
    throw new DocumensoValidationError('PDF vazio: envelope sem documento real não é enviado.');
  }
  if (!SHA256_HEX.test(input.pdfSha256)) {
    throw new DocumensoValidationError('pdfSha256 deve ser um SHA-256 hex de 64 caracteres.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.signerEmail.trim())) {
    throw new DocumensoValidationError('signerEmail inválido.');
  }
  if (input.expiresAt.getTime() <= now.getTime()) {
    throw new DocumensoValidationError('expiresAt deve estar no futuro.');
  }
  if (!input.useCase.trim()) {
    throw new DocumensoValidationError(
      'useCase é obrigatório (R1: validade jurídica é por caso de uso).',
    );
  }
  if (!input.legalReviewAcknowledged) {
    throw new DocumensoValidationError(
      'legalReviewAcknowledged deve ser true (R1: sem revisão jurídica do caso, não envia).',
    );
  }
  if (!Number.isInteger(input.retentionDays) || input.retentionDays <= 0) {
    throw new DocumensoValidationError(
      'retentionDays deve ser inteiro positivo (R2: retenção definida com Dora/Íris).',
    );
  }
}

/**
 * Mapeamento alvo de status do provedor para o domínio interno.
 * As chaves são os nomes esperados do ciclo de vida do envelope; os nomes exatos de
 * eventos/status da tag fixada serão confirmados na fatia 1b. Status desconhecido
 * devolve `null` — registrado e ignorado pelo chamador, nunca aplicado por aproximação.
 */
const DOCUMENSO_STATUS_MAP: Record<string, SignatureStatus> = {
  // Eventos reais de webhook (docs oficiais, lidos 2026-12-13):
  document_sent: 'sent',
  document_opened: 'viewed',
  document_signed: 'signed',
  document_completed: 'signed',
  document_rejected: 'declined',
  recipient_expired: 'expired',
  // Status internos/genéricos aceitos na tradução:
  sent: 'sent',
  viewed: 'viewed',
  signed: 'signed',
  completed: 'signed',
  declined: 'declined',
  rejected: 'declined',
  expired: 'expired',
  cancelled: 'cancelled',
  canceled: 'cancelled',
};

export function mapDocumensoStatus(rawStatus: unknown): SignatureStatus | null {
  if (typeof rawStatus !== 'string') return null;
  return DOCUMENSO_STATUS_MAP[rawStatus.trim().toLowerCase()] ?? null;
}

export interface InternalSignatureStatusUpdate {
  provider: 'documenso';
  providerRequestId: string;
  nextStatus: SignatureStatus;
  evidenceRef: string | null;
  rawWebhookPayload: unknown;
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Traduz um evento de webhook do Documenso para o formato interno já existente
 * (`applySignatureStatusUpdate`). Payload malformado ou status desconhecido devolve
 * `null` — o chamador registra e ignora, sem aplicar nada.
 *
 * Aceita o payload real do Documenso (`{ event, payload: { id, externalId } }`, docs
 * oficiais lidos em 2026-12-13) e o contrato interno (`providerRequestId`/`status`).
 * `providerRequestId` resolve por `payload.id`; `externalId` (nosso
 * `signatureRequestId`) vai como `evidenceRef` quando presente.
 */
export function translateDocumensoWebhookEvent(
  payload: unknown,
): InternalSignatureStatusUpdate | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const inner =
    record.payload && typeof record.payload === 'object'
      ? (record.payload as Record<string, unknown>)
      : null;
  const providerRequestId =
    asNonEmptyString(record.providerRequestId) ??
    (inner ? asNonEmptyString(String(inner.id ?? '')) : null);
  const nextStatus = mapDocumensoStatus(record.status ?? record.event);
  if (!providerRequestId || !nextStatus) return null;
  return {
    provider: 'documenso',
    providerRequestId,
    nextStatus,
    evidenceRef:
      asNonEmptyString(record.evidenceRef) ?? (inner ? asNonEmptyString(inner.externalId) : null),
    rawWebhookPayload: payload,
  };
}
