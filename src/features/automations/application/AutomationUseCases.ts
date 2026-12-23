import { z } from 'zod';
import { BaseUseCases } from '../../../shared/application/BaseUseCases.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import {
  type DryRunOptions,
  type DryRunResult,
  dryRunAutomation,
} from '../automation-dry-run.service.js';
import {
  type AutomationVersionActor,
  type AutomationVersionTimeline,
  automationVersioningService,
} from '../automation-versioning.service.js';
import { automationHistoryService } from '../automation-history.service.js';
import {
  type Automation,
  type AutomationRepository,
  AutomationUpdateConflictError,
} from '../domain/Automation.js';

// 'Lead estagnado' faltava aqui (achado do Piloto 018) apesar de já existir no enum Prisma
// (Lead_Estagnado), no formulário da UI (`automations.api.ts` já oferecia a opção), no motor
// (`automation.engine.ts`) e ser disparado de verdade por `stagnation-scanner.service.ts` — toda
// submissão com esse gatilho pela tela sempre falhava aqui, no `automationSchema.parse`, antes
// mesmo de chegar no controller.
// (ACH-16-04, 2026-09-11: `stalledLead.worker.ts`, citado aqui antes como o segundo job que
// disparava este gatilho, nunca foi de fato instanciado por nenhum entrypoint — `worker.ts` e
// `src/bootstrap/workers.ts` só ligam `stagnation-scanner.service.ts`. Removido como código morto;
// já havia sido documentado e recomendado para remoção em
// `docs/release/FINALIZATION_REPORT_2026-09-04.md` (achado R7) sem ter sido executado naquele
// momento.)
export const AUTOMATION_TRIGGERS = [
  'Lead criado',
  'Lead mudou de status',
  'Atividade concluída',
  'Lead estagnado',
] as const;
export const AUTOMATION_ACTIONS = [
  'Notificar equipe',
  'Criar atividade',
  'Ligar via SDR de Voz',
] as const;

/**
 * Operador numérico de condição (ver `matchesConditions` em `automation.engine.ts`) — usado pelas
 * regras de estagnação disparadas por `stagnation-scanner.service.ts` (ex.: "Negócio parado há X
 * dias", "Proposta enviada sem resposta"). `.strict()` garante exatamente uma das quatro chaves,
 * nunca um objeto arbitrário indo parar como condição.
 */
const conditionOperatorSchema = z.union([
  z.object({ gte: z.number() }).strict(),
  z.object({ lte: z.number() }).strict(),
  z.object({ gt: z.number() }).strict(),
  z.object({ lt: z.number() }).strict(),
]);

/**
 * Schema de `actionConfig` por ação (achado A5/G5): antes era `record<string, unknown>`
 * sem teto — config arbitrária/gigante entrava e o motor fazia cast direto. `.strict()`
 * recusa chave desconhecida; tetos de tamanho em todos os textos. Campos espelham o que
 * o motor (`automation.engine.ts`) e a UI (`Automations.tsx`) realmente usam.
 */
export const ACTION_CONFIG_SCHEMAS = {
  'Notificar equipe': z
    .object({
      title: z.string().max(200).optional(),
      body: z.string().max(2000).optional(),
      kind: z.enum(['Info', 'Sucesso', 'Alerta', 'Erro']).optional(),
      channel: z.enum(['email']).optional(),
      to: z.string().max(320).optional(),
    })
    .strict(),
  'Criar atividade': z
    .object({
      type: z.string().max(50).optional(),
      owner: z.string().max(120).optional(),
      observations: z.string().max(2000).optional(),
      dueInDays: z.number().int().min(0).max(365).optional(),
    })
    .strict(),
  'Ligar via SDR de Voz': z.object({}).strict(),
} as const;

const automationBaseSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome à automação').max(120),
  enabled: z.boolean().optional(),
  trigger: z.enum(AUTOMATION_TRIGGERS),
  /** Igualdade simples (string) ou operador numérico (`{ gte: 3 }`); `{}` ou ausente = sem filtro. */
  conditions: z
    .record(z.string().max(80), z.union([z.string().max(500), conditionOperatorSchema]))
    .refine((c) => Object.keys(c).length <= 20, 'Máximo de 20 condições por automação')
    .nullable()
    .optional(),
  action: z.enum(AUTOMATION_ACTIONS),
  actionConfig: z.record(z.string(), z.unknown()).default({}),
  /** Confirmação explícita de ativação (governança G2) — só vale no update que liga a regra. */
  confirmActivation: z.boolean().optional(),
  /**
   * Concorrência otimista no PUT: `updatedAt` que o cliente leu. Opcional na criação
   * (ignorado) e OBRIGATÓRIO no update (`automationUpdateSchema` abaixo): os dois
   * chamadores internos (edição e toggle da UI) já enviam o campo, e cliente sem ele
   * seguia last-write-wins em relação à tela antiga. Divergente do atual falha 409
   * antes de qualquer gravação.
   */
  expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
});

export const automationSchema = automationBaseSchema.superRefine((data, ctx) => {
  const result = ACTION_CONFIG_SCHEMAS[data.action].safeParse(data.actionConfig);
  if (!result.success) {
    for (const issue of result.error.issues) {
      ctx.addIssue({
        code: 'custom',
        path: ['actionConfig', ...issue.path],
        message: issue.message,
      });
    }
  }
});

/** PUT parcial com `expectedUpdatedAt` obrigatório — sem o campo, 400 explícito. */
export const automationUpdateSchema = automationBaseSchema.partial().extend({
  expectedUpdatedAt: z
    .string({ error: 'expectedUpdatedAt é obrigatório no PUT de automação.' })
    .datetime({ offset: true }),
});

export type AutomationInput = z.infer<typeof automationSchema>;

/** JSON com chaves ordenadas, para comparar conditions/actionConfig sem depender da ordem. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`);
  return `{${entries.join(',')}}`;
}

/** Estado da regra que o dry-run valida (telemetria lastRunAt/runCount fora, de propósito). */
function sameRuleState(a: Automation, b: Automation): boolean {
  return (
    a.name === b.name &&
    a.enabled === b.enabled &&
    a.trigger === b.trigger &&
    a.action === b.action &&
    stableStringify(a.conditions ?? null) === stableStringify(b.conditions ?? null) &&
    stableStringify(a.actionConfig ?? {}) === stableStringify(b.actionConfig ?? {})
  );
}

export class AutomationUseCases extends BaseUseCases<Automation, AutomationRepository> {
  constructor(automationRepository: AutomationRepository) {
    super(automationRepository);
  }

  async listAutomations(organizationId: string) {
    const { data } = await this.findAll(organizationId);
    return data;
  }

  /**
   * Regra nasce DESLIGADA (governança G2), mesmo se o cliente pedir `enabled: true`:
   * ação externa não entra em uso no ato da criação — ativar é ato explícito posterior
   * (toggle de ADMIN/GESTOR, idealmente após dry-run). O estado inicial vira versão
   * histórica `create` com o ator, na MESMA transação da criação (atomicidade
   * regra+versão): se a trilha falhar, rollback — nunca fica regra sem origem auditável.
   */
  async createAutomation(
    organizationId: string,
    input: AutomationInput,
    actor?: AutomationVersionActor,
  ) {
    const validated = automationSchema.parse(input);
    const { confirmActivation: _confirm, expectedUpdatedAt: _expected, ...data } = validated;
    const who = actor ?? { userId: null, email: null };
    return this.repository.createWithVersion(
      organizationId,
      { ...data, enabled: false },
      { editedByUserId: who.userId, editedByEmail: who.email, changeReason: 'create' },
    );
  }

  /** Atualização parcial restrita ao tenant — mesmo contrato do AutomationService original: null
   *  quando o id não pertence a esta organização (a rota devolve 404). `actor` (quem está
   *  editando) alimenta o histórico de versões (Onda 42) — o estado ANTERIOR à edição vira uma
   *  versão histórica na MESMA transação da edição (atomicidade regra+versão): conflito
   *  409 não grava versão e falha na versão desfaz a edição (fail-closed, governança G3). */
  async updateAutomation(
    organizationId: string,
    id: string,
    input: Partial<AutomationInput>,
    actor?: AutomationVersionActor,
  ) {
    const existing = await this.repository.findById?.(organizationId, id);
    if (!existing) return null;
    // Update parcial também valida (antes entrava direto no repositório, furando o schema):
    // valida o estado efetivo quando o patch toca ação/config/nome/gatilho/condições.
    // Patch só de `enabled` não é bloqueado por config legada fora do schema atual.
    const touchesValidatedFields = (
      ['name', 'trigger', 'conditions', 'action', 'actionConfig'] as const
    ).some((key) => input[key] !== undefined);
    if (touchesValidatedFields) {
      automationSchema.parse({
        name: input.name ?? existing.name,
        trigger: input.trigger ?? existing.trigger,
        conditions: input.conditions !== undefined ? input.conditions : existing.conditions,
        action: input.action ?? existing.action,
        actionConfig:
          input.actionConfig !== undefined ? input.actionConfig : (existing.actionConfig ?? {}),
      });
    }
    const { confirmActivation, expectedUpdatedAt, ...patch } = input;
    if (!expectedUpdatedAt) {
      throw new AppError(
        'expectedUpdatedAt é obrigatório no PUT de automação (updatedAt lido pelo cliente).',
        400,
      );
    }
    const expected = new Date(expectedUpdatedAt);
    if (Number.isNaN(expected.getTime())) {
      throw new AppError('expectedUpdatedAt deve ser uma data/hora ISO 8601 válida.', 400);
    }
    if (expected.getTime() !== existing.updatedAt.getTime()) {
      throw new AutomationUpdateConflictError();
    }
    // Gate de ativação (governança G2): ligar regra desligada exige confirmação
    // explícita E dry-run executado no servidor sobre o estado que vai vigorar;
    // sem confirmação ou com dry-run falhando, nada é gravado.
    let expectedState:
      | Pick<Automation, 'name' | 'enabled' | 'trigger' | 'conditions' | 'action' | 'actionConfig'>
      | undefined;
    if (!existing.enabled && patch.enabled === true) {
      if (confirmActivation !== true) {
        throw new Error(
          'Ativação exige confirmação explícita (confirmActivation) após revisar o dry-run',
        );
      }
      await dryRunAutomation(organizationId, { ...existing, ...patch, enabled: true });
      // TOCTOU dry-run × escrita: o dry-run roda fora da transação e pode demorar
      // (amostra da organização, previews somente leitura) — segurar lock de
      // linha durante ele bloquearia edições/telemetria sem necessidade. A
      // releitura comparando o ESTADO aborta cedo se a regra mudou durante o
      // dry-run (inclusive preservando o mesmo updatedAt); o resíduo entre
      // essa releitura e a escrita fecha no repositório: `expectedState` faz
      // a transação final travar a linha tenant-scoped (FOR UPDATE) e
      // recomparar o estado pós-lock antes de gravar — ativar estado
      // diferente do validado nunca grava.
      const current = await this.repository.findById?.(organizationId, id);
      if (!current) return null;
      if (current.updatedAt.getTime() !== expected.getTime() || !sameRuleState(existing, current)) {
        throw new AutomationUpdateConflictError();
      }
      expectedState = {
        name: existing.name,
        enabled: existing.enabled,
        trigger: existing.trigger,
        conditions: existing.conditions,
        action: existing.action,
        actionConfig: existing.actionConfig,
      };
    }
    const who = actor ?? { userId: null, email: null };
    return this.repository.updateWithVersion(
      organizationId,
      id,
      patch,
      { expectedUpdatedAt: expected, ...(expectedState ? { expectedState } : {}) },
      {
        snapshot: existing,
        editedByUserId: who.userId,
        editedByEmail: who.email,
        changeReason: 'update',
      },
    );
  }

  /** Remoção restrita ao tenant — mesmo contrato do AutomationService original: false quando o id
   *  não pertence a esta organização (a rota devolve 404). O último estado da regra vira uma
   *  versão histórica (`changeReason: 'delete'`) na MESMA transação da remoção
   *  (atomicidade regra+versão). G1: como `AutomationVersion.automationId` é
   *  `onDelete: Cascade`, o histórico completo também é arquivado no AuditLog antes
   *  (`archiveHistoryBeforeDelete`), e falha nesse arquivo bloqueia a remoção (fail-closed)
   *  em vez de deixar o histórico sumir em silêncio. */
  async removeAutomation(
    organizationId: string,
    id: string,
    actor?: AutomationVersionActor,
  ): Promise<boolean> {
    const existing = await this.repository.findById?.(organizationId, id);
    if (!existing) return false;
    const who = actor ?? { userId: null, email: null };
    await automationVersioningService.archiveHistoryBeforeDelete(organizationId, existing, who);
    await this.repository.deleteWithVersion(organizationId, id, {
      snapshot: existing,
      editedByUserId: who.userId,
      editedByEmail: who.email,
      changeReason: 'delete',
    });
    return true;
  }

  /** Histórico de versões da regra (estado atual + edições anteriores com diff textual) — null
   *  quando o id não pertence a esta organização (a rota devolve 404). */
  async listVersions(
    organizationId: string,
    id: string,
  ): Promise<AutomationVersionTimeline | null> {
    const automation = await this.repository.findById?.(organizationId, id);
    if (!automation) return null;
    return automationVersioningService.buildTimeline(organizationId, automation);
  }

  /** Histórico operacional de execução da regra (sucesso/falha/duplicado/ciclo),
   *  tenant-scoped — null quando o id não pertence à organização (rota devolve 404). */
  async listExecutionHistory(organizationId: string, id: string, limit?: number) {
    const automation = await this.repository.findById?.(organizationId, id);
    if (!automation) return null;
    return automationHistoryService.list(organizationId, id, limit);
  }

  /** Simulação ("dry-run") da regra contra o dado atual da organização — ver
   *  `automation-dry-run.service.ts` para a metodologia. Null quando o id não pertence a esta
   *  organização (a rota devolve 404). */
  async dryRun(
    organizationId: string,
    id: string,
    options?: DryRunOptions,
  ): Promise<DryRunResult | null> {
    const automation = await this.repository.findById?.(organizationId, id);
    if (!automation) return null;
    return dryRunAutomation(organizationId, automation, options);
  }
}
