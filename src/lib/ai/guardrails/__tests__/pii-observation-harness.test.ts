import { describe, expect, it } from 'vitest';
import {
  evaluateDetector,
  percentile,
  wilsonLowerBound,
  type HarnessDocument,
} from '../pii-harness.js';
import { observePii, summarizeObservations } from '../pii-observation.js';
import { detectPiiBr, type PiiEntityType } from '../pii-recognizers-br.js';

// Dados 100% sintéticos; nenhum dado real, nenhum tráfego de produção.
const CPF = '529.982.247-25';
const UUID = '123e4567-e12b-42d1-a456-426655440000';

function doc(
  id: string,
  text: string,
  gold: Array<{ value: string; entity: PiiEntityType; action?: 'redact' | 'preserve' | 'review' }>,
): HarnessDocument {
  return {
    id,
    text,
    spans: gold.map((g) => {
      const start = text.indexOf(g.value);
      if (start < 0) throw new Error(`valor-ouro ausente no documento ${id}`);
      return { start, end: start + g.value.length, entity: g.entity, action: g.action ?? 'redact' };
    }),
  };
}

const GOLDEN: HarnessDocument[] = [
  doc('cpf', `registro CPF ${CPF} ok`, [{ value: CPF, entity: 'BR_CPF' }]),
  doc('email', 'contato mariana.silva@example.com registrado', [
    { value: 'mariana.silva@example.com', entity: 'EMAIL_ADDRESS' },
  ]),
  doc('pix', `chave Pix ${UUID} conferir`, [{ value: UUID, entity: 'PIX_KEY' }]),
  doc('negativo', `pedido PED-123456 confirmado, identificador interno ${UUID}`, [
    { value: UUID, entity: 'PIX_KEY', action: 'preserve' },
  ]),
  doc('review-cep', 'codigo 14010-000 solto', [
    { value: '14010-000', entity: 'BR_CEP', action: 'review' },
  ]),
];

describe('observação shadow — nunca bloqueia, nunca expõe valor', () => {
  it('conta ação e revisão separadas, sem texto/span/valor no relatório', () => {
    const report = observePii(`CPF ${CPF} e codigo 14010-000 solto`);
    expect(report.ok).toBe(true);
    expect(report.actionCounts.BR_CPF).toBe(1);
    expect(report.reviewCounts.BR_CEP).toBe(1);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(CPF);
    expect(serialized).not.toContain('14010-000');
  });

  it('divergência vs. legado é contagem de documento, sem valores', () => {
    expect(observePii(`CPF ${CPF}`, { legacyBlocked: false }).divergence).toBe('p4Only');
    expect(observePii('texto comum sem dado pessoal', { legacyBlocked: true }).divergence).toBe(
      'legacyOnly',
    );
    expect(observePii(`CPF ${CPF}`, { legacyBlocked: true }).divergence).toBe('agree');
  });

  it('falha do detector, texto longo e vazio viram relatório contável, sem lançar', () => {
    const failed = observePii('qualquer texto', {
      detect: () => {
        throw new Error('falha injetada');
      },
    });
    expect(failed).toMatchObject({ ok: false, errorCode: 'DETECTOR_ERROR', actionTotal: 0 });
    expect(observePii('x'.repeat(50), { maxChars: 10 })).toMatchObject({
      ok: false,
      errorCode: 'TEXT_TOO_LONG',
    });
    expect(observePii('')).toMatchObject({ ok: false, errorCode: 'EMPTY_TEXT' });
  });

  it('token codificado repetido conta em cada ocorrência (regressão R1)', () => {
    const token = Buffer.from('52998224725').toString('base64');
    const report = observePii(`primeiro ${token} segundo ${token} fim`);
    expect(report.actionCounts.BR_CPF).toBe(2);
  });

  it('resumo de rodada agrega contagens e divergências', () => {
    const summary = summarizeObservations([
      observePii(`CPF ${CPF}`, { legacyBlocked: false }),
      observePii('texto comum', { legacyBlocked: false }),
      observePii(''),
    ]);
    expect(summary).toMatchObject({
      documents: 3,
      ok: 2,
      failed: 1,
      actionTotal: 1,
      divergence: { agree: 1, p4Only: 1, legacyOnly: 0 },
    });
  });
});

describe('harness — métricas sobre dataset sintético dourado', () => {
  it('detector real acerta os dourados sem vazamento nem FP', () => {
    const result = evaluateDetector(GOLDEN, (text) => detectPiiBr(text));
    expect(result.tier1Leakage).toBe(0);
    expect(result.tier1FalseNegativeIds).toEqual([]);
    expect(result.falsePositivesPer100Negatives).toBe(0);
    expect(result.preservation).toBe(1);
    expect(result.perEntity.BR_CPF?.recall).toBe(1);
    expect(result.perEntity.PIX_KEY?.recall).toBe(1);
  });

  it('mutante que perde CPF reprova recall e vazamento (harness pode falhar)', () => {
    const mutant = (text: string) => detectPiiBr(text).filter((s) => s.entity !== 'BR_CPF');
    const result = evaluateDetector(GOLDEN, mutant);
    expect(result.perEntity.BR_CPF?.recall).toBe(0);
    expect(result.tier1Leakage).toBeGreaterThan(0);
    expect(result.tier1FalseNegativeIds).toContain('cpf');
  });

  it('determinismo: mesma entrada, mesmas métricas (latência injetada)', () => {
    let tick = 0;
    const now = () => {
      tick += 1;
      return tick;
    };
    const first = evaluateDetector(GOLDEN, (text) => detectPiiBr(text), now);
    tick = 0;
    const second = evaluateDetector(GOLDEN, (text) => detectPiiBr(text), now);
    expect(second).toEqual(first);
  });

  it('wilson e percentil conferem com valores conhecidos', () => {
    // 1000/1000: limite inferior ≈ 0,996 (critério v2 da Fase 1).
    expect(wilsonLowerBound(1000, 1000)).toBeGreaterThan(0.996);
    expect(wilsonLowerBound(1000, 1000)).toBeLessThan(0.997);
    expect(percentile([1, 2, 3, 4, 100], 50)).toBe(3);
    expect(percentile([], 95)).toBe(0);
  });
});
