/**
 * Progresso de onboarding no servidor — B2-17 (Agente 37 Suri, fila-b2).
 *
 * Hoje o progresso (tour visto + passos do checklist) vive só em
 * `localStorage` por navegador (`tourStorage.ts`, `ui/Checklist.tsx`):
 * trocar de dispositivo perde o estado. Esta fatia persiste o mesmo estado
 * por (organização, usuário) no servidor, para o cliente sincronizar quando
 * a feature for ativada.
 *
 * Desligada por padrão: a rota só responde com a flag
 * `ONBOARDING_SERVER_PROGRESS_ENABLED` ligada para a organização (default
 * global `false` no catálogo — ver `FEATURE_FLAG_REGISTRY`). Ativar para
 * cliente é decisão de Marcelo; nada aqui muda o comportamento atual da UI.
 *
 * Sem migração: reusa a tabela `Setting` existente, cuja chave única é
 * (organizationId, userId, key) — mesmo padrão de
 * `SettingOrganizationModulesRepository`, só que escopado por usuário.
 * Se um dia o progresso precisar de consulta/agregação própria, a migração
 * para tabela dedicada é trabalho de Pietro 11 / Vera 12 (donos do schema).
 */

export const ONBOARDING_PROGRESS_SETTING_KEY = 'onboarding.progress.v1';
export const ONBOARDING_SERVER_PROGRESS_FLAG = 'ONBOARDING_SERVER_PROGRESS_ENABLED';

export interface OnboardingProgressState {
  version: 1;
  tourSeen: boolean;
  completedStepIds: string[];
  checklistDismissed: boolean;
  updatedAt: string | null;
}

export const EMPTY_ONBOARDING_PROGRESS: OnboardingProgressState = {
  version: 1,
  tourSeen: false,
  completedStepIds: [],
  checklistDismissed: false,
  updatedAt: null,
};

export interface OnboardingProgressRepository {
  load(organizationId: string, userId: string): Promise<OnboardingProgressState | null>;
  save(organizationId: string, userId: string, state: OnboardingProgressState): Promise<void>;
}

const MAX_COMPLETED_STEPS = 100;
const MAX_STEP_ID_LENGTH = 80;

export class OnboardingProgressError extends Error {
  constructor(
    message: string,
    public statusCode: number = 400,
  ) {
    super(message);
  }
}

function parseBoolean(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') {
    throw new OnboardingProgressError(`Campo ${field} deve ser booleano.`);
  }
  return value;
}

function parseCompletedStepIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new OnboardingProgressError('Campo completedStepIds deve ser uma lista.');
  }
  if (value.length > MAX_COMPLETED_STEPS) {
    throw new OnboardingProgressError(
      `Campo completedStepIds aceita no máximo ${MAX_COMPLETED_STEPS} passos.`,
    );
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new OnboardingProgressError('Cada passo de completedStepIds deve ser texto.');
    }
    const id = item.trim();
    if (!id || id.length > MAX_STEP_ID_LENGTH) {
      throw new OnboardingProgressError(
        `Cada passo de completedStepIds deve ter entre 1 e ${MAX_STEP_ID_LENGTH} caracteres.`,
      );
    }
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/**
 * Valida o corpo do PUT (estado completo vindo do cliente). `organizationId`
 * e `userId` NUNCA vêm do corpo — são sempre os da sessão autenticada, para
 * um usuário não ler nem gravar o progresso de outro.
 */
export function parseOnboardingProgressInput(
  body: unknown,
): Omit<OnboardingProgressState, 'version' | 'updatedAt'> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new OnboardingProgressError('Corpo deve ser um objeto com o progresso de onboarding.');
  }
  const raw = body as Record<string, unknown>;
  return {
    tourSeen: parseBoolean(raw.tourSeen, 'tourSeen'),
    completedStepIds: parseCompletedStepIds(raw.completedStepIds),
    checklistDismissed: parseBoolean(raw.checklistDismissed, 'checklistDismissed'),
  };
}

/** Normaliza o valor gravado em `Setting.value`; linha corrompida vira estado vazio. */
export function parseStoredOnboardingProgress(value: unknown): OnboardingProgressState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  try {
    return {
      version: 1,
      tourSeen: parseBoolean(raw.tourSeen, 'tourSeen'),
      completedStepIds: parseCompletedStepIds(raw.completedStepIds),
      checklistDismissed: parseBoolean(raw.checklistDismissed, 'checklistDismissed'),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    };
  } catch {
    return null;
  }
}
