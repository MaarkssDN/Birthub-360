/**
 * N66 — Onboarding interativo com checklist de ativação (37 Suri, Squad 30).
 *
 * Contrato de experiência: frente 11 §6.8. Regras que este módulo garante:
 * - Item só marca como feito com EVIDÊNCIA do sistema (data/hora do fato),
 *   nunca por clique de "já fiz" — diferente do FirstStepsChecklist manual.
 * - Progresso "X de 6", um único próximo passo em destaque, cada item aberto
 *   leva direto à tela que resolve (path) ou explica por que está bloqueado.
 * - Checklist some quando completo ou dispensado, mas REAPARECE se a conexão
 *   com o CRM cair depois (relatório antigo nunca finge estar atualizado).
 * - Sem número inventado: tempo restante é estimativa declarada por item.
 *
 * Este módulo é puro (sem React, sem rede, sem storage): quem monta a tela
 * busca as evidências no backend e passa aqui. Nenhum segredo entra aqui.
 */

export type ActivationItemId =
  | 'fonte-conectada'
  | 'mapeamento-conferido'
  | 'primeiro-relatorio'
  | 'atualizacao-automatica'
  | 'equipe-convidada'
  | 'relatorio-agendado';

export type ActivationItemStatus = 'done' | 'next' | 'pending' | 'blocked' | 'not-applicable';

/** Evidências vindas do sistema. Ausente/null = fato ainda não aconteceu. */
export interface ActivationEvidence {
  /** CRM conectado e salvo (ISO). */
  crmConnectedAt?: string | null;
  /** Alternativa sem CRM: planilha importada (ISO). */
  spreadsheetImportedAt?: string | null;
  /** Etapas e campos (de-para) conferidos pela pessoa (ISO). */
  mappingConfirmedAt?: string | null;
  /** Primeiro relatório aberto COM dado real — exemplo não conta (ISO). */
  firstReportOpenedAt?: string | null;
  /** Atualização automática confirmada: webhook ou sincronização programada. */
  autoUpdateActiveAt?: string | null;
  autoUpdateKind?: 'webhook' | 'scheduled' | null;
  /** Pelo menos mais uma pessoa da equipe convidada (ISO). */
  teamInvitedAt?: string | null;
  /** Envio semanal agendado OU relatório compartilhado uma vez (ISO). */
  reportScheduledOrSharedAt?: string | null;
  /** Conexão caiu depois de ativa (chave revogada, permissão retirada). */
  connectionDroppedAt?: string | null;
}

export interface ActivationItem {
  id: ActivationItemId;
  title: string;
  description: string;
  actionLabel: string;
  /** Tela que resolve o item. Navegação é do dono das rotas (31 Noa). */
  path: string;
  status: ActivationItemStatus;
  /** Quando o fato aconteceu (só em item done, vindo da evidência). */
  completedAt: string | null;
  /** Por que ainda não dá para fazer (só em item blocked), em pt-BR claro. */
  blockedReason: string | null;
  /** Estimativa honesta em minutos para concluir o item. */
  estimatedMinutes: number;
}

export interface ActivationChecklist {
  items: ActivationItem[];
  completedCount: number;
  /** Total sem itens não aplicáveis (ex.: atualização automática via planilha). */
  totalCount: number;
  progressPercent: number;
  /** Único próximo passo recomendado, ou null se completo. */
  nextItem: ActivationItem | null;
  isComplete: boolean;
  /** A conexão caiu e precisa reconectar (item 1 reaberto). */
  needsReconnect: boolean;
  estimatedMinutesRemaining: number;
}

function later(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a) return false;
  if (!b) return true;
  return Date.parse(a) > Date.parse(b);
}

export function deriveActivationChecklist(evidence: ActivationEvidence): ActivationChecklist {
  const needsReconnect = later(evidence.connectionDroppedAt, evidence.crmConnectedAt);
  const sourceConnectedAt = needsReconnect
    ? null
    : (evidence.crmConnectedAt ?? evidence.spreadsheetImportedAt ?? null);
  const viaSpreadsheet = !evidence.crmConnectedAt && Boolean(evidence.spreadsheetImportedAt);
  const hasSource = Boolean(sourceConnectedAt);

  const specs: Array<{
    id: ActivationItemId;
    title: string;
    description: string;
    actionLabel: string;
    path: string;
    completedAt: string | null;
    blockedReason: string | null;
    notApplicable?: boolean;
    estimatedMinutes: number;
  }> = [
    {
      id: 'fonte-conectada',
      title: needsReconnect ? 'Reconectar seu CRM' : 'Conectar seu CRM',
      description: needsReconnect
        ? 'A conexão foi desligada lá no seu CRM. Seus relatórios continuam aqui, com os dados até a queda — reconecte para voltar a atualizar.'
        : 'Ligue o sistema onde sua equipe registra clientes e oportunidades (ou envie uma planilha).',
      actionLabel: needsReconnect ? 'Reconectar agora' : 'Conectar agora',
      path: '/app/integrations',
      completedAt: sourceConnectedAt,
      blockedReason: null,
      estimatedMinutes: 5,
    },
    {
      id: 'mapeamento-conferido',
      title: 'Conferir etapas e campos',
      description:
        'Confira como as etapas do seu funil e os campos de valor e responsável viram o relatório.',
      actionLabel: 'Conferir agora',
      path: '/app/integrations',
      completedAt: hasSource ? (evidence.mappingConfirmedAt ?? null) : null,
      blockedReason: hasSource ? null : 'Conecte seu CRM primeiro — é dele que vêm as etapas.',
      estimatedMinutes: 3,
    },
    {
      id: 'primeiro-relatorio',
      title: 'Abrir seu primeiro relatório',
      description: 'Veja seu funil, a previsão de fechamento e o desempenho da equipe com seus dados.',
      actionLabel: 'Ver relatório',
      path: '/app/reports',
      completedAt: hasSource ? (evidence.firstReportOpenedAt ?? null) : null,
      blockedReason: hasSource ? null : 'O relatório nasce depois que seus dados chegarem.',
      estimatedMinutes: 2,
    },
    {
      id: 'atualizacao-automatica',
      title:
        evidence.autoUpdateKind === 'scheduled'
          ? 'Sincronização programada ativa'
          : 'Atualização automática ativa',
      description:
        'Seu relatório se atualiza sozinho quando algo muda no CRM, sem você precisar importar de novo.',
      actionLabel: 'Ativar atualização',
      path: '/app/integrations',
      completedAt: hasSource && !viaSpreadsheet ? (evidence.autoUpdateActiveAt ?? null) : null,
      blockedReason: hasSource ? null : 'Depende da conexão com o CRM.',
      // Via planilha a atualização é manual por natureza: não cobrar o item.
      notApplicable: viaSpreadsheet,
      estimatedMinutes: 2,
    },
    {
      id: 'equipe-convidada',
      title: 'Convidar sua equipe',
      description: 'Traga pelo menos mais uma pessoa para enxergar o mesmo funil que você.',
      actionLabel: 'Convidar pessoa',
      path: '/app/team',
      completedAt: evidence.teamInvitedAt ?? null,
      blockedReason: null,
      estimatedMinutes: 2,
    },
    {
      id: 'relatorio-agendado',
      title: 'Agendar o envio do relatório',
      description: 'Receba o resumo de receita e funil toda semana, sem precisar pedir.',
      actionLabel: 'Agendar envio',
      path: '/app/reports',
      completedAt: evidence.reportScheduledOrSharedAt ?? null,
      blockedReason: hasSource ? null : 'Agende depois de ver o primeiro relatório.',
      estimatedMinutes: 1,
    },
  ];

  let nextAssigned = false;
  const items: ActivationItem[] = specs.map((spec) => {
    let status: ActivationItemStatus;
    if (spec.notApplicable) status = 'not-applicable';
    else if (spec.completedAt) status = 'done';
    else if (spec.blockedReason) status = 'blocked';
    else if (!nextAssigned) {
      status = 'next';
      nextAssigned = true;
    } else status = 'pending';
    return { ...spec, status, completedAt: spec.completedAt ?? null };
  });

  const applicable = items.filter((item) => item.status !== 'not-applicable');
  const completedCount = applicable.filter((item) => item.status === 'done').length;
  const totalCount = applicable.length;
  const nextItem = items.find((item) => item.status === 'next') ?? null;

  return {
    items,
    completedCount,
    totalCount,
    progressPercent: totalCount === 0 ? 100 : Math.round((completedCount / totalCount) * 100),
    nextItem,
    isComplete: totalCount > 0 && completedCount === totalCount,
    needsReconnect,
    estimatedMinutesRemaining: applicable
      .filter((item) => item.status !== 'done')
      .reduce((sum, item) => sum + item.estimatedMinutes, 0),
  };
}

/**
 * O checklist deve aparecer? Some quando completo ou dispensado pela pessoa,
 * mas reaparece se a conexão cair DEPOIS da dispensa/conclusão (frente 11 §6.8).
 */
export function shouldShowActivationChecklist(
  checklist: ActivationChecklist,
  dismissedAt: string | null | undefined,
  evidence: ActivationEvidence,
): boolean {
  if (checklist.needsReconnect && later(evidence.connectionDroppedAt, dismissedAt)) return true;
  if (checklist.isComplete) return false;
  if (dismissedAt) return false;
  return true;
}

/** Frase de retomada (frente 11 §6.9): onde parou e quanto falta, sem chute. */
export function resumeMessage(checklist: ActivationChecklist): string | null {
  if (checklist.isComplete || !checklist.nextItem) return null;
  const minutes = checklist.estimatedMinutesRemaining;
  return `Falta pouco para deixar tudo pronto: ${checklist.completedCount} de ${checklist.totalCount}. Próximo passo: ${checklist.nextItem.title.toLowerCase()} — cerca de ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} no total.`;
}
