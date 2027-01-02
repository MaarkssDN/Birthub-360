/**
 * Porta do copiloto comercial contextual (Agente 74 — Luca).
 *
 * A implementação vive em `src/features/ai-copilot/` e a superfície HTTP/UI em
 * `src/features/copiloto-ia/`; este contrato evita import direto entre features
 * (`no-cross-feature-imports`). A composição real é feita em `src/shared/di/setup.ts`.
 *
 * Segurança do contrato:
 * - organização, papel e permissões de tools NUNCA vêm do corpo da requisição;
 *   o controller passa somente a sessão autenticada já resolvida no servidor.
 * - `input` continua `unknown` na porta para a validação ficar na implementação,
 *   inclusive a rejeição explícita de campos privilegiados enviados pelo cliente.
 */

export type ContextualCopilotSurface =
  | 'crm'
  | 'prospeccao'
  | 'gestao'
  | 'pipeline'
  | 'agenda'
  | 'metricas';

export type ContextualCopilotEntityType = 'lead' | 'company' | 'contact' | 'deal';

export interface ContextualCopilotContext {
  surface: ContextualCopilotSurface;
  entityType?: ContextualCopilotEntityType;
  entityId?: string;
}

export interface ContextualCopilotHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ContextualCopilotSession {
  userId: string;
  organizationId: string;
  role: string;
}

export interface ContextualCopilotUsage {
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
}

export interface ContextualCopilotResult {
  answer: string;
  model: string;
  usage: ContextualCopilotUsage;
  context: ContextualCopilotContext;
  autonomy: {
    reads: 'automatic';
    drafts: 'draft_only';
    externalWrites: 'human_approval_required';
    blocked: readonly ['financial', 'delete', 'permission'];
  };
}

export class ContextualCopilotRequestError extends Error {
  readonly statusCode: 400 | 403;

  constructor(message: string, statusCode: 400 | 403 = 400) {
    super(message);
    this.name = 'ContextualCopilotRequestError';
    this.statusCode = statusCode;
  }
}

export interface ContextualCopilotPort {
  ask(session: ContextualCopilotSession, input: unknown): Promise<ContextualCopilotResult>;
}
