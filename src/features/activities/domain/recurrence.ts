import { civilDateInZone } from './activityDate.js';
import { ActivityError } from './activityError.js';
import { cleanActivityListFilter } from './activityListFilter.js';

/**
 * Recorrência materializada de atividades (FIX-TAREFAS-AGENDAS-2-20261215).
 *
 * O modelo `Activity` não tem RRULE/recurrenceRule (schema sem migração nesta
 * frente): a recorrência é expandida na criação em ocorrências reais e
 * independentes, cada uma editável/cancelável sem afetar as demais. Limites
 * duros evitam explosão de linhas: no máximo 52 ocorrências por criação.
 *
 * A expansão é por DATA CIVIL (America/Sao_Paulo): o horário de parede
 * (`time`) é o mesmo em todas as ocorrências, inclusive atravessando DST —
 * somar 24h/7d ao instante deslocaria o horário de parede.
 */
export interface ActivityRecurrence {
  frequency: 'daily' | 'weekly' | 'monthly';
  // Chamador interno/IA direto pode mandar textual de cópia ('２');
  // expandRecurrenceDates limpa antes de validar (FIX-AGENDA-60).
  interval: number | string;
  count: number | string;
}

function cleanRecurrenceNumber(value: number | string): number {
  if (typeof value === 'number') return value;
  const cleaned = cleanActivityListFilter(value) ?? '';
  return cleaned ? Number(cleaned) : Number.NaN;
}

export const MAX_RECURRENCE_OCCURRENCES = 52;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function civilParts(date: string): { y: number; mo: number; d: number } {
  const trimmed = cleanActivityListFilter(date) ?? '';
  const civil = DATE_ONLY.test(trimmed) ? trimmed : civilDateInZone(new Date(trimmed));
  const match = DATE_ONLY.exec(civil);
  if (!match) throw new ActivityError(`Data civil inválida para recorrência: "${date}".`, 400);
  const y = Number(match[1]);
  const mo = Number(match[2]);
  const d = Number(match[3]);
  // Sem esta checagem, a aritmética abaixo normalizava data inexistente em
  // silêncio (`2026-02-30` diária virava 02/03; mensal, 28/02), enquanto a
  // criação sem recorrência rejeita a mesma data em parseActivityDate.
  // setUTCFullYear respeita anos 0–99 (Date.UTC os trataria como 1900+ano).
  const probe = new Date(0);
  probe.setUTCFullYear(y, mo - 1, d);
  probe.setUTCHours(0, 0, 0, 0);
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    throw new ActivityError(`Data civil inexistente no calendário: "${date}".`, 400);
  }
  return { y, mo, d };
}

function format(y: number, mo: number, d: number): string {
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Datas civis de todas as ocorrências, incluindo a primeira. */
export function expandRecurrenceDates(startDate: string, recurrence: ActivityRecurrence): string[] {
  const interval = cleanRecurrenceNumber(recurrence.interval);
  const count = cleanRecurrenceNumber(recurrence.count);
  // Chamador interno/IA direto aqui (fora do zod da criação) com frequency
  // de cópia fullwidth/invisível caía no passo diário em silêncio — e
  // qualquer desconhecida também (FIX-AGENDA-44; rota já limpa na
  // FIX-AGENDA-35). Variante casa a forma limpa; desconhecida/só-invisível
  // rejeita sem expandir.
  const frequency = cleanActivityListFilter(recurrence.frequency) ?? '';
  if (frequency !== 'daily' && frequency !== 'weekly' && frequency !== 'monthly') {
    throw new ActivityError(
      'Frequência de recorrência inválida. Use daily, weekly ou monthly.',
      400,
    );
  }
  if (!Number.isInteger(interval) || interval < 1 || interval > 12) {
    throw new ActivityError('Intervalo de recorrência deve estar entre 1 e 12.', 400);
  }
  if (!Number.isInteger(count) || count < 2 || count > MAX_RECURRENCE_OCCURRENCES) {
    throw new ActivityError(
      `Recorrência deve ter entre 2 e ${MAX_RECURRENCE_OCCURRENCES} ocorrências.`,
      400,
    );
  }
  const start = civilParts(startDate);
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    if (frequency === 'monthly') {
      // A partir do dia original, com clamp no fim do mês (31/01 -> 28/02 -> 31/03).
      const monthIndex = start.mo - 1 + i * interval;
      const y = start.y + Math.floor(monthIndex / 12);
      const mo = (monthIndex % 12) + 1;
      const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      dates.push(format(y, mo, Math.min(start.d, lastDay)));
    } else {
      const stepDays = frequency === 'weekly' ? 7 * interval : interval;
      const probe = new Date(Date.UTC(start.y, start.mo - 1, start.d + i * stepDays));
      dates.push(format(probe.getUTCFullYear(), probe.getUTCMonth() + 1, probe.getUTCDate()));
    }
  }
  return dates;
}
