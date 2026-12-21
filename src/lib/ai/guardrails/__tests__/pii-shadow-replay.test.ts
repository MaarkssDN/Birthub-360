import { describe, expect, it } from 'vitest';
import { observePii, summarizeObservations } from '../pii-observation.js';
import { detectPII } from '../pii.guard.js';

// Replay shadow sintético (plano shadow → enforce, Fase 2): 3 rodadas com
// seeds distintas, nunca texto real. Mede divergência P4 × legado por
// estrato e prova impacto zero: observação nunca lança nem bloqueia.
function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function cpfValido(rand: () => number): string {
  const digits = Array.from({ length: 9 }, () => Math.floor(rand() * 10));
  if (digits.every((d) => d === digits[0])) digits[0] = (digits[0] + 1) % 10;
  const dv = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += digits[i] * (len + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  digits.push(dv(9));
  digits.push(dv(10));
  const d = digits.join('');
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

interface ReplayDoc {
  stratum: string;
  text: string;
  expectAction: boolean;
}

function replayCorpus(seed: number): ReplayDoc[] {
  const rand = rng(seed);
  const digits = (n: number) =>
    Array.from({ length: n }, () => Math.floor(rand() * 10)).join('');
  const docs: ReplayDoc[] = [];
  for (let i = 0; i < 60; i += 1) {
    docs.push({
      stratum: 'tier1',
      text: [
        `registro CPF ${cpfValido(rand)} ok`,
        `contato cliente${digits(3)}@example.com registrado`,
        `telefone (16) 9${digits(4)}-${digits(4)} anotado`,
        `chave Pix ${digits(8)}-${digits(4)}-4${digits(3)}-a${digits(3)}-${digits(12)} conferir`,
      ][i % 4],
      expectAction: true,
    });
  }
  for (let i = 0; i < 40; i += 1) {
    docs.push({
      stratum: 'negativo',
      text: [
        `pedido PED-${digits(6)} confirmado`,
        `protocolo ${digits(9)} aberto`,
        `reuniao em 10/0${1 + Math.floor(rand() * 9)}/2026 as 10h`,
        `valor total R$ ${digits(3)},90 aprovado`,
      ][i % 4],
      expectAction: false,
    });
  }
  for (let i = 0; i < 30; i += 1) {
    docs.push({
      stratum: 'review',
      text: [
        `codigo ${digits(5)}-${digits(3)} solto`,
        `codigo ABC${Math.floor(rand() * 10)}D${digits(2)} solto`,
      ][i % 2],
      expectAction: false,
    });
  }
  for (let i = 0; i < 20; i += 1) {
    docs.push({
      stratum: 'politica',
      text: [
        'fale com contato@empresa.example para suporte',
        'cliente Atlas Gerenciadora relatou atraso',
        'filial na Rua das Palmeiras, 123 - Centro',
      ][i % 3],
      expectAction: true,
    });
  }
  return docs;
}

describe('shadow replay sintético — 3 rodadas, divergência vs. legado', () => {
  it('impacto zero e divergência contada por estrato em cada rodada', () => {
    for (const seed of [20261214, 20261215, 20261216]) {
      const docs = replayCorpus(seed);
      const reports = docs.map((doc) =>
        observePii(doc.text, { legacyBlocked: detectPII(doc.text).blocked }),
      );
      const summary = summarizeObservations(reports);
      expect(summary.documents).toBe(150);
      expect(summary.ok).toBe(150);
      expect(summary.failed).toBe(0);
      const divergenceTotal =
        summary.divergence.agree + summary.divergence.p4Only + summary.divergence.legacyOnly;
      expect(divergenceTotal).toBe(150);

      // P4 aciona em todo Tier 1 e em nenhum negativo/review do replay.
      docs.forEach((doc, i) => {
        if (doc.stratum === 'tier1') expect(reports[i].actionTotal).toBeGreaterThan(0);
        if (doc.stratum === 'negativo' || doc.stratum === 'review') {
          expect(reports[i].actionTotal).toBe(0);
        }
        if (doc.stratum === 'review') expect(reports[i].reviewTotal).toBeGreaterThan(0);
      });

      // Relatório da rodada só com contadores (R2 do G4): nenhum valor.
      const serialized = JSON.stringify(summary);
      expect(serialized).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
      expect(serialized).not.toContain('@example');
      const byStratum: Record<string, Record<string, number>> = {};
      docs.forEach((doc, i) => {
        byStratum[doc.stratum] ??= { agree: 0, p4Only: 0, legacyOnly: 0 };
        const d = reports[i].divergence;
        if (d) byStratum[doc.stratum][d] += 1;
      });
      console.log(`shadow seed ${seed}`, serialized, JSON.stringify(byStratum));
    }
  });

  it('falha injetada no shadow não propaga nem bloqueia o caminho legado', () => {
    const text = 'registro CPF 529.982.247-25 ok';
    const legacyBefore = detectPII(text).blocked;
    const report = observePii(text, {
      legacyBlocked: legacyBefore,
      detect: () => {
        throw new Error('falha injetada');
      },
    });
    expect(report.ok).toBe(false);
    expect(report.errorCode).toBe('DETECTOR_ERROR');
    expect(detectPII(text).blocked).toBe(legacyBefore);
  });
});
