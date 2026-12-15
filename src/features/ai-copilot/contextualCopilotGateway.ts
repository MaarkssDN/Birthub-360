/**
 * Ligação real do copiloto contextual (Luca 74) com o gateway de IA e com a
 * matriz de autonomia da Ada 72.
 *
 * - `deriveToolContextFromSession` resolve tenant/papel/permissões no servidor;
 * - `getAiModel(..., { toolContext })` anuncia só tools liberadas para a sessão
 *   e executa tool calls pela camada governada (leitura automática, rascunho,
 *   aprovação humana ou bloqueio conforme a matriz);
 * - nenhum catálogo/política novo é criado aqui.
 */
import { getAiModel, logAiUsage } from '../../lib/ai/gateway.js';
import { deriveToolContextFromSession } from '../intelligence/tools/catalogAutonomy.js';
import { CONTEXTUAL_COPILOT_PROMPT_ID, ContextualCopilotService } from './contextualCopilot.js';

export function createContextualCopilotService(): ContextualCopilotService {
  return new ContextualCopilotService({
    deriveToolContext: (session) =>
      deriveToolContextFromSession({
        organizationId: session.organizationId,
        role: session.role,
      }),
    invokeModel: async ({ messages, toolContext, sessionId }) => {
      const model = getAiModel('local-llama3-fast', 0.2, CONTEXTUAL_COPILOT_PROMPT_ID, {
        toolContext,
        sessionId,
        maxToolRounds: 4,
      });
      const response = await model.invoke(messages);
      return {
        content: response.content,
        model: response.response_metadata.model,
        usage: response.response_metadata.tokenUsage,
      };
    },
    logUsage: async ({ model, usage, latencyMs }) => {
      await logAiUsage({
        model,
        usage,
        latencyMs,
        promptId: CONTEXTUAL_COPILOT_PROMPT_ID,
        agentRole: 'COPILOTO_COMERCIAL',
      });
    },
  });
}
