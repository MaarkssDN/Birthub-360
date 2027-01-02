import { describe, expect, it } from 'vitest';
import { assessExtractionCompleteness, assessSyncHealth } from '../syncCompleteness.js';

const MIN = 60_000;
const NOW = new Date('2027-01-02T12:00:00.000Z');

describe('assessExtractionCompleteness (B-12)', () => {
  it('completa provada: esgotou, total bate, sem cursor', () => {
    const r = assessExtractionCompleteness({
      pagesExhausted: true, cancelled: false, received: 1250, expectedTotal: 1250, nextStart: null,
    });
    expect(r).toMatchObject({ status: 'complete', completeness: 'proven', canAdvanceCheckpoint: true, reasons: [] });
  });

  it('total divergente nunca vira definitiva, mesmo esgotando páginas', () => {
    const r = assessExtractionCompleteness({
      pagesExhausted: true, cancelled: false, received: 900, expectedTotal: 1250, nextStart: null,
    });
    expect(r.status).toBe('partial');
    expect(r.completeness).toBe('unproven');
    expect(r.reasons).toContain('total-mismatch');
    expect(r.canAdvanceCheckpoint).toBe(false);
  });

  it('página vazia com next é parcial retomável do cursor', () => {
    const r = assessExtractionCompleteness({
      pagesExhausted: true, cancelled: false, received: 50, expectedTotal: null,
      nextStart: 50, emptyPageWithNext: true,
    });
    expect(r.status).toBe('partial');
    expect(r.reasons).toEqual(expect.arrayContaining(['empty-page-with-next', 'cursor-pending']));
    expect(r.resumable).toBe(true);
    expect(r.resumeCursor).toBe(50);
  });

  it('teto de páginas é parcial e não avança checkpoint', () => {
    const r = assessExtractionCompleteness({
      pagesExhausted: false, cancelled: false, received: 25_000, nextStart: 25_000,
    });
    expect(r.reasons).toContain('page-cap');
    expect(r.canAdvanceCheckpoint).toBe(false);
    expect(r.resumable).toBe(true);
  });

  it('cancelada é parcial não retomável por este caminho', () => {
    const r = assessExtractionCompleteness({
      pagesExhausted: false, cancelled: true, received: 10, nextStart: 50,
    });
    expect(r.reasons).toContain('cancelled');
    expect(r.resumable).toBe(false);
  });

  it('sem total informado, esgotar páginas prova completude', () => {
    const r = assessExtractionCompleteness({
      pagesExhausted: true, cancelled: false, received: 0, expectedTotal: null, nextStart: null,
    });
    expect(r.completeness).toBe('proven');
  });
});

describe('assessSyncHealth (B-11)', () => {
  it('uma regra falhando todo tick alerta na 3ª falha (não espera 5/15min)', () => {
    const r = assessSyncHealth({
      consecutiveFailures: 3, lastSuccessAt: new Date(NOW.getTime() - 45 * MIN),
      now: NOW, expectedIntervalMs: 15 * MIN,
    });
    expect(r.alert).toBe(true);
    expect(r.severity).toBe('p1');
    expect(r.reasons).toContain('repeated-failure');
  });

  it('silêncio sem erro novo alerta por ausência de sucesso', () => {
    const r = assessSyncHealth({
      consecutiveFailures: 0, lastSuccessAt: new Date(NOW.getTime() - 31 * MIN),
      now: NOW, expectedIntervalMs: 15 * MIN,
    });
    expect(r.reasons).toContain('stale-no-success');
    expect(r.severity).toBe('p1');
  });

  it('varredura parcial é p2, não sucesso silencioso', () => {
    const r = assessSyncHealth({
      consecutiveFailures: 0, lastSuccessAt: NOW, now: NOW,
      expectedIntervalMs: 15 * MIN, lastScanPartial: true,
    });
    expect(r).toMatchObject({ alert: true, severity: 'p2', reasons: ['partial-scan'] });
  });

  it('saudável não alerta', () => {
    const r = assessSyncHealth({
      consecutiveFailures: 1, lastSuccessAt: new Date(NOW.getTime() - 10 * MIN),
      now: NOW, expectedIntervalMs: 15 * MIN,
    });
    expect(r).toMatchObject({ alert: false, severity: null, reasons: [] });
  });

  it('nunca sucedeu e já falhou: alerta', () => {
    const r = assessSyncHealth({
      consecutiveFailures: 1, lastSuccessAt: null, now: NOW, expectedIntervalMs: 15 * MIN,
    });
    expect(r.reasons).toContain('never-succeeded');
    expect(r.lastSuccessAgeMs).toBeNull();
  });
});
