import { ActivityError } from './activityError.js';

/**
 * Filtro da listagem vindo de cópia (PDF/planilha/página): caractere
 * invisível (zero-width/BOM/hífen suave) sobrevive ao `trim()` e largura
 * total não casa com o rótulo/id gravado — `status=Pendente\u200b` e
 * `type=Ｅ-ｍａｉｌ` viravam 400 falso, `leadId` fullwidth/invisível
 * nunca casava (recorte vazio silencioso) e filtro só-invisível passava
 * como valor. NFKC dobra fullwidth/NBSP para ASCII e os invisíveis são
 * removidos antes do trim; só-invisível vira vazio e quem chama rejeita
 * (presente exige não-branco). Acento real é preservado: o rótulo
 * continua exigindo a grafia do enum.
 */
export function cleanActivityListFilter(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .trim();
}

/**
 * Id da própria atividade vindo de cópia (PDF/planilha/página ou chamador
 * interno/IA): largura total/invisível nunca casava o registro limpo e
 * update/delete/snooze viravam 404 falso; só-invisível ia ao banco como
 * se fosse valor (FIX-AGENDA-37; leadId/filtros nas FIX-AGENDA-33/34).
 * Mesma limpeza dos filtros; só-invisível é 400 sem consultar.
 */
export function cleanActivityId(id: string): string {
  const cleaned = cleanActivityListFilter(id) ?? '';
  if (!cleaned) throw new ActivityError('id de atividade inválido.', 400);
  return cleaned;
}

/**
 * Tenant (`organizationId`) de cópia (PDF/planilha/página ou chamador
 * interno/IA): largura total/invisível nunca casava o tenant limpo —
 * lista/lembretes/iCal vazios em silêncio e update/snooze 404 falso,
 * como se a agenda estivesse vazia; só-invisível ia ao banco como tenant
 * presente (FIX-AGENDA-45; id/filtros nas FIX-AGENDA-33/34/37). Mesma
 * limpeza dos filtros; só-invisível é 400 sem consultar.
 */
export function cleanActivityOrganizationId(organizationId: string): string {
  const cleaned = cleanActivityListFilter(organizationId) ?? '';
  if (!cleaned) throw new ActivityError('organização inválida.', 400);
  return cleaned;
}

/**
 * `status` legado/importado com artefato de cópia (fullwidth/invisível)
 * é o status real: comparado cru, pendente virava 409 no snooze, sumia
 * de lembretes/vencida, cancelada entrava no iCal e concluída exportava
 * TENTATIVE (FIX-AGENDA-41; escrita já limpa nas FIX-AGENDA-34/35).
 * Mesma limpeza dos filtros; acento real preservado.
 */
export function cleanActivityStatus(status: string): string {
  return cleanActivityListFilter(status) ?? '';
}

/**
 * Chave de comparação da lista na tela (FIX-AGENDA-43): owner/tipo/
 * observações legados e o termo digitado/colado com artefato de cópia
 * (fullwidth/invisível) são o valor real — comparados crus, concluída/
 * cancelada apareciam como pendente, o toggle concluía de novo em vez
 * de reabrir, tipo perdia ícone/cor e "minhas"/busca não casavam.
 * Mesma limpeza dos filtros + minúsculas; só-invisível vale como
 * ausente (chave vazia), acento real preservado.
 */
export function activityListSearchKey(value: string | null | undefined): string {
  return (cleanActivityListFilter(value ?? undefined) ?? '').toLowerCase();
}

export interface ActivityListFilterFields {
  owner?: string | null;
  type?: string | null;
  observations?: string | null;
}

/** Filtro local da lista ("minhas" + busca) sobre a forma limpa. */
export function matchesActivityListFilter(
  activity: ActivityListFilterFields,
  options: { mineOnly: boolean; currentUserName?: string | null; searchTerm: string },
): boolean {
  const mineKey = activityListSearchKey(options.currentUserName);
  if (options.mineOnly && mineKey && activityListSearchKey(activity.owner) !== mineKey) {
    return false;
  }
  const q = activityListSearchKey(options.searchTerm);
  if (!q) return true;
  return (
    activityListSearchKey(activity.owner).includes(q) ||
    activityListSearchKey(activity.type).includes(q) ||
    activityListSearchKey(activity.observations).includes(q)
  );
}
