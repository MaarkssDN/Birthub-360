import { z } from 'zod';

/**
 * Artefato de cópia (planilha/PDF/IA): largura total e zero-width/BOM/hífen
 * suave. NFKC dobra fullwidth/NBSP; só-invisível vale ausente/inválido —
 * nunca nome em branco, moeda em variante gravada crua nem default inventado.
 * Cálculo e repositório já aceitavam a forma limpa; a rota reprovava antes.
 */
const INVISIBLE_COPY = /[\u200B-\u200D\uFEFF\u00AD]/g;

function cleanCopyText(value: string): string {
  return value.normalize('NFKC').replace(INVISIBLE_COPY, '').trim();
}

function copyText(max: number) {
  return z.string().transform(cleanCopyText).pipe(z.string().min(1).max(max));
}

function optionalCopyText(max: number) {
  return z
    .union([z.string(), z.null()])
    .transform((value) =>
      value === null ? null : value === '' ? '' : cleanCopyText(value) || null,
    )
    .pipe(z.union([z.string().max(max), z.null()]))
    .optional();
}

function optionalCopyId(max: number) {
  // Presente vazio/só-invisível é ausente (null); ausente/null segue.
  return z
    .union([z.string(), z.null()])
    .transform((value) =>
      value === null ? null : value === '' ? '' : cleanCopyText(value) || null,
    )
    .pipe(z.union([z.string().min(1).max(max), z.null()]))
    .optional();
}

function parseCopyNumber(value: string): number {
  const cleaned = cleanCopyText(value);
  if (!cleaned) return Number.NaN;
  // pt-BR: ponto de milhar + vírgula decimal casa o valor ('1.000,00').
  return Number(cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned);
}

function copyNumber() {
  return z
    .union([z.number(), z.string()])
    .transform((value) => (typeof value === 'number' ? value : parseCopyNumber(value)))
    .pipe(z.number().finite());
}

const percentage = copyNumber().pipe(z.number().min(0).max(100));

function copyBoolean() {
  return z.union([
    z.boolean(),
    z
      .string()
      .transform((value) => {
        const cleaned = cleanCopyText(value).toLowerCase();
        return cleaned === 'true' ? true : cleaned === 'false' ? false : undefined;
      })
      .pipe(z.boolean()),
  ]);
}

function copyEnum<T extends readonly [string, ...string[]]>(values: T) {
  return z.string().transform(cleanCopyText).pipe(z.enum(values));
}

function copyEnumOrDefault<T extends readonly [string, ...string[]]>(
  values: T,
  fallback: T[number],
) {
  return z
    .string()
    .transform(cleanCopyText)
    .pipe(z.enum(values).or(z.literal('').transform(() => fallback)));
}

const copyCurrency = z
  .string()
  .transform((value) => cleanCopyText(value).toUpperCase())
  .pipe(z.string().length(3));

const copyDatetime = z.preprocess(
  (value) => (typeof value === 'string' && cleanCopyText(value) === '' ? null : value),
  z.string().transform(cleanCopyText).pipe(z.string().datetime()).nullable(),
);

const optionalText = optionalCopyText(5000);

/**
 * FIX-PIPELINES-43/44: cópia de PDF/planilha/página traz campo máquina/rótulo do
 * documento em largura total ou com zero-width — enum fullwidth era rejeitado
 * no parse da rota e id/moeda gravavam incasáveis. NFKC dobra fullwidth/NBSP
 * para ASCII e zero-width/BOM/hífen suave são removidos antes de validar;
 * só-invisível vale como ausente (opcional) ou vazio (obrigatório, rejeita).
 */
function cleanCopyUnknown(value: unknown): unknown {
  return typeof value === 'string' ? cleanCopyText(value) : value;
}
const copyOptionalString = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => {
    const cleaned = cleanCopyUnknown(value);
    return cleaned === '' ? undefined : cleaned;
  }, schema);

export const crmProductSchema = z.object({
  name: copyText(180),
  description: optionalText,
  sku: optionalCopyText(80),
  type: copyEnum(['Produto', 'Servico']).default('Servico'),
  category: optionalCopyText(120),
  unit: copyText(20).default('un'),
  price: copyNumber().pipe(z.number().min(0)),
  cost: copyNumber().pipe(z.number().min(0)).optional().nullable(),
  currency: copyCurrency.default('BRL'),
  taxPercent: percentage.default(0),
  active: copyBoolean().default(true),
  stockQuantity: copyNumber().pipe(z.number().min(0)).optional().nullable(),
  customFields: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const crmDealItemSchema = z.object({
  productId: optionalCopyId(128),
  name: copyText(180),
  sku: optionalCopyText(80),
  quantity: copyNumber().pipe(z.number().min(0.0001).max(1e6)).default(1),
  unitPrice: copyNumber().pipe(z.number().min(0).max(1e9)),
  discountPercent: percentage.default(0),
  taxPercent: percentage.default(0),
  sortOrder: copyNumber().pipe(z.number().int().min(0).max(2147483647)).default(0),
});

export const commercialLineItemSchema = z.object({
  productId: optionalCopyText(128),
  name: copyText(180),
  sku: optionalCopyText(80),
  // ST101 fwWnQm: tetos alinhados a crmDealItemSchema — sem teto, quantity*unitPrice
  // transborda para Infinity e roundMoney lançava Error genérico (500) em vez de 400.
  quantity: copyNumber().pipe(z.number().min(0.0001).max(1e6)),
  unitPrice: copyNumber().pipe(z.number().min(0).max(1e9)),
  discountPercent: percentage.default(0),
  taxPercent: percentage.default(0),
  total: copyNumber().pipe(z.number().min(0).max(1e15)).optional(),
});

export const crmDocumentSchema = z.object({
  number: copyText(80).optional(),
  type: copyEnum(['Orcamento', 'Proposta', 'Fatura', 'Contrato']),
  status: copyEnumOrDefault(
    ['Rascunho', 'Enviado', 'Visualizado', 'Aceito', 'Recusado', 'Vencido', 'Pago', 'Cancelado'],
    'Rascunho',
  ).default('Rascunho'),
  title: copyText(180),
  currency: copyCurrency.default('BRL'),
  issueDate: copyDatetime.optional(),
  validUntil: copyDatetime.optional().nullable(),
  dueDate: copyDatetime.optional().nullable(),
  discount: copyNumber().pipe(z.number().min(0)).default(0),
  lineItems: z.array(commercialLineItemSchema).min(1),
  notes: optionalText,
  terms: optionalText,
  leadId: optionalCopyText(255),
  companyId: optionalCopyText(255),
  contactId: optionalCopyText(255),
});

export const crmPipelineStageSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z
    .string()
    .trim()
    .regex(/^[a-z0-9_-]+$/i)
    .max(80),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .default('#64748b'),
  sortOrder: z.number().int().min(0).default(0),
  probability: percentage.default(0),
  leadStatus: z.string().optional().nullable(),
  isWon: z.boolean().default(false),
  isLost: z.boolean().default(false),
  tunnelTargetStageId: z.string().optional().nullable(),
  automation: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const crmPipelineSchema = z.object({
  name: z.string().trim().min(1).max(120),
  entity: z.enum(['Lead', 'Negocio', 'SmartProcess']),
  isDefault: z.boolean().default(false),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
  currency: z.string().trim().length(3).default('BRL'),
  stages: z.array(crmPipelineStageSchema).min(1).max(30),
});

export const moveCrmRecordSchema = z.object({
  stageId: z.string().min(1),
  // Aceita string ou timestamp numérico (o controller faz `new Date(...)`) — a validação de
  // data inválida acontece no repositório (AppError 400), não aqui, para não rejeitar formatos
  // legítimos como "YYYY-MM-DD".
  expectedCloseDate: z.union([z.string().min(1), z.number().finite()]).optional(),
});

/** BILLING-003 (onda 5) — corpo de POST /documents/:id/reconcile-stripe-payment. O formato exato
 * de `paymentIntentId` (`pi_...`) já é validado de novo dentro do serviço Stripe
 * (STRIPE_PAYMENT_INTENT_ID); aqui só garante que os dois campos vieram preenchidos. */
export const crmReconcileFaturaStripePaymentSchema = z.object({
  connectionId: z.string().min(1),
  paymentIntentId: z.string().min(1),
});

export const crmDealSchema = z.object({
  title: z.string().trim().min(1).max(180),
  companyId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
  owner: z.string().trim().max(120).optional().nullable(),
  source: z.string().trim().max(120).optional().nullable(),
  amount: z.number().finite().min(0).default(0),
  currency: z.string().trim().length(3).default('BRL'),
  probability: percentage.optional().nullable(),
  expectedCloseAt: z.string().datetime().optional().nullable(),
  pipelineId: z.string().optional(),
  pipelineStageId: z.string().optional(),
  customFields: z.record(z.string(), z.unknown()).optional().nullable(),
});

export type CrmProductInput = z.infer<typeof crmProductSchema>;
export type CrmDealItemInput = z.infer<typeof crmDealItemSchema>;
export type CrmDocumentInput = z.infer<typeof crmDocumentSchema>;

/**
 * CYC-005 (onda 25) — edição de conteúdo de um documento comercial já criado. Sem `status` (tem
 * rota própria, `PUT /documents/:id/status`) nem `number`/`publicToken` (imutáveis após criação).
 * Cada chamada gera uma nova `CrmCommercialDocumentVersion` — nunca sobrescreve a anterior, ver
 * `src/shared/domain/proposal.ts`.
 */
export const crmDocumentUpdateSchema = z.object({
  title: copyText(180),
  currency: copyCurrency.default('BRL'),
  validUntil: copyDatetime.optional().nullable(),
  dueDate: copyDatetime.optional().nullable(),
  discount: copyNumber().pipe(z.number().min(0)).default(0),
  lineItems: z.array(commercialLineItemSchema).min(1),
  notes: optionalText,
  terms: optionalText,
  /** Motivo da alteração, gravado na versão nova para auditoria — não obrigatório para não travar edições rápidas. */
  changeReason: optionalCopyText(500),
});

export type CrmDocumentUpdateInput = z.infer<typeof crmDocumentUpdateSchema>;

/**
 * CYC-006 (onda 28) — solicita assinatura eletrônica de um documento já existente. Ambos os
 * campos são opcionais porque, na maioria dos casos, o documento já tem um `Contact` vinculado
 * (`signerEmail`/`signerName` do próprio contato) — só é obrigatório informar quando o documento
 * não tem contato vinculado com e-mail.
 */
export const crmDocumentSignatureRequestSchema = z.object({
  signerEmail: copyOptionalString(
    z.string().trim().email('signerEmail deve ser um e-mail válido.').optional(),
  ),
  signerName: copyOptionalString(z.string().trim().min(1).max(200).optional()),
});

export type CrmDocumentSignatureRequestInput = z.infer<typeof crmDocumentSignatureRequestSchema>;
