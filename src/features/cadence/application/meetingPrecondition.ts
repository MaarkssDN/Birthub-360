/**
 * Pré-condição de reunião no início da cadência (47 DANTE — playbooks).
 *
 * O playbook padrão "Passagem de Bastão SDR/Closer"
 * (`domain/cadenceTemplates.ts`) usa `{{meeting_url}}` e `{{meeting_time}}`
 * sem fallback nos toques 2–3. O dispatcher renderiza em modo strict
 * (`CadenceDispatchers.ts`): sem reunião futura do lead, o toque 1 sai
 * prometendo a reunião e os toques 2–3 morrem no render — etapa morta no
 * meio do processo, descoberta só quando o worker chega nela.
 *
 * `POST /runs` já barra runs condenados desde o início por opt-out
 * (`cadenceEligibility.ts`); esta é a mesma trava para a pré-condição de
 * reunião: sequência que exige variável de reunião sem fallback só inicia
 * com reunião futura agendada para o lead nesta organização.
 */

export type MeetingTemplateVariable = 'meeting_url' | 'meeting_time';

export interface MeetingPreconditionTouch {
  templateRef?: string | null;
}

export interface ScheduledMeetingSnapshot {
  meetUrl?: string | null;
  scheduledStart?: Date | string | null;
}

const MEETING_VARIABLE_PATTERN =
  /\{\{\s*(meeting_url|meeting_time)\s*(\|[^}]*)?\}\}/g;

/**
 * Variáveis de reunião exigidas pelos toques, sem fallback `| default:`.
 * Com fallback o renderer strict não bloqueia, então não há pré-condição.
 */
export function requiredMeetingVariables(
  touches: readonly MeetingPreconditionTouch[],
): MeetingTemplateVariable[] {
  const required = new Set<MeetingTemplateVariable>();
  for (const touch of touches) {
    const template = touch.templateRef ?? '';
    for (const match of template.matchAll(MEETING_VARIABLE_PATTERN)) {
      const pipe = match[2] ?? '';
      if (/\|\s*default\s*:/.test(pipe)) continue;
      required.add(match[1] as MeetingTemplateVariable);
    }
  }
  return [...required];
}

/**
 * `null` quando a pré-condição está satisfeita; mensagem legível para o
 * operador (409 na rota) quando o run nasceria condenado.
 */
export function meetingPreconditionError(
  required: readonly MeetingTemplateVariable[],
  meeting: ScheduledMeetingSnapshot | null,
  now: Date = new Date(),
): string | null {
  if (required.length === 0) return null;

  const start =
    meeting?.scheduledStart instanceof Date
      ? meeting.scheduledStart
      : meeting?.scheduledStart
        ? new Date(meeting.scheduledStart)
        : null;
  if (!meeting || !start || Number.isNaN(start.getTime()) || start < now) {
    return 'Não é possível iniciar cadência: esta sequência confirma uma reunião ({{meeting_url}}/{{meeting_time}}), mas o lead não tem reunião futura agendada nesta organização. Agende a reunião antes de iniciar o playbook.';
  }
  if (required.includes('meeting_url') && !meeting.meetUrl?.trim()) {
    return 'Não é possível iniciar cadência: a reunião futura do lead não tem link (meetUrl) e esta sequência envia {{meeting_url}} sem fallback. Complete o link da reunião antes de iniciar o playbook.';
  }
  return null;
}
