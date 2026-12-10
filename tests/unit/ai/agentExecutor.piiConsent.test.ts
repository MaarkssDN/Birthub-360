/**
 * Schemathesis #567: a recusa por falta de base legal LGPD era engolida pelo executor e chegava ao
 * cliente como 200 com `{ error: 'Consentimento…' }`. Agora propaga `PiiConsentRequiredError` (403);
 * as demais falhas continuam no contrato `{ error, sessionId }`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { assertPiiExternalConsentMock, assertAiBudgetNotExceededMock, recordAgentFailureMock } =
  vi.hoisted(() => ({
    assertPiiExternalConsentMock: vi.fn(),
    assertAiBudgetNotExceededMock: vi.fn().mockResolvedValue(undefined),
    recordAgentFailureMock: vi.fn().mockResolvedValue(undefined),
  }));

vi.mock('../../../src/features/intelligence/services/guardrails.service.js', () => ({
  assertPiiExternalConsent: assertPiiExternalConsentMock,
}));
vi.mock('../../../src/lib/ai/budget.js', () => ({
  assertAiBudgetNotExceeded: assertAiBudgetNotExceededMock,
}));
vi.mock('../../../src/lib/ai/checkpointer.js', () => ({
  checkpointer: {},
  ensureCheckpointerReady: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../src/features/intelligence/agents/agentMemory.store.js', () => ({
  recordAgentFailure: recordAgentFailureMock,
  saveAgentMemory: vi.fn(),
}));
vi.mock('../../../src/features/intelligence/agents/learning.agent.js', () => ({
  getLearningProfile: vi.fn().mockResolvedValue(null),
}));

import { AgentExecutor } from '../../../src/features/intelligence/agents/execution/AgentExecutor.js';
import { PiiConsentRequiredError } from '../../../src/shared/services/aiPiiConsent.service.js';

const context = {
  agentType: 'SDR',
  sessionId: 's-1',
  organizationId: 'org-1',
  userId: 'u-1',
  inputData: 'x',
  modelName: 'm',
  temperature: 0,
} as never;
const config = {
  useTools: false,
  buildSystemPrompt: () => 's',
  buildHumanMessage: () => 'h',
} as never;

beforeEach(() => {
  assertPiiExternalConsentMock.mockReset();
  assertAiBudgetNotExceededMock.mockReset().mockResolvedValue(undefined);
  recordAgentFailureMock.mockClear();
});

describe('AgentExecutor — gate LGPD', () => {
  it.each(['executeWithoutTools', 'executeWithTools'] as const)(
    '%s: sem consentimento propaga PiiConsentRequiredError (403) e registra a falha',
    async (method) => {
      assertPiiExternalConsentMock.mockImplementation(() => {
        throw new PiiConsentRequiredError('org-1');
      });

      const call = AgentExecutor[method](context, config);

      await expect(call).rejects.toBeInstanceOf(PiiConsentRequiredError);
      await expect(AgentExecutor[method](context, config)).rejects.toMatchObject({
        statusCode: 403,
      });
      expect(recordAgentFailureMock).toHaveBeenCalled();
    },
  );

  it('outras falhas de gate (orçamento) seguem o contrato { error, sessionId }', async () => {
    assertAiBudgetNotExceededMock.mockRejectedValue(new Error('orçamento excedido'));

    const result = await AgentExecutor.executeWithoutTools(context, config);

    expect(result).toEqual({ error: 'orçamento excedido', sessionId: 's-1' });
  });
});
