import { z } from 'zod';

/**
 * Contrato HTTP do progresso de onboarding no servidor (B2-17, fase 1).
 * Desenho: workspace/birthub360-hyperion/b2-17-desenho-progresso-servidor-hugo22.md
 *
 * `.strict()` em todos os objetos: organizationId/userId nunca vêm do corpo —
 * são sempre da sessão (anti-IDOR por parâmetro). Corpo com esses campos é 422.
 */

const completedIdsSchema = z
  .array(
    z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, 'id de passo malformado'),
  )
  .max(100)
  .transform((ids) => [...new Set(ids)]);

export const progressFlowsSchema = z
  .object({
    firstSteps: z
      .object({
        completedIds: completedIdsSchema,
        dismissed: z.boolean(),
      })
      .strict(),
    checklist: z
      .object({
        completedIds: completedIdsSchema,
      })
      .strict(),
    tour: z
      .object({
        seen: z.boolean(),
        // Teto de sanidade; o teto real (nº de passos do tour) é handoff do H30.
        currentStep: z.number().int().min(0).max(1000).nullable(),
      })
      .strict(),
  })
  .strict();

export const putProgressSchema = z
  .object({
    baseVersion: z.number().int().min(0),
    flows: progressFlowsSchema,
  })
  .strict();

export const migrateProgressSchema = z
  .object({
    source: z.literal('localStorage-v1'),
    flows: progressFlowsSchema,
  })
  .strict();

export type ProgressFlows = z.infer<typeof progressFlowsSchema>;
export type PutProgressInput = z.infer<typeof putProgressSchema>;
export type MigrateProgressInput = z.infer<typeof migrateProgressSchema>;

export interface OnboardingProgressState {
  schemaVersion: 1;
  version: number;
  updatedAt: string | null;
  migratedAt: string | null;
  flows: ProgressFlows;
}

export function emptyProgressState(): OnboardingProgressState {
  return {
    schemaVersion: 1,
    version: 0,
    updatedAt: null,
    migratedAt: null,
    flows: {
      firstSteps: { completedIds: [], dismissed: false },
      checklist: { completedIds: [] },
      tour: { seen: false, currentStep: null },
    },
  };
}

/**
 * Lê o Json gravado em Setting.value de forma defensiva: registro corrompido ou de
 * schema futuro não derruba a rota — volta ao estado vazio preservando a versão
 * numérica quando ela existe (para o cliente não ficar preso em 409 eterno).
 */
export function parseStoredProgress(value: unknown): OnboardingProgressState {
  const empty = emptyProgressState();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty;
  const raw = value as Record<string, unknown>;
  const flows = progressFlowsSchema.safeParse(raw.flows);
  if (!flows.success) {
    return {
      ...empty,
      version:
        typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version > 0
          ? raw.version
          : 0,
    };
  }
  return {
    schemaVersion: 1,
    version:
      typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version >= 0
        ? raw.version
        : 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    migratedAt: typeof raw.migratedAt === 'string' ? raw.migratedAt : null,
    flows: flows.data,
  };
}
