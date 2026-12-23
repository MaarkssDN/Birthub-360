import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../../logger.js', () => ({
  logger: { info: mocks.info, warn: mocks.warn, error: mocks.error },
}));

import {
  FingerprintMismatchError,
  SessionService,
  TokenReuseDetectedError,
} from '../session.service.js';

// Testes do Agente 96 (Nera) — Onda 3. Complementam tests/unit/lib/auth/sessionService.test.ts
// (que cobre RTR/reuso/fingerprint) com os casos de borda corrigidos nesta onda: expiração,
// validação de entrada, fingerprint que NÃO consome o token, e a varredura de expirados
// (memory leak em Maps in-memory).

describe('SessionService — casos de borda (Onda 3, Agente 96)', () => {
  let service: SessionService;
  const fp = SessionService.generateFingerprint('UA-Test', '10.0.0.1');
  const fpOther = SessionService.generateFingerprint('UA-Outro', '10.0.0.2');

  beforeEach(() => {
    mocks.info.mockReset();
    mocks.warn.mockReset();
    mocks.error.mockReset();
    service = new SessionService();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejeita refresh token expirado', () => {
    const session = service.createSession('u1', 'org1', fp, 30); // 30s
    // Avanço < SWEEP_INTERVAL_MS (60s): o token expirou mas a varredura ainda não rodou,
    // então a rejeição vem da checagem de expiresAt ("expirado"), não do sweep ("inválido").
    vi.setSystemTime(Date.now() + 45_000);
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow(
      'Refresh Token expirado.',
    );
  });

  it('rejeita token de família já revogada mesmo com fingerprint correto', () => {
    const session = service.createSession('u1', 'org1', fp);
    service.revokeFamily(session.familyId);
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow('Sessão revogada.');
  });

  it('fingerprint divergente NÃO consome o token — dono legítimo ainda consegue rotacionar', () => {
    const session = service.createSession('u1', 'org1', fp);
    expect(() => service.rotateRefreshToken(session.refreshToken, fpOther)).toThrow(
      FingerprintMismatchError,
    );
    // O token continua válido para o fingerprint original (não foi marcado used).
    const rotated = service.rotateRefreshToken(session.refreshToken, fp);
    expect(rotated.familyId).toBe(session.familyId);
  });

  it('reuso de token consumido revoga a família inteira (detecção B-03)', () => {
    const session = service.createSession('u1', 'org1', fp);
    const rotated = service.rotateRefreshToken(session.refreshToken, fp);
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow(
      TokenReuseDetectedError,
    );
    expect(service.isFamilyRevoked(session.familyId)).toBe(true);
    expect(() => service.rotateRefreshToken(rotated.refreshToken, fp)).toThrow('Sessão revogada.');
  });

  it('createSession valida entradas obrigatórias e ttl', () => {
    expect(() => service.createSession('', 'org1', fp)).toThrow();
    expect(() => service.createSession('u1', '', fp)).toThrow();
    expect(() => service.createSession('u1', 'org1', '')).toThrow();
    expect(() => service.createSession('u1', 'org1', fp, 0)).toThrow();
    expect(() => service.createSession('u1', 'org1', fp, -5)).toThrow();
    expect(() => service.createSession('u1', 'org1', fp, Number.NaN)).toThrow();
  });

  it('rotateRefreshToken valida ttl sem consumir o token (FIX-AUTH-54)', () => {
    const session = service.createSession('u1', 'org1', fp);
    // NaN/Infinity geraria expiresAt NaN/Infinity (nunca expira); <= 0 emitiria
    // substituto já expirado consumindo o token válido.
    for (const ttl of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => service.rotateRefreshToken(session.refreshToken, fp, ttl)).toThrow(
        'SessionService: ttlSeconds deve ser um número positivo.',
      );
    }
    // Nenhuma tentativa inválida consumiu o token nem revogou a família.
    expect(service.isFamilyRevoked(session.familyId)).toBe(false);
    const rotated = service.rotateRefreshToken(session.refreshToken, fp, 3600);
    expect(rotated.familyId).toBe(session.familyId);
    expect(rotated.refreshToken).not.toBe(session.refreshToken);
  });

  it('ttl finito astronômico que transborda expiresAt é rejeitado sem consumir (FIX-AUTH-58)', () => {
    // 1e308 é finito e positivo (passava na FIX-AUTH-54), mas 1e308 * 1000
    // transborda para Infinity: token com expiresAt infinito, nunca expira
    // e nunca sai no sweep — mesmo efeito do ttl Infinity já rejeitado.
    expect(() => service.createSession('u1', 'org1', fp, 1e308)).toThrow(
      'SessionService: ttlSeconds deve ser um número positivo.',
    );
    const session = service.createSession('u1', 'org1', fp);
    expect(() => service.rotateRefreshToken(session.refreshToken, fp, 1e308)).toThrow(
      'SessionService: ttlSeconds deve ser um número positivo.',
    );
    // A tentativa inválida não consumiu o token nem revogou a família.
    expect(service.isFamilyRevoked(session.familyId)).toBe(false);
    const rotated = service.rotateRefreshToken(session.refreshToken, fp, 3600);
    expect(rotated.familyId).toBe(session.familyId);
  });

  it('fingerprint sem ambiguidade de separador e sem sinal vazio universal (FIX-AUTH-59)', () => {
    // Com concatenação 'ua::ip', os dois pares abaixo colidiam no mesmo hash.
    expect(SessionService.generateFingerprint('a::b', 'c')).not.toBe(
      SessionService.generateFingerprint('a', 'b::c'),
    );
    // Determinístico para o mesmo par.
    expect(SessionService.generateFingerprint('UA-Test', '10.0.0.1')).toBe(fp);
    // UA/IP ausentes ou em branco não geram fingerprint universal.
    for (const [ua, ip] of [
      ['', '10.0.0.1'],
      ['   ', '10.0.0.1'],
      ['UA-Test', ''],
      ['UA-Test', '   '],
      ['', ''],
    ] as const) {
      expect(() => SessionService.generateFingerprint(ua, ip)).toThrow(
        'SessionService: userAgent e ipAddress são obrigatórios para o fingerprint.',
      );
    }
    // Entrada obrigatória só de espaços conta como ausente em createSession.
    expect(() => service.createSession('  ', 'org1', fp)).toThrow();
    expect(() => service.createSession('u1', '  ', fp)).toThrow();
    expect(() => service.createSession('u1', 'org1', '   ')).toThrow();
  });

  it('reuso após o predecessor expirar (sucessor vivo) revoga a família (FIX-AUTH-62)', () => {
    const session = service.createSession('u1', 'org1', fp, 60); // predecessor: 60s
    vi.setSystemTime(Date.now() + 30_000);
    const rotated = service.rotateRefreshToken(session.refreshToken, fp, 3600);
    // Predecessor expirado, sucessor vivo: replay não pode cair em
    // "expirado" sem revogar, nem o sweep pode apagar a evidência.
    vi.setSystemTime(Date.now() + 31_000);
    service.sweepExpired();
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow(
      TokenReuseDetectedError,
    );
    expect(service.isFamilyRevoked(session.familyId)).toBe(true);
    expect(() => service.rotateRefreshToken(rotated.refreshToken, fp)).toThrow('Sessão revogada.');
    // Família toda expirada: sweep limpa tudo (memória limitada) e o
    // replay vira só "inválido", sem família viva para proteger.
    vi.setSystemTime(Date.now() + 3_600_000);
    service.sweepExpired();
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow(
      'Refresh Token inválido ou não encontrado.',
    );
  });

  it('sweepExpired remove tokens expirados e libera a família vazia', () => {
    const session = service.createSession('u1', 'org1', fp, 60);
    service.revokeFamily(session.familyId); // família revogada + token expirado depois
    vi.setSystemTime(Date.now() + 61_000);

    service.sweepExpired();

    // Token expirado some do store: agora é "inválido", não "expirado".
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow(
      'Refresh Token inválido ou não encontrado.',
    );
  });

  it('revogar família desconhecida/em branco não registra revogação eterna (FIX-AUTH-68)', () => {
    // ID que nunca existiu (ou já saiu no sweep) não tem token para revogar:
    // registrar a marca criava entrada em revokedFamilies que o sweep nunca
    // removia (ele só limpa famílias presentes em `families`) — crescimento
    // sem teto a cada ID distinto, mesmo padrão da FIX-AUTH-67.
    service.revokeFamily('familia-que-nunca-existiu');
    service.revokeFamily('');
    service.revokeFamily('   ');
    expect(service.isFamilyRevoked('familia-que-nunca-existiu')).toBe(false);
    expect(service.isFamilyRevoked('')).toBe(false);
    expect(service.isFamilyRevoked('   ')).toBe(false);

    // Família conhecida segue revogando normalmente.
    const session = service.createSession('u1', 'org1', fp, 60);
    service.revokeFamily(session.familyId);
    expect(service.isFamilyRevoked(session.familyId)).toBe(true);
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow('Sessão revogada.');

    // Depois que a família expira e o sweep a remove, revogar de novo não
    // recria a marca eterna.
    vi.setSystemTime(Date.now() + 61_000);
    service.sweepExpired();
    service.revokeFamily(session.familyId);
    expect(service.isFamilyRevoked(session.familyId)).toBe(false);
  });

  it('logger que lança não impede revogação no reuso nem derruba a sessão (FIX-AUTH-81)', () => {
    // O alerta de reuso era logado ANTES de revokeFamily: logger quebrado
    // (transporte) propagava, a família nunca era revogada e o sucessor do
    // atacante seguia válido — a detecção B-03 desligava pelo log.
    const broken = () => {
      throw new Error('transporte de log quebrado');
    };
    mocks.info.mockImplementation(broken);
    const session = service.createSession('u1', 'org1', fp);
    const rotated = service.rotateRefreshToken(session.refreshToken, fp);
    mocks.error.mockImplementation(broken);
    expect(() => service.rotateRefreshToken(session.refreshToken, fp)).toThrow(
      TokenReuseDetectedError,
    );
    expect(service.isFamilyRevoked(session.familyId)).toBe(true);
    expect(() => service.rotateRefreshToken(rotated.refreshToken, fp)).toThrow('Sessão revogada.');
    // Fingerprint divergente com logger quebrado segue FingerprintMismatchError.
    const other = service.createSession('u2', 'org1', fp);
    mocks.warn.mockImplementation(broken);
    expect(() => service.rotateRefreshToken(other.refreshToken, fpOther)).toThrow(
      FingerprintMismatchError,
    );
  });

  it('sweepExpired não remove tokens ainda válidos nem famílias ativas', () => {
    const session = service.createSession('u1', 'org1', fp, 3600);
    vi.setSystemTime(Date.now() + 30_000); // ainda dentro do ttl
    service.sweepExpired();
    const rotated = service.rotateRefreshToken(session.refreshToken, fp);
    expect(rotated.familyId).toBe(session.familyId);
    expect(service.isFamilyRevoked(session.familyId)).toBe(false);
  });
});
