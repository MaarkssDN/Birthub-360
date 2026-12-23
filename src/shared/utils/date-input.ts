/**
 * Valores para `<input type="date">` / `datetime-local` no fuso LOCAL do navegador.
 * Não usar `date.toISOString().split('T')[0]`: em fusos negativos (ex.: America/Sao_Paulo),
 * à noite o ISO em UTC já virou o dia seguinte e o `min`/valor inicial bloqueia "hoje".
 */
export function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Valor `YYYY-MM` para `<input type="month">` no fuso LOCAL do navegador. */
export function toLocalMonthInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** Mês `YYYY-MM` real (mês 01–12). */
export function isValidMonthInputValue(value: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

/**
 * Mês válido e não posterior a `max` (`YYYY-MM`); vazio/inválido/futuro volta `max`.
 * Comparação lexicográfica funciona porque o formato é zero-padded.
 */
export function clampMonthInputValue(value: string, max: string): string {
  if (!isValidMonthInputValue(value) || value > max) return max;
  return value;
}

export function toLocalDateTimeInputValue(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${toLocalDateInputValue(date)}T${hh}:${mm}`;
}

/** Data `YYYY-MM-DD` real de calendário (rejeita ex.: 2026-02-30, que o Date normalizaria). */
export function isValidDateInputValue(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  return (
    date.getFullYear() === Number(y) &&
    date.getMonth() === Number(m) - 1 &&
    date.getDate() === Number(d)
  );
}

/** Intervalo de datas `YYYY-MM-DD` válido: fim vazio é aberto; fim >= início. */
export function isValidDateRange(from: string, to: string): boolean {
  if (!from || !to) return true;
  return to >= from;
}

/** Intervalo de instantes `datetime-local` válido: fim estritamente depois do início. */
export function isValidDateTimeRange(start: string, end: string): boolean {
  if (!start || !end) return true;
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false;
  return endMs > startMs;
}
