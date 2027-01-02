import { describe, expect, it } from 'vitest';
import { avaliarElegibilidade, type ContextoPush } from './pushElegibilidade.js';

const ok: ContextoPush = {
  severidade: 'P1', flagLigada: true, optIn: true,
  homologacaoAprovada: true, horaLocal: 14, ultimaMesmaChaveMinAtras: null,
};

describe('elegibilidade Web Push', () => {
  it('P0/P1 com flag+opt-in+homologação = elegível; P2/P3 nunca', () => {
    expect(avaliarElegibilidade(ok).elegivel).toBe(true);
    expect(avaliarElegibilidade({ ...ok, severidade: 'P0', horaLocal: 3 }).elegivel).toBe(true);
    expect(avaliarElegibilidade({ ...ok, severidade: 'P2' }).motivo).toBe('severidade-sem-push');
    expect(avaliarElegibilidade({ ...ok, severidade: 'P3' }).motivo).toBe('severidade-sem-push');
  });

  it('fail-closed: flag, homologação e opt-in são obrigatórios', () => {
    expect(avaliarElegibilidade({ ...ok, flagLigada: false }).motivo).toBe('flag-desligada');
    expect(avaliarElegibilidade({ ...ok, homologacaoAprovada: false }).motivo).toBe('sem-homologacao');
    expect(avaliarElegibilidade({ ...ok, optIn: false }).motivo).toBe('sem-opt-in');
  });

  it('dedup 30min e horário silencioso só segura P1', () => {
    expect(avaliarElegibilidade({ ...ok, ultimaMesmaChaveMinAtras: 5 }).motivo).toBe('duplicado');
    expect(avaliarElegibilidade({ ...ok, ultimaMesmaChaveMinAtras: 45 }).elegivel).toBe(true);
    expect(avaliarElegibilidade({ ...ok, horaLocal: 23 }).motivo).toBe('horario-silencioso');
  });
});
