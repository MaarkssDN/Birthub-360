import type { StudioGenerationRequest } from '../schema.js';
import { superagentAiResultSchema } from '../schema.js';
import {
  invokeStructured,
  jsonOnlyInstruction,
  type StudioInvokeOptions,
  SYSTEM_RULES,
  safeIdentifier,
} from '../shared.js';

type SuperagentRequest = Extract<StudioGenerationRequest, { kind: 'superagent' }>;

/**
 * Nome/provedor/modelo/ferramentas colados de planilha/IA chegam em largura
 * total ou com zero-width (`ｏｐｅｎａｉ`, `ｇｐｔ-５`, `ｃｒｍ＿ｌｏｏｋｕｐ`):
 * o `trim()` do schema não casa a forma limpa e o scaffold determinístico
 * (jsonConfig/python) saía incasável com o catálogo do provedor, enquanto
 * só-invisível passava no `min(1)` e virava agente/modelo fantasma depois
 * de gastar a chamada de IA. NFKC dobra fullwidth/NBSP e
 * zero-width/BOM/hífen suave são removidos; caixa e acento são preservados.
 * Ferramenta só-invisível é descartada e duplicada nas duas grafias conta
 * uma vez; campo obrigatório só-invisível falha explícito antes da IA —
 * nunca inventa nome, provedor ou modelo (FIX-PLAYBOOKS-51).
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;

function requireCopyText(value: string, field: string): string {
  const cleaned = value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim();
  if (!cleaned) {
    throw new Error(`Campo obrigatório do superagente inválido: ${field}`);
  }
  return cleaned;
}

function normalizeSuperagentRequest(request: SuperagentRequest): SuperagentRequest {
  const { inputs } = request;
  const tools = [
    ...new Set(
      inputs.tools
        .map((tool) => tool.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim())
        .filter(Boolean),
    ),
  ];
  return {
    ...request,
    brand: {
      name: requireCopyText(request.brand.name, 'brand.name'),
      description: requireCopyText(request.brand.description, 'brand.description'),
    },
    inputs: {
      name: requireCopyText(inputs.name, 'name'),
      provider: requireCopyText(inputs.provider, 'provider'),
      model: requireCopyText(inputs.model, 'model'),
      role: requireCopyText(inputs.role, 'role'),
      temperature: inputs.temperature,
      memory: requireCopyText(inputs.memory, 'memory'),
      tools,
    },
  };
}

function buildSuperagentScaffolds(
  request: SuperagentRequest,
  aiResult: { summary: string; systemPrompt: string },
) {
  const { inputs } = request;
  const className = `${safeIdentifier(inputs.name)}Agent`;
  const agentId = `agent_${safeIdentifier(inputs.name).toLowerCase()}`;
  const jsonConfig = {
    agent_id: agentId,
    name: inputs.name,
    role: inputs.role,
    target_llm: {
      provider: inputs.provider,
      model: inputs.model,
      temperature: inputs.temperature,
    },
    memory: { type: inputs.memory },
    tools: inputs.tools,
    status: 'draft',
    requires_review_before_deploy: true,
  };

  const pythonScript = `import json
import os
from typing import Any

class ${className}:
    """Esqueleto revisável. Conecte o SDK do provedor antes de usar em produção."""

    def __init__(self) -> None:
        self.name = ${JSON.stringify(inputs.name)}
        self.model = ${JSON.stringify(inputs.model)}
        self.api_key = os.getenv("LLM_API_KEY")
        if not self.api_key:
            raise RuntimeError("Configure LLM_API_KEY antes de iniciar o agente.")

    def process(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not payload:
            raise ValueError("payload não pode ser vazio")
        # PLACEHOLDER: Conecte o SDK do provedor (ex: OpenAI, Gemini) e valide a saída.
        return {"status": "REVIEW_REQUIRED", "agent": self.name, "input": payload}

if __name__ == "__main__":
    print(json.dumps({"agent": ${JSON.stringify(inputs.name)}, "status": "DRAFT"}, ensure_ascii=False))
`;

  const powershellScript = `[CmdletBinding()]
param(
    [string]$ConfigPath = ".\\agent-config.json"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path -LiteralPath $ConfigPath)) {
    throw "Manifesto não encontrado: $ConfigPath"
}
if (-not $env:LLM_API_KEY) {
    throw "Configure LLM_API_KEY antes de iniciar o agente."
}

$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
[PSCustomObject]@{
    Agent = $config.name
    Model = $config.target_llm.model
    Status = "DRAFT_VALIDATED"
    RequiresReview = $true
} | ConvertTo-Json
`;

  return {
    summary: aiResult.summary,
    systemPrompt: aiResult.systemPrompt,
    jsonConfig: JSON.stringify(jsonConfig, null, 2),
    pythonScript,
    powershellScript,
  };
}

export async function generateSuperagent(rawRequest: SuperagentRequest) {
  const request = normalizeSuperagentRequest(rawRequest);
export async function generateSuperagent(
  request: Extract<StudioGenerationRequest, { kind: 'superagent' }>,
  options?: StudioInvokeOptions,
) {
  const prompt = `${SYSTEM_RULES}

Projete o prompt de sistema de um agente para ${request.brand.name}.
Contexto da marca: ${request.brand.description}
Configuração alvo: ${JSON.stringify(request.inputs, null, 2)}

O prompt deve definir missão, limites, dados permitidos, tratamento de incerteza, uso seguro das ferramentas,
confirmação humana antes de qualquer ação externa e um contrato JSON de saída. A configuração de provedor/modelo
é o alvo de implantação, não alegue que ele já está provisionado.
${jsonOnlyInstruction('{"summary":"resumo do projeto em 2 a 4 frases","systemPrompt":"prompt de sistema completo"}')}`;
  const aiResult = await invokeStructured(
    prompt,
    'studio:superagent',
    superagentAiResultSchema,
    '{"summary":"string","systemPrompt":"string"}',
    0.35,
    options,
  );
  return buildSuperagentScaffolds(request, aiResult);
}
