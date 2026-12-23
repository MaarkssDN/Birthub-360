import type { StudioGenerationRequest } from '../schema.js';

type ScriptRequest = Extract<StudioGenerationRequest, { kind: 'script' }>;
type TrainingRequest = Extract<StudioGenerationRequest, { kind: 'training' }>;

/**
 * Marca/especificação/tema colados de planilha/CRM chegam em largura total
 * ou com zero-width (`Ｐｙｔｈｏｎ`, `Ｂｉｒｔｈ Hub`): o `trim()` do schema
 * não casa a forma limpa e o prompt levava a variante crua para a IA ecoar
 * no artefato/treinamento, e obrigatório só-invisível passava no `min(1)`
 * e gastava a chamada gerando script/treinamento fantasma. NFKC dobra
 * fullwidth/NBSP e zero-width/BOM/hífen suave são removidos; caixa e
 * acento são preservados. Contexto opcional só-invisível vira vazio e
 * campo obrigatório só-invisível falha explícito antes da IA — nunca
 * inventa linguagem, finalidade ou tema (FIX-PLAYBOOKS-53).
 */
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;

function cleanCopyText(value: string): string {
  return value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim();
}

function requireCopyText(value: string, field: string): string {
  const cleaned = cleanCopyText(value);
  if (!cleaned) {
    throw new Error(`Campo obrigatório do briefing inválido: ${field}`);
  }
  return cleaned;
}

function cleanBrand(brand: ScriptRequest['brand']): ScriptRequest['brand'] {
  return {
    name: requireCopyText(brand.name, 'brand.name'),
    description: requireCopyText(brand.description, 'brand.description'),
  };
}

export function normalizeScriptRequest(request: ScriptRequest): ScriptRequest {
  const { inputs } = request;
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: {
      language: requireCopyText(inputs.language, 'language'),
      purpose: requireCopyText(inputs.purpose, 'purpose'),
      framework: requireCopyText(inputs.framework, 'framework'),
      complexity: requireCopyText(inputs.complexity, 'complexity'),
      customContext: cleanCopyText(inputs.customContext),
    },
  };
}

export function normalizeTrainingRequest(request: TrainingRequest): TrainingRequest {
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: { topic: requireCopyText(request.inputs.topic, 'topic') },
  };
}

type B2bMatrixRequest = Extract<StudioGenerationRequest, { kind: 'b2b_matrix' }>;
type OcrExtractRequest = Extract<StudioGenerationRequest, { kind: 'ocr_extract' }>;
type MethodologyRequest = Extract<StudioGenerationRequest, { kind: 'methodology' }>;
type AssistantRequest = Extract<StudioGenerationRequest, { kind: 'assistant' }>;
type RoleplayRequest = Extract<StudioGenerationRequest, { kind: 'roleplay' }>;
type RoleplayEvaluationRequest = Extract<StudioGenerationRequest, { kind: 'roleplay_evaluation' }>;

/**
 * Mesma classe de artefato nos geradores restantes do studio (FIX-PLAYBOOKS-54):
 * ICP/solução/persona/dor/pergunta/mensagem colados chegavam crus ao prompt e
 * obrigatório só-invisível passava no `min(1)` gastando a chamada com briefing
 * fantasma. Turno de histórico/transcrição só-invisível sai da conversa em vez
 * de virar fala fantasma; avaliação sem nenhum turno real falha explícito —
 * nunca inventa ICP, pergunta, fala ou transcrição.
 */
function cleanTurns<T extends { text: string }>(turns: T[] | undefined): T[] | undefined {
  if (!turns) return turns;
  return turns
    .map((turn) => ({ ...turn, text: cleanCopyText(turn.text) }))
    .filter((turn) => turn.text.length > 0);
}

export function normalizeB2bMatrixRequest(request: B2bMatrixRequest): B2bMatrixRequest {
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: {
      icp: requireCopyText(request.inputs.icp, 'icp'),
      solution: requireCopyText(request.inputs.solution, 'solution'),
    },
  };
}

export function normalizeOcrExtractRequest(request: OcrExtractRequest): OcrExtractRequest {
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: { rawText: requireCopyText(request.inputs.rawText, 'rawText') },
  };
}

export function normalizeMethodologyRequest(request: MethodologyRequest): MethodologyRequest {
  const { inputs } = request;
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: {
      framework: inputs.framework,
      targetPersona: requireCopyText(inputs.targetPersona, 'targetPersona'),
      companySegment: requireCopyText(inputs.companySegment, 'companySegment'),
      icpSize: requireCopyText(inputs.icpSize, 'icpSize'),
      techStack: cleanCopyText(inputs.techStack),
      solutionName: requireCopyText(inputs.solutionName, 'solutionName'),
      mainPainPoint: requireCopyText(inputs.mainPainPoint, 'mainPainPoint'),
      mainBenefit: requireCopyText(inputs.mainBenefit, 'mainBenefit'),
    },
  };
}

export function normalizeAssistantRequest(request: AssistantRequest): AssistantRequest {
  const { inputs } = request;
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: {
      question: requireCopyText(inputs.question, 'question'),
      mode: inputs.mode,
      localContext:
        inputs.localContext === undefined ? undefined : cleanCopyText(inputs.localContext),
      history: cleanTurns(inputs.history),
    },
  };
}

export function normalizeRoleplayRequest(request: RoleplayRequest): RoleplayRequest {
  const { inputs } = request;
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: {
      persona: inputs.persona,
      message: requireCopyText(inputs.message, 'message'),
      transcript: cleanTurns(inputs.transcript) ?? [],
      playbookContext:
        inputs.playbookContext === undefined ? undefined : cleanCopyText(inputs.playbookContext),
    },
  };
}

export function normalizeRoleplayEvaluationRequest(
  request: RoleplayEvaluationRequest,
): RoleplayEvaluationRequest {
  const transcript = cleanTurns(request.inputs.transcript) ?? [];
  if (transcript.length === 0) {
    throw new Error('Campo obrigatório do briefing inválido: transcript');
  }
  return {
    ...request,
    brand: cleanBrand(request.brand),
    inputs: {
      persona: request.inputs.persona,
      difficulty: request.inputs.difficulty,
      transcript,
    },
  };
}
