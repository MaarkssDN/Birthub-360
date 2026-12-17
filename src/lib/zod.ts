import { z } from 'zod';
import { sanitizeCnpj } from './cnpj.js';
import {
  escapeHtmlChars,
  sanitizedOptionalString,
  sanitizedString,
  sanitizePlainText,
  stripHtmlTags,
} from './zodSanitizer.js';

export {
  escapeHtmlChars,
  sanitizedOptionalString,
  sanitizedString,
  sanitizePlainText,
  stripHtmlTags,
};

/**
 * Referência (FK) opcional vinda de formulário: "" significa "sem vínculo". Sem normalizar, a
 * string vazia chegava ao Prisma como id e violava a FK (500). `undefined` segue "não enviado".
 */
function optionalRef() {
  return z
    .string()
    .max(128)
    .optional()
    .nullable()
    .transform((v) => (v === '' ? null : v));
}

/**
 * String de data que o servidor consegue converter em `Date` (ou vazia = "sem data").
 * `z.string()` puro deixava passar "aaaa…", que chegava ao Prisma como `Invalid Date` e virava 500.
 */
function parseableDateString() {
  return z.string().refine((value) => value === '' || !Number.isNaN(new Date(value).getTime()), {
    message: 'Data inválida',
  });
}

// ─── Enums de Domínio ───────────────────────────────────────────────────────
// Ao invés de strings livres, definimos os valores aceitos explicitamente.
// Isso garante que o backend rejeite valores inválidos e o TS alerte em
// tempo de compilação se um valor desconhecido for passado.

export const COMPANY_STATUS = ['Ativo', 'Inativo', 'Em análise'] as const;
export const LEAD_STATUS = [
  'Lead Recebido',
  'Cadência Iniciada',
  'Qualificação (SDR)',
  'Reunião Agendada',
  'Lead Desqualificado',
  'Convertido em Oportunidade',
  'Nova Oportunidade',
  'Proposta Enviada',
  'Call/Visita Agendada',
  'Piloto VTECH',
  'Piloto Birthub 360 Profile',
  'Piloto Birthub 360 Profile - Concluído',
  'Piloto Birthub 360 Profile - Cancelado',
  'Piloto Logística',
  'Piloto Logístico - Concluído',
  'Piloto Logístico - Cancelado',
  'Negócios Perdidos',
  'Negócios Ganhos',
] as const;
export const ACTIVITY_TYPE = [
  'Ligação',
  'WhatsApp',
  'E-mail',
  'Reunião',
  'Follow-up',
  'Visita',
  'Tarefa',
] as const;
export const ACTIVITY_STATUS = ['Pendente', 'Em andamento', 'Concluída', 'Cancelada'] as const;
export const LEAD_TEMPERATURE = ['Frio', 'Morno', 'Quente'] as const;
export const CONTACT_STATUS = ['Ativo', 'Inativo'] as const;

// TypeScript union types derivados dos arrays de enums
export type CompanyStatus = (typeof COMPANY_STATUS)[number];
export type LeadStatus = (typeof LEAD_STATUS)[number];
export type ActivityType = (typeof ACTIVITY_TYPE)[number];
export type ActivityStatus = (typeof ACTIVITY_STATUS)[number];
export type LeadTemperature = (typeof LEAD_TEMPERATURE)[number];
export type ContactStatus = (typeof CONTACT_STATUS)[number];

// ─── Schemas Zod ────────────────────────────────────────────────────────────

export const companySchema = z.object({
  legalName: z.string().min(1, 'Razão Social é obrigatória'),
  tradeName: z.string().min(1, 'Nome Fantasia é obrigatório'),
  // Normaliza pra dígitos puros antes de persistir — Company.cnpj já foi gravado em pelo menos 3
  // formatos diferentes (dígitos, pontuado, o que o usuário digitou) por caminhos de código
  // diferentes (Onda 43, achado real). Sem normalizar aqui, o `@@unique([organizationId, cnpj])`
  // do schema não pega duas empresas com o mesmo CNPJ gravado em formatos diferentes. String
  // vazia/só espaço vira `null` (nunca `''`) — um `@@unique` trataria `''` como valor igual entre
  // si, e duas empresas sem CNPJ colidiriam; `null` não colide com outro `null`.
  cnpj: z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (!v) return null;
      const digits = sanitizeCnpj(v);
      return digits.length > 0 ? digits : null;
    }),
  stateRegistration: z.string().optional().nullable(),
  segment: z.string().optional().nullable(),
  cnae: z.string().optional().nullable(),
  size: z.string().optional().nullable(),
  // Limites do tipo da coluna (Int32 / faixa segura de moeda): fora disso o Prisma lançava 500.
  employeeCount: z.number().int().min(0).max(2147483647).optional().nullable(),
  estimatedRevenue: z.number().min(0).max(1e15).optional().nullable(),
  website: z.string().optional().nullable(),
  linkedin: z.string().optional().nullable(),
  instagram: z.string().optional().nullable(),
  phones: z.array(z.string()).optional().default([]),
  emails: z.array(z.string()).optional().default([]),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  state: z.string().optional().nullable(),
  zipCode: z.string().optional().nullable(),
  status: z.enum(COMPANY_STATUS).default('Ativo'),
  tags: z.array(z.string()).optional().default([]),
  observations: sanitizedOptionalString(),
});

export const contactSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  role: z.string().optional().nullable(),
  department: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  whatsapp: z.string().optional().nullable(),
  email: z.string().email('E-mail inválido').optional().nullable().or(z.literal('')),
  linkedin: z.string().optional().nullable(),
  birthDate: parseableDateString().optional().nullable(),
  observations: sanitizedOptionalString(),
  status: z.enum(CONTACT_STATUS).default('Ativo'),
  companyId: z.string(),
});

export const leadSchema = z.object({
  // Core CRM fields
  status: z.enum(LEAD_STATUS).default('Lead Recebido'),
  source: z.string().optional().nullable(),
  channel: z.string().optional().nullable(),
  temperature: z.enum(LEAD_TEMPERATURE).optional().nullable(),
  score: z.number().int().min(-2147483648).max(2147483647).optional().nullable(),
  owner: z.string().optional().nullable(),
  companyId: optionalRef(),
  contactId: optionalRef(),
  funnel: z.enum(['Lead', 'Negocio']).optional(),
  title: z.string().max(180).optional().nullable(),
  amount: z.number().min(0).max(1e15).optional().nullable(),
  currency: z.string().length(3).optional(),
  probability: z.number().int().min(0).max(100).optional().nullable(),
  expectedCloseAt: parseableDateString().optional().nullable(),
  pipelineId: optionalRef(),
  pipelineStageId: optionalRef(),
  customFields: z.record(z.string(), z.unknown()).optional().nullable(),
  // PIC (Perfil de Cliente Ideal) do Playbook de Pré-Vendas Atlas — setado manualmente pelo SDR/AM.
  pic: z.enum(['PIC1_Expansao', 'PIC2_Risco', 'PIC3_Transicao']).optional().nullable(),
  // Checklist de qualificação do SDR (Playbook Comercial Birth Hub 360, seção 4.2) — objeto livre, ver LeadQualification no frontend.
  qualification: z.record(z.string(), z.any()).optional().nullable(),
});

// FIX-LEADS-UPDATE-SCHEMA: `.partial()` NÃO remove `.default()` — PUT sem
// status resetava lead para 'Lead Recebido', contato/empresa para 'Ativo' e
// phones/emails/tags da empresa para []. Schemas de update sem defaults:
// campo ausente continua ausente.
export const companyUpdateSchema = companySchema
  .extend({
    phones: z.array(z.string()).optional(),
    emails: z.array(z.string()).optional(),
    status: z.enum(COMPANY_STATUS).optional(),
    tags: z.array(z.string()).optional(),
  })
  .partial();

export const contactUpdateSchema = contactSchema
  .extend({ status: z.enum(CONTACT_STATUS).optional() })
  .partial();

export const leadUpdateSchema = leadSchema
  .extend({ status: z.enum(LEAD_STATUS).optional() })
  .partial();

export const activitySchema = z.object({
  type: z.enum(ACTIVITY_TYPE),
  owner: z.string().min(1, 'Responsável é obrigatório'),
  date: z.string(),
  time: z.string().optional().nullable(),
  status: z.enum(ACTIVITY_STATUS).default('Pendente'),
  observations: z.string().optional().nullable(),
  leadId: z.string().min(1, 'Lead é obrigatório'),
});

export const noteSchema = z.object({
  content: z.string().min(1, 'Conteúdo é obrigatório'),
  author: z.string().min(1, 'Autor é obrigatório'),
});

// CRM-005: 25MB — mesma ordem de grandeza de anexo de e-mail comum (Gmail: 25MB), sem depender de
// upload multipart resumível que este projeto não tem. sizeBytes é informado pelo cliente nos dois
// passos (mesmo padrão hoje aceito em completeAudioUpload/CopilotoIaController — não há uma
// verificação server-side do tamanho real do objeto já no bucket), então este teto é defesa contra
// erro/abuso óbvio, não uma garantia de enforcement contra um cliente malicioso.
export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024;

// Allowlist de MIME para anexos (MEL-09): antes era string livre — um cliente
// podia registrar "application/x-msdownload" ou HTML/JS servível depois via
// download-url. Tipos executáveis, HTML e SVG (scriptável) ficam de fora.
export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'application/vnd.ms-excel',
  'application/msword',
  // Fallback genérico enviado pelo front quando o browser não resolve o tipo
  // (EntityAttachments usa file.type || 'application/octet-stream'). Não é
  // renderizável como HTML/JS — seguro manter, senão anexos legítimos quebram.
  'application/octet-stream',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/json',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/webm',
  'video/mp4',
  'video/webm',
] as const;

const attachmentMimeSchema = z
  .string()
  .min(1, 'Tipo do arquivo é obrigatório')
  .max(255)
  .refine(
    (v) => (ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(v.toLowerCase()),
    'Tipo de arquivo não permitido',
  );

export const attachmentUploadUrlSchema = z.object({
  fileName: z.string().min(1, 'Nome do arquivo é obrigatório').max(255),
  mimeType: attachmentMimeSchema,
  sizeBytes: z
    .number()
    .int()
    .positive('Tamanho do arquivo deve ser maior que zero')
    .max(MAX_ATTACHMENT_SIZE_BYTES, 'Arquivo excede o limite de 25MB por anexo'),
});

export const attachmentCompleteSchema = z.object({
  objectKey: z.string().min(1),
  fileName: z.string().min(1).max(255),
  mimeType: attachmentMimeSchema,
  sizeBytes: z.number().int().positive().max(MAX_ATTACHMENT_SIZE_BYTES),
});

export const registerSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  email: z.string().email('E-mail inválido'),
  password: z.string().min(6, 'A senha deve ter no mínimo 6 caracteres'),
  organizationId: z.string().optional().nullable(),
});

export const loginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  password: z.string().min(1, 'Senha é obrigatória'),
});
