import { LEAD_STATUS } from '../../../lib/zod.js';
import { cleanKanbanLeadCopyText } from './kanbanLeadCopy.js';

/**
 * FIX-PIPELINES-53: o drawer do lead comparava/exibia cru o snapshot recebido —
 * status legado/importado em variante não casava nenhuma opção do select de etapa
 * (caía em branco e a celebração de ganho não disparava), dono em variante (id ou
 * nome legado) não casava a lista de responsáveis, nome/temperatura só-invisíveis
 * venciam o fallback e tipo de timeline em variante saía cru. Identidade, rótulo e
 * domínio casam a forma limpa (NFKC dobra fullwidth/NBSP, zero-width/BOM/hífen
 * suave removidos); só-invisível vale como ausente.
 */
export const cleanLeadDrawerCopyText = cleanKanbanLeadCopyText;

export function cleanLeadDrawerStatus(status: string | null | undefined): string {
  const clean = cleanLeadDrawerCopyText(status);
  return (LEAD_STATUS as readonly string[]).includes(clean) ? clean : '';
}

export function isWonLeadStatus(status: string | null | undefined): boolean {
  const clean = cleanLeadDrawerCopyText(status).toLowerCase();
  return clean.includes('ganho') || clean.includes('convert');
}

export function leadDrawerDisplayName(...candidates: (string | null | undefined)[]): string {
  for (const candidate of candidates) {
    const clean = cleanLeadDrawerCopyText(candidate);
    if (clean) return clean;
  }
  return '';
}

export function leadDrawerTemperature(temperature: string | null | undefined): string | null {
  return cleanLeadDrawerCopyText(temperature) || null;
}

export function resolveLeadDrawerOwnerValue(
  owners: readonly { id: string; name: string }[],
  owner: string | null | undefined,
): string {
  const clean = cleanLeadDrawerCopyText(owner);
  if (!clean) return '';
  const match = owners.find(
    (o) => cleanLeadDrawerCopyText(o.id) === clean || cleanLeadDrawerCopyText(o.name) === clean,
  );
  // Sem casamento na lista, preserva a forma limpa como valor (como antes, o select
  // mostra em branco mas nada é inventado nem apagado).
  return match ? match.id : clean;
}

const TIMELINE_TYPE_LABELS: Record<string, string> = {
  creation: 'Lead criado',
  edition: 'Dados atualizados',
  movement: 'Mudança de etapa',
  activity: 'Atividade registrada',
  comment: 'Comentário',
  generic: 'Evento',
};

const TIMELINE_ITEM_TYPE: Record<string, 'status_change' | 'note'> = {
  movement: 'status_change',
  comment: 'note',
};

export function leadDrawerTimelineLabel(type: string | null | undefined): {
  title: string;
  type: 'status_change' | 'note' | undefined;
} {
  const clean = cleanLeadDrawerCopyText(type);
  return {
    title: TIMELINE_TYPE_LABELS[clean] ?? (clean || 'Evento'),
    type: TIMELINE_ITEM_TYPE[clean],
  };
}
