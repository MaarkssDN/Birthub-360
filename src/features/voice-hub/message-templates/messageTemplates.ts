/**
 * N44 — Templates aprovados anti-PII (65 Lena, Squad 60; dono nominal 67 Teca).
 *
 * Núcleo puro de decisão: um template de mensagem (WhatsApp/e-mail/voz) só
 * pode ser aprovado e renderizado se não vazar dado pessoal.
 *
 * Regras (falha fechada — na dúvida, bloqueia):
 * 1. Variáveis só da allowlist (nome/empresa/cidade/data/horario/link/agente).
 *    Variável sensível (cpf, email, telefone, senha, token…) = rejeitada.
 * 2. Corpo do template não pode conter PII literal (CPF, CNPJ, e-mail,
 *    telefone BR, cartão) — template é reutilizável, dado pessoal não entra.
 * 3. Aprovação exige template limpo e aprovador != autor (quatro olhos).
 * 4. Render só de template `approved`; valor ausente, variável extra ou
 *    valor contendo PII/segredo = erro explícito, nunca mensagem parcial.
 * 5. Saída de auditoria é allowlist: ids/códigos/contagens, nunca o corpo
 *    renderizado nem os valores.
 *
 * Fora daqui (handoff): persistência, tela do Voice Hub, envio por canal,
 * opt-out (69 Eli) e inbox (66 Kiko).
 */

export type TemplateChannel = "whatsapp" | "email" | "voice";
export type TemplateStatus = "draft" | "approved" | "rejected" | "archived";

export interface MessageTemplate {
  id: string;
  tenantId: string;
  channel: TemplateChannel;
  name: string;
  body: string;
  status: TemplateStatus;
  authorId: string;
  approverId?: string;
}

export const ALLOWED_VARIABLES = [
  "nome",
  "empresa",
  "cidade",
  "data",
  "horario",
  "link",
  "agente",
  "produto",
] as const;
export type AllowedVariable = (typeof ALLOWED_VARIABLES)[number];

/** Nomes que nunca podem virar variável, mesmo se um dia entrarem na lista. */
const FORBIDDEN_VARIABLES = new Set([
  "cpf", "cnpj", "rg", "email", "telefone", "celular", "whatsapp",
  "senha", "password", "token", "chave", "cartao", "conta", "endereco",
  "nascimento", "salario", "valor_divida",
]);

export type FindingCode =
  | "PII_CPF" | "PII_CNPJ" | "PII_EMAIL" | "PII_PHONE" | "PII_CARD"
  | "VAR_NOT_ALLOWED" | "VAR_FORBIDDEN" | "VAR_DUPLICATE_OK"
  | "BODY_EMPTY" | "BODY_TOO_LONG" | "CHANNEL_INVALID";

export interface TemplateFinding {
  code: FindingCode;
  /** Nome da variável quando aplicável — nunca o valor nem trecho do corpo. */
  variable?: string;
}

export interface TemplateValidation {
  ok: boolean;
  variables: string[];
  findings: TemplateFinding[];
}

const MAX_BODY: Record<TemplateChannel, number> = {
  whatsapp: 1024,
  email: 5000,
  voice: 600,
};

const PII_PATTERNS: Array<{ code: FindingCode; re: RegExp }> = [
  { code: "PII_CPF", re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/ },
  { code: "PII_CNPJ", re: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/ },
  { code: "PII_EMAIL", re: /\b[^\s@]+@[^\s@]+\.[^\s@]{2,}\b/ },
  { code: "PII_PHONE", re: /(?:\+?55[\s-]?)?(?:\(\d{2}\)[\s-]?|\b\d{2}[\s-])9?\d{4}[\s-]\d{4}\b/ },
  { code: "PII_CARD", re: /\b(?:\d[ -]?){13,16}\b/ },
];

const VAR_RE = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;

export function extractVariables(body: string): string[] {
  const found: string[] = [];
  for (const match of body.matchAll(VAR_RE)) {
    const name = match[1].toLowerCase();
    if (!found.includes(name)) found.push(name);
  }
  return found;
}

/** Detecta PII literal num texto. Retorna códigos, nunca o trecho encontrado. */
export function detectPii(text: string): FindingCode[] {
  const codes: FindingCode[] = [];
  for (const { code, re } of PII_PATTERNS) {
    if (re.test(text)) codes.push(code);
  }
  return codes;
}

export function validateTemplate(
  template: Pick<MessageTemplate, "channel" | "body">,
): TemplateValidation {
  const findings: TemplateFinding[] = [];
  const body = template.body ?? "";
  if (!body.trim()) findings.push({ code: "BODY_EMPTY" });
  const limit = MAX_BODY[template.channel];
  if (limit === undefined) findings.push({ code: "CHANNEL_INVALID" });
  else if (body.length > limit) findings.push({ code: "BODY_TOO_LONG" });

  // PII literal no corpo (variáveis removidas antes: {{nome}} não é PII).
  const literal = body.replace(VAR_RE, " ");
  for (const code of detectPii(literal)) findings.push({ code });

  const variables = extractVariables(body);
  for (const variable of variables) {
    if (FORBIDDEN_VARIABLES.has(variable)) {
      findings.push({ code: "VAR_FORBIDDEN", variable });
    } else if (!(ALLOWED_VARIABLES as readonly string[]).includes(variable)) {
      findings.push({ code: "VAR_NOT_ALLOWED", variable });
    }
  }
  return { ok: findings.length === 0, variables, findings };
}

export class TemplateError extends Error {
  code: string;
  findings: TemplateFinding[];
  constructor(code: string, message: string, findings: TemplateFinding[] = []) {
    super(message);
    this.name = "TemplateError";
    this.code = code;
    this.findings = findings;
  }
}

/** Aprova (quatro olhos): só template limpo, aprovador diferente do autor. */
export function approveTemplate(
  template: MessageTemplate,
  approverId: string,
): MessageTemplate {
  if (!approverId || approverId === template.authorId) {
    throw new TemplateError(
      "APPROVER_SAME_AS_AUTHOR",
      "Quem aprova não pode ser quem escreveu o template.",
    );
  }
  if (template.status !== "draft") {
    throw new TemplateError(
      "STATUS_NOT_DRAFT",
      `Template em '${template.status}' não pode ser aprovado.`,
    );
  }
  const validation = validateTemplate(template);
  if (!validation.ok) {
    throw new TemplateError(
      "TEMPLATE_NOT_CLEAN",
      "Template com PII ou variável não permitida não pode ser aprovado.",
      validation.findings,
    );
  }
  return { ...template, status: "approved", approverId };
}

export interface RenderResult {
  text: string;
  /** Auditoria allowlist: sem corpo, sem valores. */
  audit: {
    templateId: string;
    tenantId: string;
    channel: TemplateChannel;
    variablesUsed: string[];
    renderedLength: number;
  };
}

/**
 * Renderiza template aprovado. Falha fechada: status != approved, variável
 * ausente/extra, valor vazio ou contendo PII/segredo => TemplateError.
 * O valor de `link` precisa ser https (sem javascript:/data:).
 */
export function renderTemplate(
  template: MessageTemplate,
  values: Partial<Record<AllowedVariable, string>>,
): RenderResult {
  if (template.status !== "approved") {
    throw new TemplateError(
      "TEMPLATE_NOT_APPROVED",
      "Só template aprovado pode ser enviado.",
    );
  }
  const validation = validateTemplate(template);
  if (!validation.ok) {
    throw new TemplateError(
      "TEMPLATE_NOT_CLEAN",
      "Template aprovado ficou inválido; envio bloqueado.",
      validation.findings,
    );
  }
  const provided = Object.keys(values);
  for (const variable of validation.variables) {
    const value = values[variable as AllowedVariable];
    if (value === undefined || !String(value).trim()) {
      throw new TemplateError(
        "VALUE_MISSING",
        `Falta o valor de {{${variable}}}.`,
        [{ code: "VAR_NOT_ALLOWED", variable }],
      );
    }
  }
  for (const key of provided) {
    if (!validation.variables.includes(key)) {
      throw new TemplateError(
        "VALUE_EXTRA",
        `Valor '${key}' não é usado por este template.`,
      );
    }
  }
  for (const variable of validation.variables) {
    const value = String(values[variable as AllowedVariable]);
    // Nome/empresa/cidade são texto curto; PII estruturada nunca entra.
    const pii = detectPii(value).filter(
      (code) => !(variable === "link" && code === "PII_EMAIL"),
    );
    if (pii.length > 0) {
      throw new TemplateError(
        "VALUE_HAS_PII",
        `O valor de {{${variable}}} parece conter dado pessoal (${pii.join(", ")}).`,
      );
    }
    if (variable === "link" && !/^https:\/\/[^\s]+$/.test(value.trim())) {
      throw new TemplateError("LINK_NOT_HTTPS", "O link precisa ser https.");
    }
    if (/[\r\n]/.test(value) && template.channel !== "email") {
      throw new TemplateError(
        "VALUE_MULTILINE",
        `O valor de {{${variable}}} não pode ter quebra de linha neste canal.`,
      );
    }
  }
  const text = template.body.replace(VAR_RE, (_m, name: string) =>
    String(values[name.toLowerCase() as AllowedVariable]).trim(),
  );
  return {
    text,
    audit: {
      templateId: template.id,
      tenantId: template.tenantId,
      channel: template.channel,
      variablesUsed: [...validation.variables],
      renderedLength: text.length,
    },
  };
}
