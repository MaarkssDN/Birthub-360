import { logger } from '../../lib/logger.js';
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
