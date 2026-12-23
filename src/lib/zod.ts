import { z } from 'zod';
import { isValidCnpj, sanitizeCnpj } from './cnpj.js';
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
// FIX-LEADS-35: identificador copiado de PDF/planilha/página traz
// caractere invisível ou largura total — owner só-invisível é truthy,
// pulava o round-robin e gravava dono fantasma; ref fullwidth/invisível
// nunca casava no tenant e virava falso "não encontrada". NFKC dobra
// fullwidth/NBSP e zero-width/BOM/hífen suave são removidos (nenhum faz
// parte de um id); só-invisível vira null como só-espaços.
export function cleanCopyIdentifier(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
}

// FIX-LEADS-44: chaves máquina de customFields/qualification copiadas
// fullwidth/invisível ('ｔｉｐｏＣａｒｇａ', 'canal\u200B') gravavam
// incasáveis para os consumidores que leem a chave limpa, e chave
// só-invisível virava campo fantasma. Limpa a chave como identificador,
// remove invisível do valor texto (grafia/acento preservados), descarta
// chave só-invisível e, em duplicidade após limpar, a primeira vence.
export function cleanCopyRecord(value: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const cleanKey = cleanCopyIdentifier(key);
    if (cleanKey === '' || cleanKey in cleaned) continue;
    cleaned[cleanKey] =
      typeof entry === 'string'
        ? entry.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim()
        : entry && typeof entry === 'object' && !Array.isArray(entry)
          ? cleanCopyRecord(entry as Record<string, unknown>)
          : entry;
  }
  return cleaned;
}

function optionalRef() {
  // FIX-LEADS-17: só-espaços não é "" — escapava como id e a busca no tenant
  // devolvia 400 "não encontrada" em vez de "sem vínculo"; id válido com
  // bordas também não casava. Trim antes: vazio vira null, borda some.
  return z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (v == null) return v;
      const cleaned = cleanCopyIdentifier(v);
      return cleaned === '' ? null : cleaned;
    })
    .refine((v) => v == null || v.length <= 128, {
      message: 'Referência excede o máximo de 128 caracteres.',
    });
}

/**
 * String de data que o servidor consegue converter em `Date` (ou vazia = "sem data").
 * `z.string()` puro deixava passar "aaaa…", que chegava ao Prisma como `Invalid Date` e virava 500.
 */
function parseableDateString() {
  // FIX-LEADS-37: data copiada fullwidth/invisível ('２０２６-１２-２０')
  // é a data real — limpa antes de validar e grava a forma limpa;
  // só-invisível vira '' (sem data), inválida real segue rejeitada.
  return z
    .string()
    .transform((value) => cleanCopyIdentifier(value))
    .refine((value) => value === '' || !Number.isNaN(new Date(value).getTime()), {
      message: 'Data inválida',
    });
}

// FIX-LEADS-37: enum de máquina copiado fullwidth/invisível
// ('Ｑｕｅｎｔｅ', 'Ｌｅａｄ', 'PIC2_Risco\u200B') era rejeitado como
// inválido embora seja o valor real; limpa como identificador antes do
// enum — valor realmente fora do enum segue rejeitado.
function copyEnum<const T extends readonly [string, ...string[]]>(values: T) {
  return z
    .string()
    .transform((value) => cleanCopyIdentifier(value))
    .pipe(z.enum(values));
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

// FIX-LEADS-16: phones/emails/tags da empresa eram `z.array(z.string())` puro —
// item vazio/só-espaços e e-mail inválido gravavam, e duplicata com bordas/caixa
// diferente escapava da busca exata (hasSome). Item é normalizado (trim; e-mail
// também minúsculo), vazio/inválido é rejeitado na borda e duplicata some.
// FIX-LEADS-50: item de lista da empresa copiado fullwidth/invisível
// (telefone/e-mail/tag) gravava incasável para a busca exata (hasSome) e
// duplicata da forma limpa escapava do dedupe; limpa como identificador
// antes de validar/deduplicar — só-invisível segue rejeitado como vazio.
function companyStringList() {
  return z
    .array(
      z
        .string()
        .transform((v) => cleanCopyIdentifier(v))
        .pipe(z.string().min(1)),
    )
    .transform((items) => [...new Set(items)]);
}

function companyEmailList() {
  return z
    .array(
      z
        .string()
        .transform((v) => cleanCopyIdentifier(v).toLowerCase())
        .pipe(z.string().email('E-mail inválido')),
    )
    .transform((items) => [...new Set(items)]);
}

// FIX-LEADS-50: rótulo opcional da empresa (segmento/site/cidade/UF…)
// copiado fullwidth/invisível gravava incasável e só-invisível passava como
// presente; limpa como identificador, vazio vira null.
function optionalCompanyText() {
  return z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (v == null) return v;
      const cleaned = cleanCopyIdentifier(v);
      return cleaned === '' ? null : cleaned;
    });
}

export const companySchema = z.object({
  // FIX-LEADS-15: min(1) sem trim aceitava nome só com espaços ("   ") e gravava
  // empresa/contato em branco; trim antes do min rejeita e normaliza as bordas.
  // FIX-LEADS-50: nome só-invisível passava no trim+min(1) e nome fullwidth
  // gravava incasável para a busca; limpa antes de exigir conteúdo.
  legalName: z
    .string()
    .transform((v) => cleanCopyIdentifier(v))
    .pipe(z.string().min(1, 'Razão Social é obrigatória')),
  tradeName: z
    .string()
    .transform((v) => cleanCopyIdentifier(v))
    .pipe(z.string().min(1, 'Nome Fantasia é obrigatório')),
  // Normaliza pra dígitos puros antes de persistir — Company.cnpj já foi gravado em pelo menos 3
  // formatos diferentes (dígitos, pontuado, o que o usuário digitou) por caminhos de código
  // diferentes (Onda 43, achado real). Sem normalizar aqui, o `@@unique([organizationId, cnpj])`
  // do schema não pega duas empresas com o mesmo CNPJ gravado em formatos diferentes. String
  // vazia/só espaço vira `null` (nunca `''`) — um `@@unique` trataria `''` como valor igual entre
  // si, e duas empresas sem CNPJ colidiriam; `null` não colide com outro `null`.
  // FIX-LEADS-19: só sanitizar gravava CNPJ com dígito verificador inválido
  // (ou comprimento qualquer, ex. "123") via API direta — o front já valida,
  // o backend não. O valor inválido ocupava o @@unique como identidade falsa
  // da empresa. Vazio/só-espaços segue null; preenchido exige isValidCnpj.
  cnpj: z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (!v) return null;
      // FIX-LEADS-50: CNPJ copiado com dígitos fullwidth — o \D do
      // sanitizeCnpj apagava os dígitos e a empresa gravava sem CNPJ
      // (identidade perdida, @@unique cego); limpa antes de extrair.
      const digits = sanitizeCnpj(cleanCopyIdentifier(v));
      return digits.length > 0 ? digits : null;
    })
    .refine((v) => v == null || isValidCnpj(v), {
      message: 'CNPJ inválido — confira os dígitos.',
    }),
  stateRegistration: optionalCompanyText(),
  segment: optionalCompanyText(),
  cnae: optionalCompanyText(),
  size: optionalCompanyText(),
  // Limites do tipo da coluna (Int32 / faixa segura de moeda): fora disso o Prisma lançava 500.
  employeeCount: z.number().int().min(0).max(2147483647).optional().nullable(),
  estimatedRevenue: z.number().min(0).max(1e15).optional().nullable(),
  website: optionalCompanyText(),
  linkedin: optionalCompanyText(),
  instagram: optionalCompanyText(),
  phones: companyStringList().optional().default([]),
  emails: companyEmailList().optional().default([]),
  address: optionalCompanyText(),
  city: optionalCompanyText(),
  state: optionalCompanyText(),
  zipCode: optionalCompanyText(),
  status: copyEnum(COMPANY_STATUS).default('Ativo'),
  tags: companyStringList().optional().default([]),
  observations: sanitizedOptionalString(),
});

// FIX-LEADS-18: canais do contato sem normalização — phone/whatsapp com
// bordas gravavam crus e o phoneIndex (hmac do valor exato, piiIndex.ts) não
// casava com o mesmo telefone limpo (dedup/ownershipGuard cegos); só-espaços
// é truthy e gerava índice de espaços compartilhado, agrupando contatos sem
// telefone como duplicata falsa. E-mail com bordas era rejeitado (empresa já
// faz trim) e '' gravava vazio em vez de null. Trim na borda: vazio vira
// null, e-mail também minúsculo.
function optionalChannel() {
  return z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (v == null) return v;
      // FIX-LEADS-49: canal copiado fullwidth/invisível ('（１１） ９９９９９…')
      // gravava incasável para busca/dedup e só-invisível gerava índice
      // fantasma; limpa como identificador, vazio vira null.
      const trimmed = cleanCopyIdentifier(v);
      return trimmed === '' ? null : trimmed;
    });
}

function optionalContactEmail() {
  return z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (v == null) return v;
      const trimmed = cleanCopyIdentifier(v).toLowerCase();
      return trimmed === '' ? null : trimmed;
    })
    .refine((v) => v == null || z.string().email().safeParse(v).success, {
      message: 'E-mail inválido',
    });
}

// FIX-LEADS-49: rótulo opcional do contato (cargo/departamento/linkedin)
// copiado fullwidth/invisível gravava incasável e só-invisível passava como
// presente; limpa como identificador, vazio vira null.
function optionalContactText() {
  return z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (v == null) return v;
      const cleaned = cleanCopyIdentifier(v);
      return cleaned === '' ? null : cleaned;
    });
}

export const contactSchema = z.object({
  // FIX-LEADS-49: nome só-invisível passava no trim+min(1) e nome fullwidth
  // gravava incasável para a busca; limpa antes de exigir conteúdo.
  name: z
    .string()
    .transform((v) => cleanCopyIdentifier(v))
    .pipe(z.string().min(1, 'Nome é obrigatório')),
  role: optionalContactText(),
  department: optionalContactText(),
  phone: optionalChannel(),
  whatsapp: optionalChannel(),
  email: optionalContactEmail(),
  linkedin: optionalContactText(),
  birthDate: parseableDateString().optional().nullable(),
  observations: sanitizedOptionalString(),
  status: copyEnum(CONTACT_STATUS).default('Ativo'),
  // companyId é FK obrigatória (schema Prisma): ""/só-espaços só falhava depois,
  // na busca da empresa no tenant; trim+min(1) rejeita na borda e aceita id com bordas.
  // FIX-LEADS-49: id copiado fullwidth/invisível também casa a empresa real.
  companyId: z
    .string()
    .transform((v) => cleanCopyIdentifier(v))
    .pipe(z.string().min(1, 'Empresa é obrigatória')),
});

// FIX-LEADS-34: source/channel/title/currency do leadSchema iam crus na
// criação (a FIX-LEADS-31 só normalizou o updateLead fora do zod): origem/
// canal só-espaços ou só com caractere invisível de cópia gravava fantasma,
// com bordas/fullwidth fragmentava o agrupamento por origem/canal, title
// com bordas gravava cru (e o teto de 180 contava as bordas) e currency
// 'brl'/'123' passava no length(3) fragmentando receita/forecast por
// moeda. Mesma semântica do update: apara, remove invisível, vazio vira
// null; currency é código de 3 letras maiúsculas (NFKC dobra fullwidth).
function optionalLeadText(options?: { foldWidth?: boolean; maxLength?: number }) {
  const schema = z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (v == null) return v;
      const cleaned = (options?.foldWidth ? v.normalize('NFKC') : v)
        .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
        .trim();
      return cleaned === '' ? null : cleaned;
    });
  return options?.maxLength
    ? schema.refine((v) => v == null || v.length <= (options.maxLength as number), {
        message: `Texto excede o máximo de ${options.maxLength} caracteres.`,
      })
    : schema;
}

export const leadSchema = z.object({
  // Core CRM fields
  status: copyEnum(LEAD_STATUS).default('Lead Recebido'),
  source: optionalLeadText({ foldWidth: true }),
  channel: optionalLeadText({ foldWidth: true }),
  temperature: copyEnum(LEAD_TEMPERATURE).optional().nullable(),
  score: z.number().int().min(-2147483648).max(2147483647).optional().nullable(),
  // FIX-LEADS-17: owner só-espaços é truthy — pulava o round-robin de
  // createLead (!validated.owner) e gravava dono fantasma que nenhum
  // vendedor enxerga como seu (ownsById compara o valor exato). Trim:
  // vazio vira null (sem dono, round-robin roda), borda some.
  owner: z
    .string()
    .optional()
    .nullable()
    .transform((v) => {
      if (v == null) return v;
      // FIX-LEADS-35: idem refs — invisível/fullwidth de cópia no owner.
      const cleaned = cleanCopyIdentifier(v);
      return cleaned === '' ? null : cleaned;
    }),
  companyId: optionalRef(),
  contactId: optionalRef(),
  funnel: copyEnum(['Lead', 'Negocio']).optional(),
  title: optionalLeadText({ maxLength: 180 }),
  amount: z.number().min(0).max(1e15).optional().nullable(),
  currency: z
    .string()
    .optional()
    .transform((v) =>
      v === undefined
        ? v
        : v
            .normalize('NFKC')
            .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
            .trim()
            .toUpperCase(),
    )
    .refine((v) => v === undefined || /^[A-Z]{3}$/.test(v), {
      message: 'currency deve ser um código de moeda de 3 letras.',
    }),
  probability: z.number().int().min(0).max(100).optional().nullable(),
  expectedCloseAt: parseableDateString().optional().nullable(),
  pipelineId: optionalRef(),
  pipelineStageId: optionalRef(),
  customFields: z
    .record(z.string(), z.unknown())
    .transform((v) => cleanCopyRecord(v))
    .optional()
    .nullable(),
  // PIC (Perfil de Cliente Ideal) do Playbook de Pré-Vendas Atlas — setado manualmente pelo SDR/AM.
  pic: copyEnum(['PIC1_Expansao', 'PIC2_Risco', 'PIC3_Transicao']).optional().nullable(),
  // Checklist de qualificação do SDR (Playbook Comercial Birth Hub 360, seção 4.2) — objeto livre, ver LeadQualification no frontend.
  qualification: z
    .record(z.string(), z.any())
    .transform((v) => cleanCopyRecord(v))
    .optional()
    .nullable(),
});

// FIX-LEADS-UPDATE-SCHEMA: `.partial()` NÃO remove `.default()` — PUT sem
// status resetava lead para 'Lead Recebido', contato/empresa para 'Ativo' e
// phones/emails/tags da empresa para []. Schemas de update sem defaults:
// campo ausente continua ausente.
export const companyUpdateSchema = companySchema
  .extend({
    phones: companyStringList().optional(),
    emails: companyEmailList().optional(),
    status: copyEnum(COMPANY_STATUS).optional(),
    tags: companyStringList().optional(),
  })
  .partial();

export const contactUpdateSchema = contactSchema
  .extend({ status: copyEnum(CONTACT_STATUS).optional() })
  .partial();

export const leadUpdateSchema = leadSchema
  .extend({ status: copyEnum(LEAD_STATUS).optional() })
  .partial();

/**
 * Texto obrigatório de atividade vindo de cópia (PDF/planilha/página):
 * caractere invisível (zero-width/BOM/hífen suave) sobrevive ao `trim()` —
 * `owner: '\u200b\ufeff'` passava no min(1), gravava responsável
 * visualmente em branco que nunca casa em lembretes/iCal, e invisível
 * dentro do nome/id fragmentava a gravação. Remove os invisíveis antes
 * de validar (só-invisível vira vazio e rejeita); o display do owner é
 * preservado (a chave de lembretes já dobra fullwidth — FIX-AGENDA-32).
 * `leadId` é identificador: também dobra largura total (NFKC), senão o
 * id copiado em fullwidth vira falso 400 "lead não encontrado".
 */
function activityOwnerText() {
  return z
    .string()
    .transform((v) => v.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim())
    .pipe(z.string().min(1, 'Responsável é obrigatório').max(120));
}

function activityLeadIdText() {
  return z
    .string()
    .transform(cleanActivityMachineText)
    .pipe(z.string().min(1, 'Lead é obrigatório'));
}

/**
 * Campo máquina de atividade vindo de cópia (enum/data/hora): largura
 * total não casa com o valor gravado e invisível sobrevive ao `trim()` —
 * `type: 'Ｔａｒｅｆａ'`, `date: '２０２６-１２-１９'`, `time: '１４:３０'`
 * viravam 400 falso para o valor real, e `date` só-invisível passava no
 * min(1) como presente (FIX-AGENDA-35; owner/leadId na FIX-AGENDA-33 e
 * filtros da listagem na FIX-AGENDA-34). NFKC dobra fullwidth/NBSP para
 * ASCII e os invisíveis saem antes de validar; acento real é preservado
 * (o enum continua exigindo a grafia gravada) e só-invisível vira vazio
 * e rejeita na validação seguinte.
 */
export function cleanActivityMachineText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .trim();
}

export function activityEnumText<const T extends readonly [string, ...string[]]>(values: T) {
  return z.string().transform(cleanActivityMachineText).pipe(z.enum(values));
}

/**
 * Número máquina de recorrência vindo de cópia/IA (FIX-AGENDA-60):
 * `interval: '２'`/`count: '３'` em largura total ou com invisível eram
 * rejeitados pelo `z.number()` cru, embora a frequency em variante já
 * casasse (FIX-AGENDA-35). Textual limpo vira número; só-invisível é NaN
 * (rejeita na validação, nunca vira default) e fração textual idem.
 */
function activityRecurrenceNumber(min: number, max: number) {
  return z
    .union([z.number(), z.string()])
    .transform((value) => {
      if (typeof value === 'number') return value;
      const cleaned = cleanActivityMachineText(value);
      return cleaned ? Number(cleaned) : Number.NaN;
    })
    .pipe(z.number().int().min(min).max(max));
}
// FIX-LEADS-UPDATE-SCHEMA: `.partial()` NÃO remove `.default()` — PUT sem
// status resetava lead para 'Lead Recebido', contato/empresa para 'Ativo' e
// phones/emails/tags da empresa para []. Schemas de update sem defaults:
// campo ausente continua ausente.
export const companyUpdateSchema = companySchema
  .extend({
    phones: companyStringList().optional(),
    emails: companyEmailList().optional(),
    status: copyEnum(COMPANY_STATUS).optional(),
    tags: companyStringList().optional(),
  })
  .partial();
export const contactUpdateSchema = contactSchema
  .extend({ status: copyEnum(CONTACT_STATUS).optional() })
  .partial();
export const leadUpdateSchema = leadSchema
  .extend({ status: copyEnum(LEAD_STATUS).optional() })
  .partial();

export const activitySchema = z.object({
  type: activityEnumText(ACTIVITY_TYPE),
  owner: activityOwnerText(),
  date: z
    .string()
    .transform(cleanActivityMachineText)
    .pipe(z.string().min(1, 'Data é obrigatória')),
  // Horário de parede HH:mm[:ss] válido — `time` livre gravava "99:99" e derrubava
  // depois o feed iCal inteiro ao reconstruir o instante (AUDIT-AGENDA-TAREFAS-20261215).
  time: z
    .string()
    .transform(cleanActivityMachineText)
    .pipe(
      z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Horário deve estar no formato HH:mm'),
    )
    .optional()
    .nullable(),
  status: activityEnumText(ACTIVITY_STATUS).default('Pendente'),
  // Texto livre de cópia: invisível (zero-width/BOM/hífen suave) sai e
  // bordas aparam; só-invisível/só-branco vira null em vez de observação
  // fantasma truthy na UI/iCal (FIX-AGENDA-38). Conteúdo real preservado
  // (sem NFKC: largura/acento do texto do usuário não são artefato).
  observations: z
    .string()
    .max(5000)
    .transform((v) => {
      const cleaned = v.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim();
      return cleaned === '' ? null : cleaned;
    })
    .optional()
    .nullable(),
  // Bordas/invisível/fullwidth de cópia normalizam em activityLeadIdText
  // (FIX-AGENDA-20/33); só-espaços/só-invisível rejeita na validação em
  // vez do 400 enganoso "lead não encontrado".
  leadId: activityLeadIdText(),
  // Recorrência materializada na criação (sem RRULE no schema): expande em
  // ocorrências reais limitadas — ver domain/recurrence.ts. Ignorada no PUT.
  recurrence: z
    .object({
      frequency: activityEnumText(['daily', 'weekly', 'monthly']),
      interval: activityRecurrenceNumber(1, 12).default(1),
      count: activityRecurrenceNumber(2, 52),
    })
    .optional(),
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
