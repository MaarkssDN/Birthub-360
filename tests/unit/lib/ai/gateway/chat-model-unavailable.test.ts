import { HumanMessage } from '@langchain/core/messages';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatCompletionResponse } from '../../../../../src/lib/ai/gateway/types.js';

/**
 * Sem nenhum provedor de IA configurado, o gateway deve falhar com `AppError` 409 (configuração ausente; 503 fica para provedor configurado que falha — degradação
 * explícita e documentada no OpenAPI) — nunca um `Error` genérico, que o errorHandler converte em
 * 500 (Schemathesis ST101/ST103 em editor-assist, social-selling, roleplay etc.).
 */
const {
  chatCompletionMock,
  selectDynamicRoutingMock,
  recordLatencyMock,
  assertAiBudgetNotExceededMock,
  enforceTokenQuotaMock,
  recordUsageMock,
  resolveOrganizationTierMock,
  logAiUsageMock,
  recordAiUsageCostMock,
  recordAiPricingFallbackMock,
  traceAiGenerationMock,
} = vi.hoisted(() => ({
  chatCompletionMock: vi.fn(),
  selectDynamicRoutingMock: vi.fn(),
  recordLatencyMock: vi.fn(),
  assertAiBudgetNotExceededMock: vi.fn().mockResolvedValue(undefined),
  enforceTokenQuotaMock: vi.fn(),
  recordUsageMock: vi.fn().mockResolvedValue(undefined),
  resolveOrganizationTierMock: vi.fn(),
  logAiUsageMock: vi.fn().mockResolvedValue(undefined),
  recordAiUsageCostMock: vi.fn(),
  recordAiPricingFallbackMock: vi.fn(),
  traceAiGenerationMock: vi.fn(),
}));

vi.mock('../../../../../src/lib/ai/budget.js', () => ({
  assertAiBudgetNotExceeded: assertAiBudgetNotExceededMock,
}));

vi.mock('../../../../../src/lib/ai/finops/tokenQuota.service.js', () => ({
  tokenQuotaService: {
    enforceTokenQuota: enforceTokenQuotaMock,
    recordUsage: recordUsageMock,
    resolveOrganizationTier: resolveOrganizationTierMock,
  },
}));

vi.mock('../../../../../src/lib/ai/gateway/dynamic-routing.js', () => ({
  selectDynamicRouting: selectDynamicRoutingMock,
  recordLatency: recordLatencyMock,
}));

vi.mock('../../../../../src/lib/ai/metrics.js', () => ({
  recordAiUsageCost: recordAiUsageCostMock,
  recordAiPricingFallback: recordAiPricingFallbackMock,
}));

vi.mock('../../../../../src/lib/ai/usage-log.js', () => ({
  logAiUsage: logAiUsageMock,
}));

vi.mock('../../../../../src/lib/ai/gateway/telemetry.js', () => ({
  traceAiGeneration: traceAiGenerationMock,
}));

import { AppError } from '../../../../../src/shared/middlewares/errorHandler.js';
import { getAiModel } from '../../../../../src/lib/ai/gateway/chat-model.js';

describe('getAiModel().invoke — IA indisponível', () => {
  beforeEach(() => {
    selectDynamicRoutingMock.mockReset();
    selectDynamicRoutingMock.mockRejectedValue(new Error('routing indisponível'));
    for (const key of [
      'GROQ_API_KEY',
      'OPENAI_API_KEY',
      'OPENROUTER_API_KEY',
      'CLOUDFLARE_API_TOKEN',
      'CLOUDFLARE_ACCOUNT_ID',
      'VLLM_BASE_URL',
      'LITELLM_BASE_URL',
      'OLLAMA_BASE_URL',
    ]) {
      vi.stubEnv(key, '');
    }
  });

  it('sem motor de IA configurado lança AppError 409 com a mensagem de configuração', async () => {
    const model = getAiModel('local-llama3-fast', 0.3, 'test-agent');
    const error = await model.invoke([new HumanMessage('oi')]).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(409);
    expect((error as AppError).message).toMatch(/Nenhum motor de IA configurado/);
    // Item 17: a falha vira AILog status='error' (categoria, sem mensagem/PII).
    expect(logAiUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'error', errorCode: 'provider_error' }),
    );
  });
});
