import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { meetsShadowCriteria } from '../index.js';
import { runShadowDay } from '../pii-shadow-daily.js';
import {
  appendShadowLedgerEntry,
  assessShadowLedger,
  type ShadowLedgerEntry,
} from '../pii-shadow-ledger.js';

const SHA = 'f4c3a2ad3b85764d7d45d576c9b4b14ce7eea55b';
function entries(dates: string[], sha = SHA): ShadowLedgerEntry[] {
  return dates.map((date, i) => ({ date, sha, report: runShadowDay(20261214 + i) }));
}
const WEEK = [
  '2026-12-14',
  '2026-12-15',
  '2026-12-16',
  '2026-12-17',
  '2026-12-18',
  '2026-12-19',
  '2026-12-20',
];

describe('livro dos 7 dias corridos de shadow', () => {
  it('7 dias consecutivos satisfatórios no mesmo SHA completam e datam o parecer', () => {
    const result = assessShadowLedger(entries(WEEK), '2026-12-18');
    expect(result.shadowComplete).toBe(true);
    expect(result.consecutiveSatisfactoryDays).toBe(7);
    expect(result.shadowCompletedOn).toBe('2026-12-20');
    // Parecer até 7 dias após o último gate (shadow 20/12 > CI 18/12).
    expect(result.parecerDueOn).toBe('2026-12-27');
    expect(result.failures).toEqual([]);
    // O satisfactory do dia e o critério do livro não podem divergir.
    for (const entry of entries(WEEK)) {
      expect(entry.report.satisfactory).toBe(meetsShadowCriteria(entry.report));
    }
  });

  it('buraco, duplicidade, SHA trocado e dia ruim quebram a sequência', () => {
    const buraco = assessShadowLedger(entries([...WEEK.slice(0, 3), ...WEEK.slice(4)]));
    expect(buraco.shadowComplete).toBe(false);

    const duplicado = assessShadowLedger(entries([...WEEK, '2026-12-20']), '2026-12-18');
    expect(duplicado.failures).toContain('dia duplicado: 2026-12-20');

    const trocado = entries(WEEK);
    trocado[4] = { ...trocado[4], sha: 'outro-sha' };
    expect(assessShadowLedger(trocado).shadowComplete).toBe(false);

    const ruim = entries(WEEK);
    ruim[2] = { ...ruim[2], report: { ...ruim[2].report, satisfactory: false } };
    const result = assessShadowLedger(ruim);
    expect(result.shadowComplete).toBe(false);
    expect(result.failures).toContain('dia não satisfatório: 2026-12-16');

    const fingido = entries(WEEK);
    fingido[1] = {
      ...fingido[1],
      report: { ...fingido[1].report, tier1Recall: 0.5 },
    };
    const fingidoResult = assessShadowLedger(fingido);
    expect(fingidoResult.shadowComplete).toBe(false);
    expect(fingidoResult.failures).toContain('satisfactory inconsistente: 2026-12-15');
  });

  it('append um dia por vez rejeita duplicidade, ordem e troca de SHA', () => {
    const day1 = entries(['2026-12-13'])[0];
    const book = appendShadowLedgerEntry([], day1);
    expect(book).toHaveLength(1);
    expect(() => appendShadowLedgerEntry(book, day1)).toThrow('dia duplicado');
    expect(() =>
      appendShadowLedgerEntry(book, { ...day1, date: '2026-12-12' }),
    ).toThrow('fora de ordem');
    expect(() =>
      appendShadowLedgerEntry(book, { ...day1, date: '2026-12-14', sha: 'a'.repeat(40) }),
    ).toThrow('SHA mudou');
    expect(appendShadowLedgerEntry(book, { ...day1, date: '2026-12-14' })).toHaveLength(2);
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, tier1Recall: 0.5 },
      }),
    ).toThrow('satisfactory inconsistente');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, evaluationLeakage: 2 },
      }),
    ).toThrow('fora do intervalo');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, latencyMsP95: -1 },
      }),
    ).toThrow('fora do intervalo');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, latencyMsP95: Number.NaN },
      }),
    ).toThrow('fora do intervalo');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, documents: 0 },
      }),
    ).toThrow('fora do intervalo');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, documents: 1.5 },
      }),
    ).toThrow('fora do intervalo');
    expect(() => appendShadowLedgerEntry([], { ...day1, date: '2026-02-30' })).toThrow(
      'data inválida',
    );
    expect(() => appendShadowLedgerEntry([], { ...day1, date: '13/12/2026' })).toThrow(
      'data inválida',
    );
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, tier1Recall: Number.NaN },
      }),
    ).toThrow('fora do intervalo');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, seed: 1.5 },
      }),
    ).toThrow('fora do intervalo');
    expect(() => appendShadowLedgerEntry([], { ...day1, sha: '' })).toThrow(
      'SHA inválido',
    );
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, latencyMsP95: Number.POSITIVE_INFINITY },
      }),
    ).toThrow('fora do intervalo');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: {
          ...day1.report,
          divergence: { agree: 1, p4Only: 0, legacyOnly: 0 },
        },
      }),
    ).toThrow('fora do intervalo');
    expect(() =>
      appendShadowLedgerEntry([], {
        ...day1,
        report: { ...day1.report, seed: -1 },
      }),
    ).toThrow('fora do intervalo');
  });

  it('livro registrado em SHADOW-LEDGER.json confere com a avaliação', () => {
    const ledger = JSON.parse(
      readFileSync('src/lib/ai/guardrails/SHADOW-LEDGER.json', 'utf8'),
    ) as {
      codeSha: string;
      ciGreenOn: string | null;
      entries: ShadowLedgerEntry[];
      assessment: { shadowComplete: boolean; consecutiveSatisfactoryDays: number };
    };
    // Só contadores/datas/SHA: nenhum campo de texto ou valor de PII.
    expect(JSON.stringify(ledger)).not.toMatch(/@|texto|valor|span/i);
    expect(ledger.entries.every((entry) => entry.sha === ledger.codeSha)).toBe(true);
    const assessed = assessShadowLedger(ledger.entries, ledger.ciGreenOn ?? undefined);
    expect(assessed.shadowComplete).toBe(ledger.assessment.shadowComplete);
    expect(assessed.consecutiveSatisfactoryDays).toBe(
      ledger.assessment.consecutiveSatisfactoryDays,
    );
    // Dia futuro não entra: última data registrada não passa de hoje (UTC).
    const last = ledger.entries[ledger.entries.length - 1];
    expect(last.date <= new Date().toISOString().slice(0, 10)).toBe(true);
  });

  it('sem data de CI verde o prazo do parecer não começa', () => {
    const result = assessShadowLedger(entries(WEEK));
    expect(result.shadowComplete).toBe(true);
    expect(result.parecerDueOn).toBeUndefined();
    expect(result.failures).toContain('CI verde no head exato sem data registrada');
  });
});
