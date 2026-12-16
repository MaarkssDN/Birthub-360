import { z } from 'zod';
import { BaseUseCases } from '../../../shared/application/BaseUseCases.js';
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
import type { Automation, AutomationRepository } from '../domain/Automation.js';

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

export const automationSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome à automação').max(120),
  enabled: z.boolean().optional(),
  trigger: z.enum(AUTOMATION_TRIGGERS),
  /** Igualdade simples (string) ou operador numérico (`{ gte: 3 }`); `{}` ou ausente = sem filtro. */
  conditions: z
    .record(z.string(), z.union([z.string(), conditionOperatorSchema]))
    .nullable()
    .optional(),
  action: z.enum(AUTOMATION_ACTIONS),
  actionConfig: z.record(z.string(), z.unknown()).default({}),
  /** Confirmação explícita de ativação (governança G2) — só vale no update que liga a regra. */
  confirmActivation: z.boolean().optional(),
});

export type AutomationInput = z.infer<typeof automationSchema>;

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
   * histórica `create` com o ator; se a trilha falhar, a regra recém-criada é removida
   * (compensação) e o erro sobe — nunca fica regra sem origem auditável.
   */
  async createAutomation(
    organizationId: string,
    input: AutomationInput,
    actor?: AutomationVersionActor,
  ) {
    const validated = automationSchema.parse(input);
    const created = await this.create(organizationId, { ...validated, enabled: false });
    try {
      await automationVersioningService.recordPriorState(
        organizationId,
        created.id,
        created,
        actor ?? { userId: null, email: null },
        'create',
      );
    } catch (err) {
      await this.delete(organizationId, created.id).catch(() => undefined);
      throw err;
    }
    return created;
  }

  /** Atualização parcial restrita ao tenant — mesmo contrato do AutomationService original: null
   *  quando o id não pertence a esta organização (a rota devolve 404). `actor` (quem está
   *  editando) alimenta o histórico de versões (Onda 42) — o estado ANTERIOR à edição vira uma
   *  versão histórica antes de ser sobrescrito. Se o registro de versão falhar, a edição
   *  aborta (fail-closed, governança G3). */
  async updateAutomation(
    organizationId: string,
    id: string,
    input: Partial<AutomationInput>,
    actor?: AutomationVersionActor,
  ) {
    const existing = await this.repository.findById?.(organizationId, id);
    if (!existing) return null;
    const { confirmActivation, ...patch } = input;
    // Gate de ativação (governança G2): ligar regra desligada exige confirmação
    // explícita E dry-run executado no servidor sobre o estado que vai vigorar;
    // sem confirmação ou com dry-run falhando, nada é gravado.
    if (!existing.enabled && patch.enabled === true) {
      if (confirmActivation !== true) {
        throw new Error(
          'Ativação exige confirmação explícita (confirmActivation) após revisar o dry-run',
        );
      }
      await dryRunAutomation(organizationId, { ...existing, ...patch, enabled: true });
    }
    await automationVersioningService.recordPriorState(
      organizationId,
      id,
      existing,
      actor ?? { userId: null, email: null },
      'update',
    );
    return this.update(organizationId, id, patch);
  }

  /** Remoção restrita ao tenant — mesmo contrato do AutomationService original: false quando o id
   *  não pertence a esta organização (a rota devolve 404). O último estado da regra vira uma
   *  versão histórica (`changeReason: 'delete'`) antes de ser removida, para o histórico não
   *  desaparecer junto com a automação. */
  async removeAutomation(
    organizationId: string,
    id: string,
    actor?: AutomationVersionActor,
  ): Promise<boolean> {
    const existing = await this.repository.findById?.(organizationId, id);
    if (!existing) return false;
    await automationVersioningService.recordPriorState(
      organizationId,
      id,
      existing,
      actor ?? { userId: null, email: null },
      'delete',
    );
    await this.delete(organizationId, id);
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
