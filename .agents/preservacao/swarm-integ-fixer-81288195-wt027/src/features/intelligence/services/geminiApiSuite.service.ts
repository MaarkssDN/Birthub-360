import { GoogleGenAI } from '@google/genai';
import { env } from '../../../config/env.js';
import type { PiiValue } from '../../../lib/ai/features.js';
import { minimizePii, redactSensitiveData, rehydratePii } from './guardrails.service.js';

export const GEMINI_MODELS = {
  copilot: 'gemini-4-hydrogen',
  decision: 'gemini-decision-1',
  tts: 'gemini-3.8-flash-tts',
  deepResearch: 'deep-research-preview-04-2026',
  deepResearchMax: 'deep-research-max-preview-04-2026',
} as const;

export class GeminiApiNotConfiguredError extends Error {
  public readonly statusCode = 503;

  constructor() {
    super('GEMINI_API_KEY não configurada no ambiente.');
    this.name = 'GeminiApiNotConfiguredError';
  }
}

let clientV1: GoogleGenAI | null = null;
let clientV1Beta: GoogleGenAI | null = null;

function requireGeminiApiKey(): string {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiApiNotConfiguredError();
  }
  return apiKey;
}

export function getGeminiClient(apiVersion: 'v1' | 'v1beta' = 'v1'): GoogleGenAI {
  const apiKey = requireGeminiApiKey();
  if (apiVersion === 'v1beta') {
    if (!clientV1Beta) {
      clientV1Beta = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    }
    return clientV1Beta;
  }
  if (!clientV1) {
    clientV1 = new GoogleGenAI({ apiKey });
  }
  return clientV1;
}

export function resetGeminiClientsForTests(): void {
  clientV1 = null;
  clientV1Beta = null;
}

export interface CopilotInteractionInput {
  message: string;
  previousInteractionId?: string;
  systemInstruction?: string;
  maxOutputTokens?: number;
  piiValues?: PiiValue[];
}

export interface CopilotInteractionResult {
  interactionId: string;
  text: string;
  model: string;
  usage?: {
    totalTokens?: number;
    inputTokens?: number;
    outputTokens?: number;
  };
}

/**
 * 1. Stateful Sales Copilot & Roleplay Coach via Interactions API (gemini-4-hydrogen).
 * Preserves server-side conversation state via `previous_interaction_id` and applies
 * LGPD PII minimization before external dispatch + output redaction.
 */
export async function runCopilotInteraction(
  params: CopilotInteractionInput,
): Promise<CopilotInteractionResult> {
  const ai = getGeminiClient('v1');
  const piiValues = params.piiValues ?? [];
  const minimized =
    piiValues.length > 0
      ? minimizePii(params.message, piiValues)
      : { text: params.message, applied: [] };

  const interaction = await ai.interactions.create({
    model: GEMINI_MODELS.copilot,
    input: minimized.text,
    ...(params.previousInteractionId
      ? { previous_interaction_id: params.previousInteractionId }
      : {}),
    ...(params.systemInstruction ? { system_instruction: params.systemInstruction } : {}),
    ...(params.maxOutputTokens
      ? { generation_config: { max_output_tokens: params.maxOutputTokens } }
      : {}),
  });

  const rawText = interaction.output_text ?? '';
  const rehydrated =
    minimized.applied.length > 0 ? rehydratePii(rawText, minimized.applied) : rawText;
  const { text: safeText } = redactSensitiveData(rehydrated);

  return {
    interactionId: interaction.id,
    text: safeText,
    model: GEMINI_MODELS.copilot,
    usage: interaction.usage
      ? {
          totalTokens: interaction.usage.total_tokens,
          inputTokens: interaction.usage.total_input_tokens,
          outputTokens: interaction.usage.total_output_tokens,
        }
      : undefined,
  };
}

export type DecisionQuestionInput =
  | {
      type: 'noul';
      instructions: string;
    }
  | {
      type: 'choice';
      instructions: string;
      criteria: Record<string, string>;
    }
  | {
      type: 'score';
      instructions: string;
      criteria: string[];
    };

export interface EvaluateDecisionsInput {
  context: string;
  questions: Record<string, DecisionQuestionInput>;
  piiValues?: PiiValue[];
}

export interface EvaluateDecisionsResult {
  model: string;
  answers: Record<string, unknown>;
  usage?: {
    totalTokens?: number;
    inputTokens?: number;
    outputTokens?: number;
  };
}

/**
 * 2. Calibrated Lead / Deal Qualification & Rubric Scoring via Decisions API (gemini-decision-1).
 * Evaluates yes/no (`noul`), single-select (`choice`), and ordered rubric (`score`) questions
 * in a single pass with calibrated probabilities and 0 output tokens.
 */
export async function evaluateLeadOrDealDecisions(
  params: EvaluateDecisionsInput,
): Promise<EvaluateDecisionsResult> {
  const ai = getGeminiClient('v1beta');
  const piiValues = params.piiValues ?? [];
  const minimized =
    piiValues.length > 0
      ? minimizePii(params.context, piiValues)
      : { text: params.context, applied: [] };

  const result = await ai.decisions.create({
    model: GEMINI_MODELS.decision,
    input: minimized.text,
    questions: params.questions,
  });

  return {
    model: GEMINI_MODELS.decision,
    answers: result.answers ?? {},
    usage: result.usage
      ? {
          totalTokens: result.usage.total_tokens,
          inputTokens: result.usage.total_input_tokens,
          outputTokens: result.usage.total_output_tokens,
        }
      : undefined,
  };
}

export interface SpeechSegmentInput {
  text: string;
  speaker?: string;
  style?: string;
}

export interface SynthesizeSpeechInput {
  segments: SpeechSegmentInput[];
  speakers?: Array<{
    speaker: string;
    voice: string;
    language?: string;
  }>;
  defaultVoice?: string;
  language?: string;
}

export interface SynthesizeSpeechResult {
  interactionId: string;
  audioBase64: string;
  mimeType: string;
  model: string;
}

/**
 * 3. Expressive Single- or Multi-Speaker Sales Voice & Roleplay Audio via Gemini 3.8 TTS.
 * Uses `speech_metadata` annotations on text parts so style cues never leak into spoken audio.
 */
export async function synthesizeSalesSpeech(
  params: SynthesizeSpeechInput,
): Promise<SynthesizeSpeechResult> {
  const ai = getGeminiClient('v1');
  const language = params.language ?? 'pt-BR';

  const contentParts = params.segments.map((segment) => ({
    type: 'text' as const,
    text: segment.text,
    ...(segment.style || segment.speaker
      ? {
          annotations: [
            {
              type: 'speech_metadata' as const,
              ...(segment.style ? { style: segment.style } : {}),
              ...(segment.speaker ? { speaker: segment.speaker } : {}),
            },
          ],
        }
      : {}),
  }));

  const speechConfig =
    params.speakers && params.speakers.length > 0
      ? params.speakers.map((s) => ({
          speaker: s.speaker,
          voice: s.voice,
          language: s.language ?? language,
        }))
      : [
          {
            voice: params.defaultVoice ?? 'Kore',
            language,
          },
        ];

  const interaction = await ai.interactions.create({
    model: GEMINI_MODELS.tts,
    response_modalities: ['audio'],
    input: contentParts,
    generation_config: {
      speech_config: speechConfig,
    },
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Gemini TTS não retornou dados de áudio na interação.');
  }

  return {
    interactionId: interaction.id,
    audioBase64: audio.data,
    mimeType: audio.mime_type ?? 'audio/wav',
    model: GEMINI_MODELS.tts,
  };
}

export interface StartDeepResearchInput {
  topic: string;
  exhaustive?: boolean;
  piiValues?: PiiValue[];
}

export interface DeepResearchStatusResult {
  interactionId: string;
  status: string;
  agent: string;
  reportText: string | null;
}

/**
 * 4a. Start Background Deep Account & Prospect Research via Deep Research Agent (v1beta).
 */
export async function startDeepAccountResearch(
  params: StartDeepResearchInput,
): Promise<DeepResearchStatusResult> {
  const ai = getGeminiClient('v1beta');
  const agent = params.exhaustive ? GEMINI_MODELS.deepResearchMax : GEMINI_MODELS.deepResearch;
  const piiValues = params.piiValues ?? [];
  const minimized =
    piiValues.length > 0
      ? minimizePii(params.topic, piiValues)
      : { text: params.topic, applied: [] };

  const interaction = await ai.interactions.create({
    agent,
    input: minimized.text,
    background: true,
  });

  return {
    interactionId: interaction.id,
    status: interaction.status,
    agent,
    reportText: interaction.output_text ? redactSensitiveData(interaction.output_text).text : null,
  };
}

/**
 * 4b. Poll Deep Research Interaction status & retrieve sanitized report when completed.
 */
export async function getDeepResearchStatus(
  interactionId: string,
): Promise<DeepResearchStatusResult> {
  const ai = getGeminiClient('v1beta');
  const interaction = await ai.interactions.get(interactionId);

  return {
    interactionId: interaction.id,
    status: interaction.status,
    agent: interaction.agent ?? GEMINI_MODELS.deepResearch,
    reportText: interaction.output_text ? redactSensitiveData(interaction.output_text).text : null,
  };
}
