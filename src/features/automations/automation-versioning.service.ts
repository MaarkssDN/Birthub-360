import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { sanitizeAuditPayload } from '../../lib/security/auditSanitizer.js';
import type { Automation } from './domain/Automation.js';
import {
  type AutomationDiffLine,
  type AutomationVersionChangeReason,
  type AutomationVersionRecord,
  type AutomationVersionSnapshot,
  type AutomationVersionStore,
  diffAutomationSnapshots,
} from './domain/AutomationVersion.js';
import { PrismaAutomationVersionStore } from './infra/PrismaAutomationVersionStore.js';

/**
 * Único ponto de composição desta feature — implementação real (Postgres), ver
 * `PrismaAutomationVersionStore`. `InMemoryAutomationVersionStore` continua existindo para os
 * testes unitários deste módulo (não sobrevive a reinício de processo, nunca usada em produção).
 */
const store: AutomationVersionStore = new PrismaAutomationVersionStore();

export interface AutomationVersionActor {
  userId: string | null;
  email: string | null;
}

function snapshotFrom(automation: AutomationVersionSnapshot): AutomationVersionSnapshot {
  return {
    name: automation.name,
    enabled: automation.enabled,
    trigger: automation.trigger,
    conditions: automation.conditions,
    action: automation.action,
    actionConfig: automation.actionConfig,
  };
}

/** Uma entrada do histórico já pronta para a UI: o estado que a regra TINHA, quem/quando trocou
 *  por outra coisa, e o diff textual até o estado que a substituiu (a próxima entrada mais
 *  recente, ou o estado atual da automação quando esta é a edição mais recente). */
export interface AutomationVersionTimelineEntry {
  id: string;
  editedAt: string;
  editedByUserId: string | null;
  editedByEmail: string | null;
  changeReason: AutomationVersionChangeReason;
  snapshot: AutomationVersionSnapshot;
  /** O que mudou desta versão para a versão seguinte (mais recente). */
  diffToNext: AutomationDiffLine[];
}

export interface AutomationVersionTimeline {
  automationId: string;
  current: AutomationVersionSnapshot;
  currentUpdatedAt: string;
  /** Mais recente primeiro. Vazio quando a regra nunca foi editada desde a criação. */
  history: AutomationVersionTimelineEntry[];
}

export const automationVersioningService = {
  /**
   * Registra um estado da automação como versão histórica (criação, estado anterior à edição
   * ou estado final antes da remoção). FAIL-CLOSED: se a gravação falhar, lança e a operação
   * chamadora aborta — editar/remover sem trilha de auditoria é pior do que falhar a operação
   * e deixar o usuário tentar de novo (governança G3).
   */
  async recordPriorState(
    organizationId: string,
    automationId: string,
    priorState: AutomationVersionSnapshot,
    actor: AutomationVersionActor,
    changeReason: AutomationVersionChangeReason,
  ): Promise<void> {
    try {
      await store.record({
        organizationId,
        automationId,
        editedByUserId: actor.userId,
        editedByEmail: actor.email,
        changeReason,
        ...snapshotFrom(priorState),
      });
    } catch (err: any) {
      logger.error(
        { err, automationId, organizationId, changeReason },
        'Falha ao registrar versão da automação; operação abortada (fail-closed).',
      );
      throw err;
    }
  },

  /**
   * G1: `AutomationVersion.automationId` é `onDelete: Cascade` (schema.prisma) — o delete
   * físico da regra apaga TODO o histórico de versões junto, inclusive a versão 'delete'
   * gravada segundos antes. A correção definitiva é schema/migration (Pietro 11/Vera 12:
   * trocar a FK para `onDelete: SetNull` com `automationId` opcional, ou soft-delete com
   * `deletedAt` em Automation). Até lá, esta guarda de código arquiva o histórico completo
   * + estado final no `AuditLog` (sem FK para Automation, mesmo padrão de
   * `automation-history.service.ts`) ANTES do delete. Diferente de `recordPriorState`,
   * LANÇA em falha: quem chama não pode deletar sem o arquivo gravado (fail-closed),
   * senão o histórico some em silêncio — exatamente o defeito G1.
   */
  async archiveHistoryBeforeDelete(
    organizationId: string,
    automation: Automation,
    actor: AutomationVersionActor,
  ): Promise<void> {
    const history = await store.listByAutomation(organizationId, automation.id);
    const MAX_ARCHIVED_VERSIONS = 200;
    const details = {
      version: 1,
      automationId: automation.id,
      organizationId,
      deletedByUserId: actor.userId,
      deletedByEmail: actor.email,
      finalState: {
        ...snapshotFrom(automation),
        runCount: automation.runCount,
        lastRunAt: automation.lastRunAt?.toISOString() ?? null,
        createdAt: automation.createdAt.toISOString(),
        updatedAt: automation.updatedAt.toISOString(),
      },
      historyTotal: history.length,
      historyTruncated: history.length > MAX_ARCHIVED_VERSIONS,
      history: history.slice(0, MAX_ARCHIVED_VERSIONS).map((record) => ({
        id: record.id,
        editedAt: record.createdAt.toISOString(),
        editedByUserId: record.editedByUserId,
        editedByEmail: record.editedByEmail,
        changeReason: record.changeReason,
        ...snapshotFrom(record),
      })),
    };
    await prisma.auditLog.create({
      data: {
        action: 'AUTOMATION_DELETED_HISTORY_ARCHIVE',
        entity: 'Automation',
        entityId: automation.id,
        tenantId: organizationId,
        actorId: actor.userId,
        details: JSON.stringify(sanitizeAuditPayload(details)),
      },
    });
  },

  /** Monta a linha do tempo completa (estado atual + histórico com diffs) para a tela. */
  async buildTimeline(
    organizationId: string,
    automation: Automation,
  ): Promise<AutomationVersionTimeline> {
    const history = await store.listByAutomation(organizationId, automation.id);
    // `listByAutomation` já devolve mais recente primeiro; a versão em `history[0]` é o estado
    // que existia imediatamente antes da automação virar o que é hoje (`current`).
    const entries: AutomationVersionTimelineEntry[] = history.map(
      (record: AutomationVersionRecord, index: number) => {
        const next = index === 0 ? automation : history[index - 1];
        return {
          id: record.id,
          editedAt: record.createdAt.toISOString(),
          editedByUserId: record.editedByUserId,
          editedByEmail: record.editedByEmail,
          changeReason: record.changeReason,
          snapshot: snapshotFrom(record),
          diffToNext: diffAutomationSnapshots(snapshotFrom(record), snapshotFrom(next)),
        };
      },
    );

    return {
      automationId: automation.id,
      current: snapshotFrom(automation),
      currentUpdatedAt: automation.updatedAt.toISOString(),
      history: entries,
    };
  },
};
