import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({
  GEMINI_API_KEY: 'test-gemini-key' as string | undefined,
}));

const interactionsCreateMock = vi.fn();
const interactionsGetMock = vi.fn();
const decisionsCreateMock = vi.fn();
const googleGenAIConstructorCalls: Array<Record<string, unknown>> = [];

vi.mock('../../../../config/env.js', () => ({
  env: mockEnv,
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class MockGoogleGenAI {
    interactions = {
      create: (...args: unknown[]) => interactionsCreateMock(...args),
      get: (...args: unknown[]) => interactionsGetMock(...args),
    };
    decisions = {
      create: (...args: unknown[]) => decisionsCreateMock(...args),
    };
    constructor(options: Record<string, unknown>) {
      googleGenAIConstructorCalls.push(options);
    }
  },
}));

import {
  evaluateLeadOrDealDecisions,
  GEMINI_MODELS,
  GeminiApiNotConfiguredError,
  getDeepResearchStatus,
  resetGeminiClientsForTests,
  runCopilotInteraction,
  startDeepAccountResearch,
  synthesizeSalesSpeech,
} from '../geminiApiSuite.service.js';

describe('geminiApiSuite.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    googleGenAIConstructorCalls.length = 0;
    mockEnv.GEMINI_API_KEY = 'test-gemini-key';
    resetGeminiClientsForTests();
  });

  it('lança GeminiApiNotConfiguredError quando GEMINI_API_KEY está ausente', async () => {
    mockEnv.GEMINI_API_KEY = undefined;
    await expect(runCopilotInteraction({ message: 'Olá' })).rejects.toThrow(
      GeminiApiNotConfiguredError,
    );
  });

  describe('1. runCopilotInteraction (Interactions API + gemini-4-hydrogen)', () => {
    it('envia previous_interaction_id, minimiza PII de entrada e redige PII vazada na saída', async () => {
      interactionsCreateMock.mockResolvedValueOnce({
        id: 'int-turn-2',
        output_text: 'Sugestão para CONTATO_1: envie o resumo sem expor 123.456.789-00.',
        usage: { total_tokens: 120, total_input_tokens: 80, total_output_tokens: 40 },
      });

      const result = await runCopilotInteraction({
        message: 'Como abordar João Silva nesta reunião?',
        previousInteractionId: 'int-turn-1',
        systemInstruction: 'Você é um coach de vendas B2B.',
        piiValues: [{ token: 'CONTATO_1', value: 'João Silva' }],
      });

      expect(interactionsCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          model: GEMINI_MODELS.copilot,
          input: 'Como abordar CONTATO_1 nesta reunião?',
          previous_interaction_id: 'int-turn-1',
          system_instruction: 'Você é um coach de vendas B2B.',
        }),
      );
      expect(result.interactionId).toBe('int-turn-2');
      expect(result.text).toContain('João Silva');
      expect(result.text).not.toContain('123.456.789-00');
      expect(result.text).toContain('[CPF OCULTADO]');
      expect(result.usage?.totalTokens).toBe(120);
    });
  });

  describe('2. evaluateLeadOrDealDecisions (Decisions API + gemini-decision-1)', () => {
    it('usa client v1beta e retorna respostas calibradas', async () => {
      decisionsCreateMock.mockResolvedValueOnce({
        answers: {
          has_clear_need: { type: 'noul', noul: 0.91, confidence: 0.88 },
          deal_readiness: { type: 'score', score: 'evaluating', confidence: 0.82 },
        },
        usage: { total_tokens: 210, total_input_tokens: 210, total_output_tokens: 0 },
      });

      const result = await evaluateLeadOrDealDecisions({
        context: 'Lead pediu proposta formal para 50 licenças no Q1.',
        questions: {
          has_clear_need: { type: 'noul', instructions: 'Has clear need?' },
          deal_readiness: {
            type: 'score',
            instructions: 'Rate readiness',
            criteria: ['cold', 'exploring', 'evaluating', 'ready_to_close'],
          },
        },
      });

      expect(googleGenAIConstructorCalls).toContainEqual({
        apiKey: 'test-gemini-key',
        apiVersion: 'v1beta',
      });
      expect(decisionsCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          model: GEMINI_MODELS.decision,
          input: 'Lead pediu proposta formal para 50 licenças no Q1.',
        }),
      );
      expect(result.model).toBe(GEMINI_MODELS.decision);
      expect(result.answers).toHaveProperty('has_clear_need');
    });
  });

  describe('3. synthesizeSalesSpeech (Gemini 3.8 TTS)', () => {
    it('envia speech_metadata annotations e multi-speaker config e retorna áudio base64', async () => {
      interactionsCreateMock.mockResolvedValueOnce({
        id: 'tts-1',
        output_audio: { data: 'UklGRg==', mime_type: 'audio/wav' },
      });

      const result = await synthesizeSalesSpeech({
        segments: [
          { text: 'Oi, aqui é da Birth Hub!', speaker: 'SDR', style: 'entusiasmado' },
          { text: 'Olá, pode falar.', speaker: 'Cliente', style: 'curioso' },
        ],
        speakers: [
          { speaker: 'SDR', voice: 'Kore' },
          { speaker: 'Cliente', voice: 'Puck' },
        ],
        language: 'pt-BR',
      });

      expect(interactionsCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          model: GEMINI_MODELS.tts,
          response_modalities: ['audio'],
          generation_config: {
            speech_config: [
              { speaker: 'SDR', voice: 'Kore', language: 'pt-BR' },
              { speaker: 'Cliente', voice: 'Puck', language: 'pt-BR' },
            ],
          },
        }),
      );
      expect(result).toEqual({
        interactionId: 'tts-1',
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        model: GEMINI_MODELS.tts,
      });
    });
  });

  describe('4. startDeepAccountResearch & getDeepResearchStatus (Deep Research Agent)', () => {
    it('inicia pesquisa em background com v1beta e consulta status sanitizando PII', async () => {
      interactionsCreateMock.mockResolvedValueOnce({
        id: 'research-1',
        status: 'in_progress',
      });
      interactionsGetMock.mockResolvedValueOnce({
        id: 'research-1',
        status: 'completed',
        agent: GEMINI_MODELS.deepResearch,
        output_text: 'Relatório completo. Contato: contato@empresa.com',
      });

      const started = await startDeepAccountResearch({
        topic: 'Mapear concorrentes da Empresa X no Brasil',
      });
      expect(started.interactionId).toBe('research-1');
      expect(started.status).toBe('in_progress');
      expect(interactionsCreateMock).toHaveBeenCalledWith({
        agent: GEMINI_MODELS.deepResearch,
        input: 'Mapear concorrentes da Empresa X no Brasil',
        background: true,
      });

      const polled = await getDeepResearchStatus('research-1');
      expect(polled.status).toBe('completed');
      expect(polled.reportText).toContain('[E-MAIL OCULTADO]');
      expect(polled.reportText).not.toContain('contato@empresa.com');
    });
  });
});
