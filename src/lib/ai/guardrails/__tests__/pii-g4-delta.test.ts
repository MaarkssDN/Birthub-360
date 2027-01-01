import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assessEnforceCriteria,
  type EnforceCriteriaInput,
  enforceExternalPilot,
  type EnforcePilotOptions,
} from '../pii-enforce-pilot.js';
import { evaluateFalsePositives } from '../pii-harness.js';
import { observePii, summarizeObservations } from '../pii-observation.js';
import {
  PII_ACTION_THRESHOLD,
  PII_REVIEW_THRESHOLD,
  PiiBlockedError,
  detectPiiBr,
} from '../pii-recognizers-br.js';
import { meetsShadowCriteria, runShadowDay, runShadowWeek } from '../pii-shadow-daily.js';
import { appendShadowLedgerEntry, type ShadowLedgerEntry } from '../pii-shadow-ledger.js';

// G4 delta (Silas, parecer 09-silas-g4-gaia-guardrails): fechamento das
// ressalvas NaN/Infinity, métricas só contadores e FP sem política no
// denominador. Dados 100% sintéticos; nada aqui liga enforce real.

/** Valores que não podem satisfazer trava numérica nenhuma. */
const NON_FINITE: unknown[] = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
/** Não-número que coagiria em comparação (ex.: '7' >= 7 é true). */
const NON_NUMBER: unknown[] = ['7', '0.5', null, undefined, {}, true];
const BAD = [...NON_FINITE, ...NON_NUMBER];
const asNum = (v: unknown) => v as number;

const READY: EnforcePilotOptions = {
  enabled: true,
  environment: 'synthetic-pilot',
  legalBasisRegistered: true,
  shadowDaysSatisfactory: 7,
  ciGreen: true,
};
const CLEAN_TEXT = 'texto comum sem dado pessoal';

const CRITERIA_OK: EnforceCriteriaInput = {
  tier1Recall: 0.995,
  evaluationLeakage: 0.005,
  falsePositiveRate: 0.01,
  syntheticCanaryLeakage: 0,
  legacyLossRate: 0,
  shadowDaysSatisfactory: 7,
  ciGreen: true,
};
const NUMERIC_CRITERIA = [
  'tier1Recall',
  'evaluationLeakage',
  'falsePositiveRate',
  'syntheticCanaryLeakage',
  'legacyLossRate',
  'shadowDaysSatisfactory',
] as const;

describe('G4 R1 bloqueante — entradas não finitas falham fechado', () => {
  it('controle: entrada válida passa (o teste consegue falhar)', () => {
    expect(enforceExternalPilot(CLEAN_TEXT, READY).redacted).toBe(CLEAN_TEXT);
    expect(assessEnforceCriteria(CRITERIA_OK)).toEqual({ approved: true, failures: [] });
  });

  it('enforceExternalPilot: shadowDaysSatisfactory NaN/±Infinity/não-número bloqueia', () => {
    for (const bad of BAD) {
      expect(() =>
        enforceExternalPilot(CLEAN_TEXT, { ...READY, shadowDaysSatisfactory: asNum(bad) }),
      ).toThrow(PiiBlockedError);
    }
  });

  it('enforceExternalPilot: maxChars NaN/±Infinity/não-número/≤0 bloqueia', () => {
    // null/undefined = não informado: cai no teto padrão (restritivo), por desenho de ??.
    for (const bad of [...NON_FINITE, '10', {}, true, 0, -5]) {
      expect(() => enforceExternalPilot(CLEAN_TEXT, { ...READY, maxChars: asNum(bad) })).toThrow(
        PiiBlockedError,
      );
    }
  });

  it('enforceExternalPilot: flags só aceitam true estrito', () => {
    for (const bad of ['true', 1, {}, 'false']) {
      const b = bad as unknown as boolean;
      expect(() => enforceExternalPilot(CLEAN_TEXT, { ...READY, enabled: b })).toThrow(
        PiiBlockedError,
      );
      expect(() => enforceExternalPilot(CLEAN_TEXT, { ...READY, ciGreen: b })).toThrow(
        PiiBlockedError,
      );
      expect(() => enforceExternalPilot(CLEAN_TEXT, { ...READY, legalBasisRegistered: b })).toThrow(
        PiiBlockedError,
      );
    }
  });

  it('assessEnforceCriteria: cada entrada numérica não finita reprova', () => {
    for (const key of NUMERIC_CRITERIA) {
      for (const bad of BAD) {
        const result = assessEnforceCriteria({ ...CRITERIA_OK, [key]: asNum(bad) });
        expect(result.approved, `${key}=${String(bad)}`).toBe(false);
        expect(result.failures).toContain(`entrada não finita: ${key}`);
      }
    }
    // Regressão exata do parecer: NaN em tudo aprovava.
    const allNaN = Object.fromEntries(NUMERIC_CRITERIA.map((k) => [k, Number.NaN]));
    expect(assessEnforceCriteria({ ...CRITERIA_OK, ...allNaN }).approved).toBe(false);
    expect(
      assessEnforceCriteria({ ...CRITERIA_OK, ciGreen: 'true' as unknown as boolean }).approved,
    ).toBe(false);
  });

  it('meetsShadowCriteria: taxa ou latência não finita nunca satisfaz', () => {
    const day = runShadowDay(20261214);
    expect(meetsShadowCriteria(day)).toBe(true);
    for (const key of [
      'tier1Recall',
      'evaluationLeakage',
      'falsePositiveRate',
      'syntheticCanaryLeakage',
      'legacyLossRate',
      'latencyMsP95',
    ] as const) {
      for (const bad of NON_FINITE) {
        expect(meetsShadowCriteria({ ...day, [key]: asNum(bad) }), `${key}=${bad}`).toBe(false);
      }
    }
  });

  it('appendShadowLedgerEntry: taxa/latência não finita ou não-número rejeita', () => {
    const day1: ShadowLedgerEntry = {
      date: '2026-12-13',
      sha: 'f4c3a2ad3b85764d7d45d576c9b4b14ce7eea55b',
      report: runShadowDay(20261213),
    };
    expect(appendShadowLedgerEntry([], day1)).toHaveLength(1);
    for (const key of [
      'tier1Recall',
      'evaluationLeakage',
      'falsePositiveRate',
      'syntheticCanaryLeakage',
      'legacyLossRate',
      'latencyMsP95',
      'documents',
    ] as const) {
      for (const bad of BAD) {
        expect(
          () => appendShadowLedgerEntry([], { ...day1, report: { ...day1.report, [key]: bad } }),
          `${key}=${String(bad)}`,
        ).toThrow('fora do intervalo');
      }
    }
  });

  it('observePii: teto não finito vira falha contável, sem lançar nem analisar', () => {
    for (const bad of [...NON_FINITE, '10', {}, 0, -1]) {
      const report = observePii('CPF 529.982.247-25', { maxChars: asNum(bad) });
      expect(report).toMatchObject({ ok: false, errorCode: 'INVALID_MAX_CHARS', actionTotal: 0 });
    }
  });

  it('harness de FP e shadow diário rejeitam limiar/seed não finitos', () => {
    const categories = [{ name: 'x', expected: 'preserve' as const, documents: ['texto'] }];
    for (const bad of BAD) {
      expect(() =>
        evaluateFalsePositives(categories, detectPiiBr, {
          action: asNum(bad),
          review: PII_REVIEW_THRESHOLD,
        }),
      ).toThrow(RangeError);
      expect(() =>
        evaluateFalsePositives(categories, detectPiiBr, {
          action: PII_ACTION_THRESHOLD,
          review: asNum(bad),
        }),
      ).toThrow(RangeError);
      expect(() => runShadowDay(asNum(bad))).toThrow(RangeError);
    }
    expect(() => runShadowWeek(Number.NaN, true)).toThrow(RangeError);
  });
});

describe('G4 R2 — métricas de observação só com contadores, nunca o PII medido', () => {
  afterEach(() => vi.restoreAllMocks());

  // Valores sintéticos (CPF com DV válido gerado para teste, domínio fictício).
  const VALUES = {
    cpf: '529.982.247-25',
    cpfDigits: '52998224725',
    email: 'mariana.silva@provedor.com.br',
    phone: '16 98123-4567',
    pix: '123e4567-e12b-42d1-a456-426655440000',
    name: 'Mariana Silva',
    street: 'Rua das Palmeiras',
    cep: '14010-000',
  };
  const TEXTS = [
    `cliente ${VALUES.name}, CPF ${VALUES.cpf}`,
    `CPF ${VALUES.cpfDigits} sem pontuacao`,
    `contato pessoal ${VALUES.email} para retorno`,
    `telefone ${VALUES.phone} do responsavel`,
    `chave Pix ${VALUES.pix} para reembolso`,
    `residencia na ${VALUES.street}, 123 - Centro, CEP ${VALUES.cep}`,
    `codigo ${VALUES.cep} solto`,
  ];
  const assertNoPii = (serialized: string) => {
    for (const value of Object.values(VALUES)) expect(serialized).not.toContain(value);
    expect(serialized).not.toContain('Palmeiras');
    expect(serialized).not.toContain('provedor.com.br');
  };

  it('relatório, resumo e FP por categoria: só contadores, sem texto/valor/span', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const reports = TEXTS.map((t) => observePii(t, { legacyBlocked: false }));
    // O teste mede algo: o detector achou PII nesses textos.
    expect(reports.reduce((acc, r) => acc + r.actionTotal, 0)).toBeGreaterThan(0);
    const summary = summarizeObservations(reports);
    const fp = evaluateFalsePositives(
      [{ name: 'g4-r2', expected: 'preserve', documents: TEXTS }],
      detectPiiBr,
      { action: PII_ACTION_THRESHOLD, review: PII_REVIEW_THRESHOLD },
    );
    assertNoPii(JSON.stringify({ reports, summary, fp }));
    // Formato: só chaves de contagem/códigos, sem start/end/text/value.
    const allowed = new Set([
      'ok',
      'errorCode',
      'textLength',
      'actionCounts',
      'reviewCounts',
      'actionTotal',
      'reviewTotal',
      'divergence',
    ]);
    for (const report of reports) {
      for (const key of Object.keys(report)) expect(allowed.has(key), key).toBe(true);
    }
    expect(JSON.stringify({ reports, summary, fp })).not.toMatch(/"(start|end|text|value|span)"/);
    // Nada emitido em console durante a medição.
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('erros do enforce e do detector não ecoam o texto medido', () => {
    const blocked = [
      () => enforceExternalPilot(`diagnostico de ${VALUES.name} CPF ${VALUES.cpf}`, READY),
      () => enforceExternalPilot(`codigo ${VALUES.cep} solto`, READY),
      () =>
        enforceExternalPilot(`CPF ${VALUES.cpf}`, {
          ...READY,
          detect: () => {
            throw new Error(`falha com ${VALUES.cpf}`);
          },
        }),
      () => enforceExternalPilot(`CPF ${VALUES.cpf}`, { ...READY, maxChars: Number.NaN }),
    ];
    for (const run of blocked) {
      let message = '';
      try {
        run();
      } catch (error) {
        expect(error).toBeInstanceOf(PiiBlockedError);
        message = String((error as Error).message);
      }
      expect(message).not.toBe('');
      assertNoPii(message);
    }
    const failed = observePii(`CPF ${VALUES.cpf}`, {
      detect: () => {
        throw new Error(`falha com ${VALUES.cpf}`);
      },
    });
    assertNoPii(JSON.stringify(failed));
  });

  it('relatório do dia de shadow e semana: só taxas/contadores', () => {
    const day = runShadowDay(20261214);
    const week = runShadowWeek(20261214, true);
    const serialized = JSON.stringify({ day, week });
    expect(serialized).not.toMatch(/@|\d{3}\.\d{3}\.\d{3}-\d{2}|e12b-42d1/);
    expect(Object.keys(day).sort()).toEqual(
      [
        'seed',
        'documents',
        'tier1Recall',
        'evaluationLeakage',
        'falsePositiveRate',
        'syntheticCanaryLeakage',
        'legacyLossRate',
        'divergence',
        'latencyMsP95',
        'satisfactory',
      ].sort(),
    );
  });
});

describe('G4 — documentos de política fora do denominador de FP', () => {
  it('template de política dispara ação (contaminaria o FP se entrasse na conta)', () => {
    // Mesmo formato do template 'policy' de pii-shadow-daily.ts.
    const policy = observePii('filial na Avenida Brasil, 103 - Centro, contato@empresa.example');
    expect(policy.actionTotal).toBeGreaterThan(0);
  });

  it('FP do dia usa só negativos (75 de 200): política fora de numerador e denominador', () => {
    for (const seed of [20261213, 20261214, 20261220]) {
      const day = runShadowDay(seed);
      // 25 docs de política com ação: se entrassem, FP >= 25/100 = 25%.
      expect(day.falsePositiveRate).toBeLessThanOrEqual(0.02);
      // Denominador 75 (negativos puros): a taxa é múltiplo de 1/75.
      const k = day.falsePositiveRate * 75;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-9);
    }
  });
});

describe('G4 R1 (observação) — report-only não vira enforce por inércia', () => {
  it('sem flag explícita o enforce piloto bloqueia; aprovação de critério não liga nada', () => {
    const { enabled: _omit, ...semFlag } = READY;
    expect(() => enforceExternalPilot(CLEAN_TEXT, semFlag)).toThrow(PiiBlockedError);
    expect(() => enforceExternalPilot(CLEAN_TEXT, { ...semFlag, environment: undefined })).toThrow(
      PiiBlockedError,
    );
    // Critério aprovado é só avaliação pura: não muda o padrão desligado.
    expect(assessEnforceCriteria(CRITERIA_OK).approved).toBe(true);
    expect(() => enforceExternalPilot(CLEAN_TEXT, semFlag)).toThrow(PiiBlockedError);
  });
});
