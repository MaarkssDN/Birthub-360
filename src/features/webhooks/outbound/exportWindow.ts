/**
 * Janela de período da exportação (Lia 29, despacho direto 16/12 15:07).
 *
 * Exportação sem teto de período é varredura da base inteira do tenant (custo,
 * timeout e exposição). A janela é fechada: início<fim, fim não pode estar no
 * futuro além de uma tolerância de relógio, amplitude máxima de 366 dias e
 * fuso IANA validado de verdade (Intl), porque relatório "do dia" no fuso
 * errado entrega dado do dia errado.
 */

export interface ExportWindow {
  fromMs: number;
  toMs: number;
  timeZone: string;
  spanDays: number;
}

const MAX_SPAN_MS = 366 * 24 * 60 * 60 * 1_000;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1_000;

function parseInstant(value: string | number, field: string): number {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error(`Export window ${field} is invalid`);
  return ms;
}

export function validateExportWindow(input: {
  from: string | number;
  to: string | number;
  timeZone?: string;
  nowMs: number;
}): ExportWindow {
  const fromMs = parseInstant(input.from, 'from');
  const toMs = parseInstant(input.to, 'to');
  const timeZone = input.timeZone ?? 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone });
  } catch {
    throw new Error(`Export window timeZone is invalid: ${timeZone}`);
  }
  if (fromMs >= toMs) throw new Error('Export window from must be before to');
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  if (toMs > nowMs + FUTURE_TOLERANCE_MS) {
    throw new Error('Export window to cannot be in the future');
  }
  if (toMs - fromMs > MAX_SPAN_MS) {
    throw new Error('Export window exceeds 366 days; split the export');
  }
  return { fromMs, toMs, timeZone, spanDays: Math.ceil((toMs - fromMs) / 86_400_000) };
}
