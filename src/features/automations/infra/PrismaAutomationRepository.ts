import type { Prisma } from '@prisma/client';
import {
  fromPrismaAutomationAction,
  fromPrismaAutomationTrigger,
  toPrismaAutomationAction,
  toPrismaAutomationTrigger,
} from '../../../lib/enumMap.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import {
  type Automation,
  type AutomationRepository,
  type AutomationUpdateOptions,
  AutomationUpdateConflictError,
  type AutomationVersionMutation,
} from '../domain/Automation.js';
import type { AutomationVersionSnapshot } from '../domain/AutomationVersion.js';
import { PrismaAutomationVersionStore } from './PrismaAutomationVersionStore.js';

type AutomationClient = Pick<typeof prisma, 'automation' | 'automationVersion'>;

const versionStore = new PrismaAutomationVersionStore();

/** JSON com chaves ordenadas — conditions/actionConfig comparam por valor, não por ordem. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`);
  return `{${entries.join(',')}}`;
}

/** Mesmo estado de regra validado (telemetria lastRunAt/runCount fora, de propósito). */
function sameRuleState(a: AutomationVersionSnapshot, b: AutomationVersionSnapshot): boolean {
  return (
    a.name === b.name &&
    a.enabled === b.enabled &&
    a.trigger === b.trigger &&
    a.action === b.action &&
    stableStringify(a.conditions ?? null) === stableStringify(b.conditions ?? null) &&
    stableStringify(a.actionConfig ?? {}) === stableStringify(b.actionConfig ?? {})
  );
}

function snapshotOf(automation: Automation): AutomationVersionSnapshot {
  return {
    name: automation.name,
    enabled: automation.enabled,
    trigger: automation.trigger,
    conditions: automation.conditions,
    action: automation.action,
    actionConfig: automation.actionConfig,
  };
}

/**
 * schema.prisma usa identificadores de enum (ex: Lead_Criado) com @map para o texto exibido na UI
 * (ex: "Lead criado") — mas o Prisma Client só aceita o identificador na API JS, nunca o valor
 * mapeado (confirmado contra o client gerado: `AutomationTrigger.Lead_Criado === "Lead_Criado"`).
 * Passar o texto humano direto (como o service original fazia via `as never`) sempre falhava em
 * runtime com "Invalid value for argument trigger" — bug real, corrigido aqui na migração.
 */
function serializeAutomation<T extends { trigger: string; action: string }>(
  automation: T,
): unknown {
  return {
    ...automation,
    trigger: fromPrismaAutomationTrigger(automation.trigger),
    action: fromPrismaAutomationAction(automation.action),
  };
}

export class PrismaAutomationRepository implements AutomationRepository {
  async findAllWithFilters(organizationId: string): Promise<{ data: Automation[]; meta: unknown }> {
    // Sem paginação/filtro de texto hoje (lista sempre foi curta o bastante pra caber numa
    // página só) — mantido idêntico ao AutomationService original, só movido de lugar.
    const data = await prisma.automation.findMany({
      where: { organizationId },
      orderBy: [{ enabled: 'desc' }, { createdAt: 'desc' }],
    });
    const serialized = data.map(serializeAutomation) as unknown as Automation[];
    return {
      data: serialized,
      meta: { total: serialized.length, page: 1, limit: serialized.length, totalPages: 1 },
    };
  }

  async findById(organizationId: string, id: string): Promise<Automation | null> {
    const automation = await prisma.automation.findFirst({ where: { id, organizationId } });
    return automation ? (serializeAutomation(automation) as Automation) : null;
  }

  async create(organizationId: string, data: Partial<Automation>): Promise<Automation> {
    return this.createWithClient(prisma, organizationId, data);
  }

  private async createWithClient(
    client: AutomationClient,
    organizationId: string,
    data: Partial<Automation>,
  ): Promise<Automation> {
    // `data` é `Partial<Automation>` no tipo da interface (compartilhada com `update`), mas o
    // único chamador real (AutomationUseCases.createAutomation) já validou name/trigger/action
    // como obrigatórios via `automationSchema.parse` antes de chegar aqui — os `!` abaixo refletem
    // essa garantia de contrato, não uma suposição sem verificação.
    const created = await client.automation.create({
      data: {
        organizationId,
        // biome-ignore lint/style/noNonNullAssertion: validado por automationSchema.parse, ver comentário acima
        name: data.name!,
        // Governança G2: regra nasce desligada; ativar é ato explícito posterior.
        // Força no repositório (não só no use case): o schema ainda tem
        // @default(true) — troca do default é do dono do schema/migração.
        enabled: false,
        // biome-ignore lint/style/noNonNullAssertion: validado por automationSchema.parse, ver comentário acima
        trigger: toPrismaAutomationTrigger(data.trigger!) as never,
        conditions: (data.conditions ?? undefined) as Prisma.InputJsonValue | undefined,
        // biome-ignore lint/style/noNonNullAssertion: validado por automationSchema.parse, ver comentário acima
        action: toPrismaAutomationAction(data.action!) as never,
        actionConfig: (data.actionConfig ?? {}) as Prisma.InputJsonValue,
      },
    });
    return serializeAutomation(created) as Automation;
  }

  async update(
    organizationId: string,
    id: string,
    data: Partial<Automation>,
    options?: AutomationUpdateOptions,
  ): Promise<Automation> {
    return this.updateWithClient(prisma, organizationId, id, data, options);
  }

  private async updateWithClient(
    client: AutomationClient,
    organizationId: string,
    id: string,
    data: Partial<Automation>,
    options?: AutomationUpdateOptions,
  ): Promise<Automation> {
    const existing = await client.automation.findFirst({ where: { id, organizationId } });
    if (!existing) throw new Error('Automation not found');

    // Escrita atômica tenant-scoped (governança G6) + guarda otimista: o filtro
    // {id, organizationId, updatedAt?} vai na própria escrita, sem janela TOCTOU
    // entre conferir e gravar só por id e sem sobrescrever edição concorrente.
    const { count } = await client.automation.updateMany({
      where: {
        id,
        organizationId,
        ...(options?.expectedUpdatedAt ? { updatedAt: options.expectedUpdatedAt } : {}),
      },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
        ...(data.trigger !== undefined
          ? { trigger: toPrismaAutomationTrigger(data.trigger) as never }
          : {}),
        ...(data.conditions !== undefined
          ? { conditions: (data.conditions ?? undefined) as Prisma.InputJsonValue | undefined }
          : {}),
        ...(data.action !== undefined
          ? { action: toPrismaAutomationAction(data.action) as never }
          : {}),
        ...(data.actionConfig !== undefined
          ? { actionConfig: data.actionConfig as Prisma.InputJsonValue }
          : {}),
      },
    });
    if (count === 0) {
      if (options?.expectedUpdatedAt) {
        const current = await client.automation.findFirst({ where: { id, organizationId } });
        if (current) throw new AutomationUpdateConflictError();
      }
      throw new Error('Automation not found');
    }
    const updated = await client.automation.findFirst({ where: { id, organizationId } });
    if (!updated) throw new Error('Automation not found');
    return serializeAutomation(updated) as Automation;
  }

  async delete(organizationId: string, id: string): Promise<Automation> {
    return this.deleteWithClient(prisma, organizationId, id);
  }

  private async deleteWithClient(
    client: AutomationClient,
    organizationId: string,
    id: string,
  ): Promise<Automation> {
    const existing = await client.automation.findFirst({ where: { id, organizationId } });
    if (!existing) throw new Error('Automation not found');
    const { count } = await client.automation.deleteMany({ where: { id, organizationId } });
    if (count === 0) throw new Error('Automation not found');
    return serializeAutomation(existing) as Automation;
  }

  /**
   * Atomicidade regra+versão: mutação e snapshot histórico na MESMA transação
   * (`runInTransaction`, tenant/RLS fail-closed). Falha em qualquer etapa faz rollback
   * das duas — nunca regra alterada sem versão nem versão espúria sem mutação.
   */
  async createWithVersion(
    organizationId: string,
    data: Partial<Automation>,
    version: AutomationVersionMutation,
  ): Promise<Automation> {
    return runInTransaction(
      async (tx) => {
        const created = await this.createWithClient(tx, organizationId, data);
        await versionStore.record(
          {
            automationId: created.id,
            organizationId,
            editedByUserId: version.editedByUserId,
            editedByEmail: version.editedByEmail,
            changeReason: version.changeReason,
            ...(version.snapshot ?? snapshotOf(created)),
          },
          tx,
        );
        return created;
      },
      { organizationId },
    );
  }

  async updateWithVersion(
    organizationId: string,
    id: string,
    data: Partial<Automation>,
    options: AutomationUpdateOptions | undefined,
    version: AutomationVersionMutation,
  ): Promise<Automation> {
    return runInTransaction(
      async (tx) => {
        if (options?.expectedState) {
          // Lock curto da linha tenant-scoped + recomparação do estado validado
          // (gate de ativação pós-dry-run): o dry-run rodou fora da transação;
          // aqui só comparar + update + versão seguram a linha. Writer
          // concorrente ou já commitou antes do lock (estado pós-lock diverge
          // → 409, mesmo preservando updatedAt) ou espera o commit desta tx.
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM "Automation"
            WHERE id = ${id} AND "organizationId" = ${organizationId}
            FOR UPDATE
          `;
          if (locked.length === 0) throw new Error('Automation not found');
          const currentRow = await tx.automation.findFirst({ where: { id, organizationId } });
          if (!currentRow) throw new Error('Automation not found');
          const current = serializeAutomation(currentRow) as Automation;
          if (
            (options.expectedUpdatedAt &&
              current.updatedAt.getTime() !== options.expectedUpdatedAt.getTime()) ||
            !sameRuleState(options.expectedState, snapshotOf(current))
          ) {
            throw new AutomationUpdateConflictError();
          }
        }
        // Update guardado primeiro: conflito 409 aborta antes de gravar versão;
        // se a versão falhar depois, o rollback desfaz o update.
        const updated = await this.updateWithClient(tx, organizationId, id, data, options);
        if (!version.snapshot) throw new Error('Automation version snapshot is required');
        await versionStore.record(
          {
            automationId: id,
            organizationId,
            editedByUserId: version.editedByUserId,
            editedByEmail: version.editedByEmail,
            changeReason: version.changeReason,
            ...version.snapshot,
          },
          tx,
        );
        return updated;
      },
      { organizationId },
    );
  }

  async deleteWithVersion(
    organizationId: string,
    id: string,
    version: AutomationVersionMutation,
  ): Promise<Automation> {
    return runInTransaction(
      async (tx) => {
        if (!version.snapshot) throw new Error('Automation version snapshot is required');
        // Versão antes do delete (FK exige a regra viva); se o delete falhar, rollback
        // desfaz a versão. Nota G1 (fora de escopo): onDelete Cascade ainda apaga o
        // histórico junto com a regra — correção é schema/migration.
        await versionStore.record(
          {
            automationId: id,
            organizationId,
            editedByUserId: version.editedByUserId,
            editedByEmail: version.editedByEmail,
            changeReason: version.changeReason,
            ...version.snapshot,
          },
          tx,
        );
        return this.deleteWithClient(tx, organizationId, id);
      },
      { organizationId },
    );
  }
}
