import type { DailyPlanItemChannel } from '../../../../shared/contracts/dailyPlan.contract.js';

/**
 * Orientação tática e mapeamento de canal do Plano Diário — extraídos de dailyPlan.service.ts para
 * manter o serviço abaixo do limite de hotspot (1000 linhas, check:hotspots). Funções puras, sem I/O.
 */

export function deriveTacticalGuidance(
  channel: DailyPlanItemChannel,
  title: string,
  contactName?: string,
  companyName?: string,
): { recommendedAction: string; scriptOrPrompt?: string; suggestedHook?: string } {
  const target = contactName
    ? `${contactName}${companyName ? ` (${companyName})` : ''}`
    : companyName || 'decisor';

  switch (channel) {
    case 'CALL':
      return {
        recommendedAction: `Realizar ligação de qualificação/avanço com ${target}. Confirmar cenário de frota e dor principal.`,
        scriptOrPrompt: `Olá ${contactName || 'tudo bem'}! Aqui é da Birth Hub 360. Estou retornando nosso contato sobre a visibilidade e controle de frota da sua operação. Como estão as operações hoje?`,
        suggestedHook: 'Enfatizar redução de custos, rastreamento inteligente e suporte ágil 24/7.',
      };
    case 'WHATSAPP':
      return {
        recommendedAction: `Enviar mensagem personalizada de acompanhamento para ${target} pelo WhatsApp.`,
        scriptOrPrompt: `Olá ${contactName || 'tudo bem'}! Passando para checar se você conseguiu ver a apresentação que conversamos. Tem 5 minutos hoje para alinharmos?`,
        suggestedHook: 'Mensagem curta e com CTA direto para confirmação de horário.',
      };
    case 'MEETING':
      return {
        recommendedAction: `Reunião agendada com ${target}. Entrar no Meet 5 minutos antes e revisar histórico.`,
        scriptOrPrompt: `Apresentar caso prático do setor de transporte/logística, reforçando ROI e implementação rápida.`,
        suggestedHook: 'Travar próximos passos com data e responsável antes do fim da reunião.',
      };
    case 'EMAIL':
      return {
        recommendedAction: `Envio de proposta ou formalização de próximos passos para ${target}.`,
        scriptOrPrompt: `Prezado(a) ${contactName || ''}, conforme combinamos, segue o resumo dos pontos alinhados e nossa proposta customizada.`,
        suggestedHook: 'Anexar valores claros e link direto para agendamento de dúvidas.',
      };
    default:
      return {
        recommendedAction:
          contactName || companyName
            ? `Executar a tarefa "${title}" para ${target} e documentar o resultado nas observações para manter o histórico no Bitrix.`
            : `Executar a tarefa "${title}" e documentar o resultado nas observações para manter o histórico no Bitrix.`,
        scriptOrPrompt: 'Registrar evidência clara e atualizar status do lead.',
        suggestedHook: 'Concluir dentro do prazo para manter SLA operacional verde.',
      };
  }
}

/**
 * `TYPE_ID` de `crm.activity.list` (`crm.enum.activitytype`, método legado mas ainda documentado
 * e funcional — os valores do enum padrão do Bitrix24 não são customizáveis por portal, só é
 * possível registrar tipos adicionais acima de 6 via `crm.activity.type.add`):
 * 1 = Reunião, 2 = Ligação, 3 = Tarefa, 4 = E-mail, 5 = Ação, 6 = Ação do usuário. Sem heurística
 * de texto no assunto (não existe tipo "WhatsApp" nativo no Bitrix24) — tipo 5/6/desconhecido cai
 * no default Ligação, o mesmo que o Bitrix mostra como ícone genérico para esses casos raros.
 */
export function channelFromActivityTypeId(typeId?: string | number): DailyPlanItemChannel {
  switch (String(typeId ?? '')) {
    case '1':
      return 'MEETING';
    case '3':
      return 'TASK';
    case '4':
      return 'EMAIL';
    default:
      return 'CALL';
  }
}
