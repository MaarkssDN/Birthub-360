import { describe, expect, it } from 'vitest';
import { buildDailyCallSeries, clampDailyCallDays, saoPauloDateKey } from '../dailyCalls.js';

describe('clampDailyCallDays', () => {
  it('usa 30 como padrão para ausente ou inválido', () => {
    expect(clampDailyCallDays(undefined)).toBe(30);
    expect(clampDailyCallDays('abc')).toBe(30);
    expect(clampDailyCallDays('')).toBe(30);
  });

  it('clampa para a faixa 1–90', () => {
    expect(clampDailyCallDays('0')).toBe(1);
    expect(clampDailyCallDays('-5')).toBe(1);
    expect(clampDailyCallDays('7')).toBe(7);
    expect(clampDailyCallDays('365')).toBe(90);
  });

  it('teto exato de 90 dias é aceito', () => {
    expect(clampDailyCallDays('90')).toBe(90);
    expect(clampDailyCallDays('91')).toBe(90);
  });

  it('mínimo exato de 1 dia é aceito', () => {
    expect(clampDailyCallDays('1')).toBe(1);
    expect(clampDailyCallDays(1)).toBe(1);
  });

  it('dois dias é aceito', () => {
    expect(clampDailyCallDays('2')).toBe(2);
  });

  it('trunca fração em vez de arredondar janela', () => {
    expect(clampDailyCallDays(7.9)).toBe(7);
  });
});

describe('saoPauloDateKey', () => {
  it('usa o dia civil de São Paulo, não o dia UTC', () => {
    // 02:30 UTC = 23:30 do dia anterior em America/Sao_Paulo (UTC-3).
    expect(saoPauloDateKey(new Date('2026-12-13T02:30:00.000Z'))).toBe('2026-12-12');
    expect(saoPauloDateKey(new Date('2026-12-13T03:30:00.000Z'))).toBe('2026-12-13');
  });
});

describe('buildDailyCallSeries', () => {
  const now = new Date('2026-12-12T15:00:00.000Z'); // 12:00 em São Paulo

  it('preenche com zero os dias sem chamada e termina hoje (SP)', () => {
    const series = buildDailyCallSeries([{ date: '2026-12-11', calls: 4 }], 3, now);
    expect(series).toEqual([
      { date: '2026-12-10', calls: 0 },
      { date: '2026-12-11', calls: 4 },
      { date: '2026-12-12', calls: 0 },
    ]);
  });

  it('ignora linhas fora da janela e soma datas repetidas', () => {
    const series = buildDailyCallSeries(
      [
        { date: '2026-11-01', calls: 99 },
        { date: '2026-12-12', calls: 2 },
        { date: '2026-12-12', calls: 3 },
        { date: '2026-12-12', calls: 0 },
      ],
      2,
      now,
    );
    expect(series).toEqual([
      { date: '2026-12-11', calls: 0 },
      { date: '2026-12-12', calls: 5 },
    ]);
  });

  it('respeita a fronteira do fuso ao definir o último dia', () => {
    const lateNightUtc = new Date('2026-12-13T02:30:00.000Z');
    const series = buildDailyCallSeries([], 1, lateNightUtc);
    expect(series).toEqual([{ date: '2026-12-12', calls: 0 }]);
  });

  // R2 do G4 (Silas): virada de dia em America/Sao_Paulo.
  it('meia-noite exata de SP (03:00 UTC) já é o dia novo; 02:59:59 UTC ainda é o anterior', () => {
    expect(saoPauloDateKey(new Date('2026-12-13T02:59:59.000Z'))).toBe('2026-12-12');
    expect(saoPauloDateKey(new Date('2026-12-13T03:00:00.000Z'))).toBe('2026-12-13');
  });

  it('janela atravessa a virada de ano sem buraco nem duplicar dia', () => {
    const newYearSp = new Date('2027-01-01T04:00:00.000Z'); // 01:00 SP de 01/01/2027
    const series = buildDailyCallSeries([{ date: '2026-12-31', calls: 2 }], 3, newYearSp);
    expect(series).toEqual([
      { date: '2026-12-30', calls: 0 },
      { date: '2026-12-31', calls: 2 },
      { date: '2027-01-01', calls: 0 },
    ]);
  });
});
