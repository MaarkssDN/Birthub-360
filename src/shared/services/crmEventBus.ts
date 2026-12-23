import { logger } from '../../lib/logger.js';

export interface CrmLeadStageChangedEvent {
  organizationId: string;
  leadId: string;
  stageId?: string;
  funnel?: string;
  data: Record<string, unknown>;
}

export type CrmLeadStageChangedListener = (event: CrmLeadStageChangedEvent) => Promise<void> | void;

const listeners: CrmLeadStageChangedListener[] = [];

/**
 * FIX-PIPELINES-62: publicador direto (importação/IA) pode trazer
 * org/lead/stage/funil em variante de cópia (fullwidth/zero-width) — cru
 * disparava automação para tenant/lead fantasma e só-invisível passava como
 * presente. NFKC dobra fullwidth/NBSP e zero-width/BOM/hífen suave saem;
 * só-invisível vale ausente.
 */
function cleanCopyId(value: string | undefined): string {
  return (value ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

/**
 * Registra um ouvinte para transições de estágio/conversões no CRM.
 * Chamado principalmente pelo composition root (`src/shared/di/setup.ts`).
 */
export function subscribeToCrmStageChanges(listener: CrmLeadStageChangedListener): () => void {
  listeners.push(listener);
  return () => {
    const idx = listeners.indexOf(listener);
    if (idx !== -1) {
      listeners.splice(idx, 1);
    }
  };
}

/**
 * Publica um evento de alteração de estágio/status do CRM de forma desacoplada.
 */
export async function publishCrmStageChange(event: CrmLeadStageChangedEvent): Promise<void> {
  const organizationId = cleanCopyId(event.organizationId);
  const leadId = cleanCopyId(event.leadId);
  // Sem tenant/lead real não há automação a disparar — fail-closed, sem inventar id.
  if (!organizationId || !leadId) return;
  const stageId = cleanCopyId(event.stageId);
  const funnel = cleanCopyId(event.funnel);
  const cleanEvent: CrmLeadStageChangedEvent = {
    organizationId,
    leadId,
    ...(stageId ? { stageId } : {}),
    ...(funnel ? { funnel } : {}),
    data: event.data,
  };
  for (const listener of listeners) {
    try {
      await listener(cleanEvent);
    } catch (err) {
      logger.error(
        { err, event: cleanEvent },
        'Erro ao executar listener de transição de etapa do CRM',
      );
    }
  }
}
