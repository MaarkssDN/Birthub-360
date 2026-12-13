/**
 * Registro auditável dos 7 dias corridos de shadow + prazo do parecer.
 *
 * A simulação de 7 seeds (`pii-shadow-daily.ts`) não substitui dias
 * corridos. Este módulo valida o livro de registros que o operador
 * alimenta um dia por vez: datas consecutivas sem duplicidade, mesmo SHA
 * em todos os dias, relatório satisfatório, CI verde no head exato e
 * parecer até 7 dias após o último gate (decisão do Marcelo, 2026-12-13).
 * Só contadores/datas/SHA — nenhum texto ou valor de PII.
 */
import { meetsShadowCriteria, type ShadowDayReport } from './pii-shadow-daily.js';


export interface ShadowLedgerEntry {
  /** Data local do dia de shadow, `YYYY-MM-DD`. */
  date: string;
  /** SHA exato do código observado naquele dia. */
  sha: string;
  report: ShadowDayReport;
}

export interface ShadowLedgerAssessment {
  /** 7 dias corridos satisfatórios no mesmo SHA, sem falha. */
  shadowComplete: boolean;
  consecutiveSatisfactoryDays: number;
  failures: string[];
  /** Último dia do shadow completo, quando houver. */
  shadowCompletedOn?: string;
  /** Parecer devido até 7 dias após gates (shadow + CI verde). */
  parecerDueOn?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDate(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === date ? ms : null;
}
function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Acrescenta o dia de hoje ao livro, um dia por vez. Rejeita duplicidade,
 * data fora de ordem e troca de SHA no meio da sequência: o livro é
 * append-only e o erro aparece na escrita, não só na avaliação.
 */
export function appendShadowLedgerEntry(
  entries: readonly ShadowLedgerEntry[],
  entry: ShadowLedgerEntry,
): ShadowLedgerEntry[] {
  if (parseDate(entry.date) === null) throw new Error(`data inválida: ${entry.date}`);
  if (!/^[0-9a-f]{7,64}$/i.test(entry.sha)) throw new Error(`SHA inválido: ${entry.date}`);
  const r = entry.report;
  const rates = [r.tier1Recall, r.evaluationLeakage, r.falsePositiveRate, r.syntheticCanaryLeakage, r.legacyLossRate];
  const divergence = r.divergence;
  const divergenceOk =
    [divergence.agree, divergence.p4Only, divergence.legacyOnly].every(
      (v) => Number.isInteger(v) && v >= 0,
    ) &&
    divergence.agree + divergence.p4Only + divergence.legacyOnly === r.documents;
  if (!Number.isInteger(r.documents) || r.documents <= 0 || !Number.isInteger(r.seed) || r.seed < 0 || !Number.isFinite(r.latencyMsP95) || r.latencyMsP95 < 0 || !divergenceOk || rates.some((v) => !(v >= 0 && v <= 1))) {
    throw new Error(`relatório fora do intervalo: ${entry.date}`);
  }
  const meets = meetsShadowCriteria(r);
  if (r.satisfactory !== meets) throw new Error(`satisfactory inconsistente: ${entry.date}`);
  const last = entries[entries.length - 1];
  if (last) {
    if (entry.date === last.date) throw new Error(`dia duplicado: ${entry.date}`);
    if (entry.date < last.date) throw new Error(`data fora de ordem: ${entry.date}`);
    if (entry.sha !== last.sha) throw new Error(`SHA mudou durante o shadow: ${entry.date}`);
  }
  return [...entries, entry];
}

/**
 * Avalia o livro de shadow. `ciGreenOn` é a data em que o CI ficou verde
 * no head exato; sem ela o prazo do parecer não começa a contar.
 */
export function assessShadowLedger(
  entries: readonly ShadowLedgerEntry[],
  ciGreenOn?: string,
): ShadowLedgerAssessment {
  const failures: string[] = [];
  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const seen = new Set<string>();
  let streak = 0;
  let bestStreak = 0;
  let completedOn: string | undefined;
  let previousMs: number | null = null;
  let streakSha: string | null = null;

  for (const entry of sorted) {
    const ms = parseDate(entry.date);
    if (ms === null) {
      failures.push(`data inválida: ${entry.date}`);
      streak = 0;
      continue;
    }
    if (seen.has(entry.date)) {
      failures.push(`dia duplicado: ${entry.date}`);
      continue;
    }
    seen.add(entry.date);
    const r = entry.report;
    const meets = meetsShadowCriteria(r);
    if (r.satisfactory !== meets) failures.push(`satisfactory inconsistente: ${entry.date}`);
    const consecutive = previousMs !== null && ms - previousMs === DAY_MS;
    if (!entry.report.satisfactory || r.satisfactory !== meets) {
      failures.push(`dia não satisfatório: ${entry.date}`);
      streak = 0;
      streakSha = null;
    } else if (streak > 0 && consecutive && entry.sha === streakSha) {
      streak += 1;
    } else {
      if (streak > 0 && entry.sha !== streakSha) {
        failures.push(`SHA mudou durante o shadow: ${entry.date}`);
      }
      streak = 1;
      streakSha = entry.sha;
    }
    previousMs = ms;
    bestStreak = Math.max(bestStreak, streak);
    if (streak >= 7 && !completedOn) completedOn = entry.date;
  }

  const shadowComplete = completedOn !== undefined;
  if (!shadowComplete) {
    failures.push(`shadow incompleto: ${bestStreak}/7 dias corridos satisfatórios`);
  }
  let parecerDueOn: string | undefined;
  if (shadowComplete) {
    if (!ciGreenOn || parseDate(ciGreenOn) === null) {
      failures.push('CI verde no head exato sem data registrada');
    } else {
      const gatesMs = Math.max(parseDate(completedOn)!, parseDate(ciGreenOn)!);
      parecerDueOn = formatDate(gatesMs + 7 * DAY_MS);
    }
  }
  return {
    shadowComplete,
    consecutiveSatisfactoryDays: bestStreak,
    failures,
    shadowCompletedOn: completedOn,
    parecerDueOn,
  };
}
