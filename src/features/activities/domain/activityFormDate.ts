import { cleanActivityListFilter, cleanActivityStatus } from './activityListFilter.js';

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `YYYY-MM-DD` → instante ISO da meia-noite NO FUSO LOCAL do navegador (frontend).
 * É o que o `<input type="date">` significa para o usuário: o dia que ele vê no próprio
 * calendário, não "meia-noite UTC" nem "meia-noite em America/Sao_Paulo" fixo.
 */
export function localDateOnlyToIso(dateStr: string): string {
  const match = DATE_ONLY_PATTERN.exec(cleanActivityListFilter(dateStr) ?? '');
  if (!match) {
    throw new RangeError(`Data de atividade inválida: "${dateStr}".`);
  }
  const y = Number(match[1]);
  const mo = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    throw new RangeError(`Data civil inexistente no calendário: "${dateStr}".`);
  }
  // new Date(y, m-1, d) constrói meia-noite no fuso local — sem a armadilha UTC do date-only ISO.
  return new Date(y, mo - 1, d).toISOString();
}

/**
 * `Date` → `YYYY-MM-DD` no fuso LOCAL (para alimentar `<input type="date">` e `?date=`).
 * NÃO usar `date.toISOString().split('T')[0]` aqui: em fusos negativos, à noite, o ISO em UTC já
 * virou o dia seguinte e o formulário abria preenchido com amanhã.
 */
export function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const ACTIVITY_TIME_ZONE = 'America/Sao_Paulo';

/** Dia civil (YYYY-MM-DD) de um instante em America/Sao_Paulo. */
export function civilDateInActivityZone(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ACTIVITY_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * Atividade pendente vencida no fuso do produto: dia civil anterior a hoje
 * (São Paulo) ou hoje com horário de parede já passado. Sem horário, só
 * vence ao virar o dia civil. Comparar instantes crus errava para quem está
 * em outro fuso e para atividades gravadas como meia-noite civil.
 */
export function isActivityOverdue(
  activity: { date: string | Date; time?: string | null; status: string },
  now: Date = new Date(),
): boolean {
  if (cleanActivityStatus(activity.status) !== 'Pendente') return false;
  const instant = new Date(activity.date);
  if (Number.isNaN(instant.getTime())) return false;
  const civilDay = civilDateInActivityZone(instant);
  const today = civilDateInActivityZone(now);
  if (civilDay < today) return true;
  if (civilDay > today || !activity.time) return false;
  const nowTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: ACTIVITY_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  // `time` legado/importado com artefato de cópia (fullwidth/invisível)
  // é horário real: comparar cru nunca marcava vencida hoje
  // (FIX-AGENDA-39). Só-invisível/inválido vale como sem horário.
  const cleanedTime = activity.time
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .trim();
  const timeMatch = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.exec(cleanedTime);
  if (!timeMatch) return false;
  return cleanedTime.slice(0, 5) < nowTime;
}

/** Rótulo humano do lembrete a partir de minutesUntilDue (negativo = vencida). */
export function formatReminderLabel(minutesUntilDue: number): string {
  const abs = Math.abs(Math.round(minutesUntilDue));
  const amount =
    abs < 60
      ? `${abs} min`
      : abs < 1440
        ? `${Math.round(abs / 60)} h`
        : `${Math.round(abs / 1440)} d`;
  if (minutesUntilDue < 0) return `vencida há ${amount}`;
  if (minutesUntilDue === 0) return 'vencendo agora';
  return `em ${amount}`;
}

export interface DueReminderLike {
  overdue: boolean;
  minutesUntilDue: number;
}

/** Resumo do banner: quantas vencidas e quantas vencem na janela. */
export function summarizeReminders(reminders: DueReminderLike[]): {
  overdue: number;
  upcoming: number;
} {
  return {
    overdue: reminders.filter((r) => r.overdue).length,
    upcoming: reminders.filter((r) => !r.overdue).length,
  };
}

/** Soma dias a uma data civil YYYY-MM-DD (aritmética UTC, sem fuso/DST). */
export function addCivilDays(civilDate: string, days: number): string {
  const [y, m, d] = civilDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** Data civil alvo de um template: hoje em São Paulo + offset em dias civis. */
export function templateTargetCivilDate(offsetDays: number, now = new Date()): string {
  return addCivilDays(civilDateInActivityZone(now), offsetDays);
}

/** Tetos do formulário de atividade, espelhando `activitySchema` no servidor. */
export const ACTIVITY_OWNER_MAX = 120;
export const ACTIVITY_OBSERVATIONS_MAX = 5000;

/**
 * Validação do formulário de nova atividade antes do POST. Sem isto, owner
 * só com espaços (passa no `required` do navegador, cai no trim do servidor),
 * observações acima de 5000 caracteres e data civil inexistente só falhavam
 * no servidor — e o submit nem tratava o erro, então a falha era silenciosa.
 */
export function validateActivityForm(form: {
  leadId: string;
  owner: string;
  observations: string;
  date: string;
}): string | null {
  // leadId/owner só-invisível de cópia passava aqui e só falhava no
  // servidor (submit sem tratamento = falha silenciosa, FIX-AGENDA-42).
  if (!cleanActivityListFilter(form.leadId)) {
    return 'Selecione o negócio ao qual esta atividade pertence.';
  }
  const owner = form.owner.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim();
  if (owner.length < 1) return 'Informe o responsável pela atividade.';
  if (owner.length > ACTIVITY_OWNER_MAX) {
    return `O responsável deve ter no máximo ${ACTIVITY_OWNER_MAX} caracteres.`;
  }
  if (form.observations.length > ACTIVITY_OBSERVATIONS_MAX) {
    return `As observações devem ter no máximo ${ACTIVITY_OBSERVATIONS_MAX} caracteres.`;
  }
  const match = DATE_ONLY_PATTERN.exec(cleanActivityListFilter(form.date) ?? '');
  if (!match) return 'Escolha uma data válida.';
  const y = Number(match[1]);
  const mo = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return 'Escolha uma data válida.';
  }
  return null;
}
