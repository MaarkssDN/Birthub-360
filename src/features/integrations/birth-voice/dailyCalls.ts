/**
 * Agregação diária de chamadas de voz IA (VoiceCallLog) para o card
 * "Volume de Chamadas" do Voice Hub Analytics — Agente 38 (Nara), Rota A.
 *
 * Lógica pura (sem prisma/rede): a rota busca as contagens por dia já
 * agrupadas no banco e esta camada só normaliza a janela (clamp de dias,
 * zero-fill, corte no fuso de São Paulo) para a série sair sempre completa
 * e em ordem crescente, mesmo em dias sem nenhuma chamada registrada.
 */

export const DAILY_CALLS_TIMEZONE = 'America/Sao_Paulo';

export interface DailyCallPoint {
  /** Dia civil em America/Sao_Paulo, formato YYYY-MM-DD. */
  date: string;
  /** Chamadas registradas (VoiceCallLog) naquele dia, no tenant da sessão. */
  calls: number;
}

const DEFAULT_DAYS = 30;
const MIN_DAYS = 1;
const MAX_DAYS = 90;

/** `days` da query: ausente/inválido cai no padrão; fora da faixa é clampado. */
export function clampDailyCallDays(raw: unknown): number {
  const parsed = typeof raw === 'string' ? Number.parseInt(raw, 10) : Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_DAYS;
  return Math.min(Math.max(Math.trunc(parsed), MIN_DAYS), MAX_DAYS);
}

/** Dia civil (YYYY-MM-DD) de um instante no fuso America/Sao_Paulo. */
export function saoPauloDateKey(instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DAILY_CALLS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const byType = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${byType.year}-${byType.month}-${byType.day}`;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return shifted.toISOString().slice(0, 10);
}

/**
 * Série dos últimos `days` dias civis (America/Sao_Paulo), terminando hoje,
 * com zero nos dias sem registro. Linhas fora da janela são ignoradas e
 * datas repetidas somam — o banco já agrupa, isto é defesa em profundidade.
 */
export function buildDailyCallSeries(
  rows: ReadonlyArray<DailyCallPoint>,
  days: number,
  now: Date = new Date(),
): DailyCallPoint[] {
  const todayKey = saoPauloDateKey(now);
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!Number.isFinite(row.calls) || row.calls <= 0) continue;
    counts.set(row.date, (counts.get(row.date) ?? 0) + Math.trunc(row.calls));
  }
  return Array.from({ length: days }, (_, index) => {
    const date = shiftDateKey(todayKey, index - (days - 1));
    return { date, calls: counts.get(date) ?? 0 };
  });
}
