import type { StudioGenerationRequest } from '../schema.js';

type LeadOutreachRequest = Extract<
  StudioGenerationRequest,
  { kind: 'email' | 'message' | 'call_script' }
>;

/**
 * Marca/lead colados de planilha/CRM chegam em largura total ou com
 * zero-width (`Ｔｒａｎｓｐｏｒｔｅｓ Silva`, `Ｍａｒｉａ`): o `trim()` do
 * schema não casa a forma limpa e o prompt levava a variante crua para a
 * IA ecoar no texto voltado ao cliente (assunto/corpo/mensagem/abertura),
 * tecnologia nas duas grafias duplicava e só-invisível passava no `min(1)`
 * e gastava a chamada gerando abordagem para contato/empresa fantasma.
 * NFKC dobra fullwidth/NBSP e zero-width/BOM/hífen suave são removidos;
 * caixa e acento são preservados. Tecnologia só-invisível é descartada e
 * duplicada nas duas grafias conta uma vez; campo obrigatório
 * só-invisível falha explícito antes da IA — nunca inventa empresa,
 * contato ou marca (FIX-PLAYBOOKS-52).
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;

function cleanCopyText(value: string): string {
  return value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim();
}

function requireCopyText(value: string, field: string): string {
  const cleaned = cleanCopyText(value);
  if (!cleaned) {
    throw new Error(`Campo obrigatório da abordagem inválido: ${field}`);
  }
  return cleaned;
}

export function normalizeLeadOutreachRequest<T extends LeadOutreachRequest>(request: T): T {
  const { inputs } = request;
  const technologies = [...new Set(inputs.technologies.map(cleanCopyText).filter(Boolean))];
  return {
    ...request,
    brand: {
      name: requireCopyText(request.brand.name, 'brand.name'),
      description: requireCopyText(request.brand.description, 'brand.description'),
    },
    inputs: {
      companyName: requireCopyText(inputs.companyName, 'companyName'),
      contactName: requireCopyText(inputs.contactName, 'contactName'),
      sector: requireCopyText(inputs.sector, 'sector'),
      role: requireCopyText(inputs.role, 'role'),
      technologies,
      companySize: requireCopyText(inputs.companySize, 'companySize'),
      tone: inputs.tone,
    },
  };
}
