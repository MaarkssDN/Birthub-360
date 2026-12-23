import type { StudioGenerationRequest } from '../schema.js';
import { invokeText, type StudioInvokeOptions, SYSTEM_RULES, stripCodeFence } from '../shared.js';

type AutomationRequest = Extract<StudioGenerationRequest, { kind: 'automation' }>;

/**
 * IDs/rótulos colados de planilha/IA chegam em largura total ou com
 * zero-width (`ｂｉｔｒｉｘ`, `new\u200B_lead`): o `trim()` do schema não
 * casa a forma limpa do catálogo e o manifesto determinístico saía
 * incasável, enquanto só-invisível passava no `min(1)` e virava ID/objetivo
 * fantasma depois de gastar as duas chamadas de IA. NFKC dobra
 * fullwidth/NBSP e zero-width/BOM/hífen suave são removidos; caixa e acento
 * são preservados. Campo obrigatório só-invisível falha explícito antes da
 * IA — nunca inventa ID, rótulo ou objetivo (FIX-PLAYBOOKS-50).
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;

function requireCopyText(value: string, field: string): string {
  const cleaned = value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim();
  if (!cleaned) {
    throw new Error(`Campo obrigatório da automação inválido: ${field}`);
  }
  return cleaned;
}

function normalizeAutomationRequest(request: AutomationRequest): AutomationRequest {
  const { inputs } = request;
  return {
    ...request,
    brand: {
      ...request.brand,
      name: requireCopyText(request.brand.name, 'brand.name'),
    },
    inputs: {
      triggerId: requireCopyText(inputs.triggerId, 'triggerId'),
      trigger: requireCopyText(inputs.trigger, 'trigger'),
      actionId: requireCopyText(inputs.actionId, 'actionId'),
      action: requireCopyText(inputs.action, 'action'),
      toolId: requireCopyText(inputs.toolId, 'toolId'),
      tool: requireCopyText(inputs.tool, 'tool'),
      aiLayerId: requireCopyText(inputs.aiLayerId, 'aiLayerId'),
      aiLayer: requireCopyText(inputs.aiLayer, 'aiLayer'),
      goal: requireCopyText(inputs.goal, 'goal'),
    },
  };
}

function buildAutomationManifest(request: AutomationRequest) {
  const { inputs } = request;
  return {
    name: `Automação: ${inputs.goal.slice(0, 80)}`,
    status: 'draft',
    requires_review_before_activation: true,
    orchestration_target: inputs.toolId,
    trigger: { id: inputs.triggerId, label: inputs.trigger },
    processing: {
      ai_layer: inputs.aiLayerId,
      label: inputs.aiLayer,
      output_contract: {
        status: 'QUALIFIED | UNQUALIFIED | REVIEW_REQUIRED',
        score: 'number (0-100)',
        summary: 'string',
      },
    },
    action: { id: inputs.actionId, label: inputs.action },
    required_environment_variables: ['SOURCE_API_URL', 'DESTINATION_API_URL', 'INTEGRATION_TOKEN'],
  };
}

function automationCodePrompt(request: AutomationRequest): string {
  return `${SYSTEM_RULES}

Gere um script Python 3.11 completo e revisável para o fluxo abaixo:
${JSON.stringify(request.inputs, null, 2)}

Requisitos: usar requests com timeout; autenticação via INTEGRATION_TOKEN; validar payload; retries limitados;
logs sem dados pessoais; modo DRY_RUN=true por padrão; não simular sucesso; deixar endpoints em SOURCE_API_URL e
DESTINATION_API_URL; marcar claramente qualquer mapeamento que dependa da documentação real do fornecedor.
Retorne SOMENTE o código, sem bloco Markdown.`;
}

export async function generateAutomation(rawRequest: AutomationRequest) {
  const request = normalizeAutomationRequest(rawRequest);
export async function generateAutomation(
  request: Extract<StudioGenerationRequest, { kind: 'automation' }>,
  options?: StudioInvokeOptions,
) {
  const blueprintPrompt = `${SYSTEM_RULES}

Escreva um blueprint técnico curto e acionável para esta automação de ${request.brand.name}:
${JSON.stringify(request.inputs, null, 2)}

Inclua: pré-requisitos, contrato de entrada, passos do fluxo, tratamento de erro/idempotência, segurança,
observabilidade, teste em sandbox e checklist antes de ativar. Seja honesto sobre credenciais e conectores que
precisam ser configurados. Retorne Markdown sem bloco de código.`;

  const [blueprint, codeScript] = await Promise.all([
    invokeText(blueprintPrompt, 'studio:automation-blueprint', 0.25, 'local-llama3', options),
    invokeText(
      automationCodePrompt(request),
      'studio:automation-code',
      0.2,
      'local-llama3',
      options,
    ),
  ]);

  return {
    blueprint,
    n8nJson: JSON.stringify(buildAutomationManifest(request), null, 2),
    codeScript: stripCodeFence(codeScript),
  };
}
