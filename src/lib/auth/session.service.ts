/**
 * JWT Refresh Token Rotation (RTR) & Client Fingerprint Session Service
 * Bloqueador B-03: Rotação de Refresh Token e validação de impressão digital do cliente.
 * Squad 90 — Nera (Autenticação, Sessões e OAuth)
 *
 * Em caso de tentativa de reuso de um Refresh Token já consumido (indicativo de interceptação ou roubo),
 * toda a família de sessões do usuário é imediatamente revogada por segurança.
 *
 * ATENÇÃO (auditoria Onda 3, Agente 96): este serviço é IN-MEMORY (Map em processo) e, na baseline
 * auditada, NÃO está conectado a nenhuma rota de produção — o login/sessão real é o Better Auth
 * (src/lib/auth.ts, sessões persistidas em banco). Não use este serviço como store de sessão de
 * produção sem antes persistir tokens/famílias e compartilhar estado entre instâncias; em
 * multi-instância, rotação em uma instância é invisível para as demais.
 */

import { createHash, randomUUID } from 'node:crypto';
import { logger } from '../logger.js';

/**
 * FIX-AUTH-81: log é best-effort neste serviço. O alerta de reuso era
 * emitido ANTES de revokeFamily — um logger que lança (transporte
 * quebrado) propagava, a família nunca era revogada e o sucessor seguia
 * válido, desligando a detecção B-03 pelo próprio log. Falha de log nunca
 * impede revogação, criação de sessão nem troca o erro de segurança.
 */
function safeLog(level: 'info' | 'warn' | 'error', payload: object, message: string): void {
  try {
    logger[level](payload, message);
  } catch {
    // best-effort: o estado de segurança já foi (ou será) aplicado.
  }
}

export interface RefreshTokenRecord {
  tokenId: string;
  familyId: string;
  userId: string;
  organizationId: string;
  clientFingerprint: string;
  used: boolean;
  revoked: boolean;
  expiresAt: number;
}

export class TokenReuseDetectedError extends Error {
  public readonly familyId: string;
  public readonly userId: string;

  constructor(familyId: string, userId: string) {
    super(
      `Segurança B-03: Tentativa de reuso de Refresh Token detectada. Toda a família de sessões '${familyId}' foi imediatamente revogada.`,
    );
    this.name = 'TokenReuseDetectedError';
    this.familyId = familyId;
    this.userId = userId;
  }
}

export class FingerprintMismatchError extends Error {
  constructor() {
    super('Segurança B-03: Impressão digital do cliente incompatível com a sessão original.');
    this.name = 'FingerprintMismatchError';
  }
}

export class SessionService {
  // Map de tokenId -> RefreshTokenRecord
  private tokens = new Map<string, RefreshTokenRecord>();
  // Map de familyId -> Set de tokenIds pertencentes à família
  private families = new Map<string, Set<string>>();
  // Set de famílias revogadas
  private revokedFamilies = new Set<string>();
  // Throttle da varredura de tokens expirados (ver sweepExpired) — evita O(n) a cada operação.
  private lastSweepAt = 0;
  private static readonly SWEEP_INTERVAL_MS = 60_000;

  public static generateFingerprint(userAgent: string, ipAddress: string): string {
    // FIX-AUTH-59: a concatenação com separador era ambígua — ('a::b', 'c')
    // e ('a', 'b::c') geravam o MESMO fingerprint, e UA/IP vazios geravam um
    // fingerprint universal (hash de '::') compartilhado por qualquer cliente
    // sem os dois sinais, esvaziando a checagem de fingerprint da rotação.
    // Codificação JSON do par é inequívoca; sinal ausente/em branco falha na
    // geração (fail-closed), como as entradas obrigatórias de createSession.
    // Serviço in-memory não conectado a rota de produção: nenhum fingerprint
    // persistido depende do formato antigo.
    if (
      typeof userAgent !== 'string' ||
      userAgent.trim().length === 0 ||
      typeof ipAddress !== 'string' ||
      ipAddress.trim().length === 0
    ) {
      throw new Error(
        'SessionService: userAgent e ipAddress são obrigatórios para o fingerprint.',
      );
    }
    return createHash('sha256')
      .update(JSON.stringify([userAgent, ipAddress]))
      .digest('hex');
  }

  /**
   * FIX-AUTH-58: valida o ttl E o `expiresAt` resultante. A FIX-AUTH-54 já
   * rejeitava ttl NaN/Infinity/<=0, mas um ttl finito astronômico (ex.:
   * 1e308) transbordava em `ttlSeconds * 1000` para Infinity — o token
   * nascia com `expiresAt` infinito, nunca expirava e nunca saía no sweep,
   * o mesmo efeito do ttl Infinity rejeitado. Teto de ttl em si segue
   * decisão de produto; aqui só o transbordo é barrado.
   */
  private static expiresAtFromTtl(ttlSeconds: number): number {
    const expiresAt = Date.now() + ttlSeconds * 1000;
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0 || !Number.isFinite(expiresAt)) {
      throw new Error('SessionService: ttlSeconds deve ser um número positivo.');
    }
    return expiresAt;
  }

  /**
   * Cria uma nova sessão inicial com uma nova família de tokens.
   */
  public createSession(
    userId: string,
    organizationId: string,
    clientFingerprint: string,
    ttlSeconds: number = 7 * 24 * 3600, // 7 dias
  ): { accessToken: string; refreshToken: string; familyId: string } {
    // FIX-AUTH-59: em branco conta como ausente — fingerprint só de espaços
    // seria outro valor universal compartilhado entre clientes distintos.
    if (
      ![userId, organizationId, clientFingerprint].every(
        (value) => typeof value === 'string' && value.trim().length > 0,
      )
    ) {
      throw new Error(
        'SessionService: userId, organizationId e clientFingerprint são obrigatórios.',
      );
    }
    const expiresAt = SessionService.expiresAtFromTtl(ttlSeconds);

    this.maybeSweepExpired();

    const familyId = randomUUID();
    const refreshToken = randomUUID();
    const accessToken = `act_${randomUUID()}`;

    const record: RefreshTokenRecord = {
      tokenId: refreshToken,
      familyId,
      userId,
      organizationId,
      clientFingerprint,
      used: false,
      revoked: false,
      expiresAt,
    };

    this.tokens.set(refreshToken, record);
    this.families.set(familyId, new Set([refreshToken]));

    safeLog(
      'info',
      { userId, organizationId, familyId },
      'SessionService: Nova sessão criada com família de tokens inicializada.',
    );

    return { accessToken, refreshToken, familyId };
  }

  /**
   * Executa a rotação de refresh token com detecção estrita de reuso.
   */
  public rotateRefreshToken(
    providedRefreshToken: string,
    currentFingerprint: string,
    ttlSeconds: number = 7 * 24 * 3600,
  ): { accessToken: string; refreshToken: string; familyId: string } {
    this.maybeSweepExpired();

    const record = this.tokens.get(providedRefreshToken);

    if (!record) {
      throw new Error('Refresh Token inválido ou não encontrado.');
    }

    // Se a família já foi revogada anteriormente
    if (this.revokedFamilies.has(record.familyId) || record.revoked) {
      throw new Error('Sessão revogada.');
    }

    // DETECÇÃO CRÍTICA DE REUSO (B-03): Token já havia sido consumido antes!
    // FIX-AUTH-62: reuso é checado ANTES da expiração. O sucessor nasce com
    // ttl fresco e vive além do predecessor; replay do token consumido após
    // ele expirar (família ainda viva) caía em "expirado" e NÃO revogava a
    // família — a janela normal da rotação desligava a detecção.
    if (record.used) {
      safeLog(
        'error',
        { familyId: record.familyId, userId: record.userId, tokenId: record.tokenId },
        'ALERTA DE SEGURANÇA: Reuso de Refresh Token detectado! Revogando toda a família de sessões.',
      );
      this.revokeFamily(record.familyId);
      throw new TokenReuseDetectedError(record.familyId, record.userId);
    }

    // Se o token já expirou (depois do reuso: token consumido expirado é
    // evidência de interceptação, não só um token velho — FIX-AUTH-62).
    if (Date.now() > record.expiresAt) {
      throw new Error('Refresh Token expirado.');
    }

    // VALIDAÇÃO DE FINGERPRINT DO CLIENTE
    if (record.clientFingerprint !== currentFingerprint) {
      safeLog(
        'warn',
        { familyId: record.familyId, userId: record.userId },
        'ALERTA: Fingerprint mismatch no refresh de token.',
      );
      throw new FingerprintMismatchError();
    }

    // FIX-AUTH-54/58: mesmo ttl validado em createSession (inclusive o
    // transbordo de ttl finito astronômico para expiresAt Infinity). Sem
    // isto, NaN/Infinity gerava token que nunca expira e ttl <= 0 consumia
    // o token emitindo um substituto já expirado. Validar antes de marcar
    // used: ttl inválido não consome o token do dono legítimo.
    const expiresAt = SessionService.expiresAtFromTtl(ttlSeconds);

    // Marca o token anterior como CONSUMIDO (used = true)
    record.used = true;

    // Emite o novo refresh token na mesma família
    const newRefreshToken = randomUUID();
    const newAccessToken = `act_${randomUUID()}`;

    const newRecord: RefreshTokenRecord = {
      tokenId: newRefreshToken,
      familyId: record.familyId,
      userId: record.userId,
      organizationId: record.organizationId,
      clientFingerprint: currentFingerprint,
      used: false,
      revoked: false,
      expiresAt,
    };

    this.tokens.set(newRefreshToken, newRecord);
    this.families.get(record.familyId)?.add(newRefreshToken);

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      familyId: record.familyId,
    };
  }

  /**
   * Revoga imediatamente todos os tokens vinculados à família especificada.
   */
  public revokeFamily(familyId: string): void {
    // FIX-AUTH-68: família desconhecida/em branco não registra revogação.
    // Sem token para revogar, a marca em `revokedFamilies` era eterna: o
    // sweep só remove a marca de famílias presentes em `families`, então
    // cada ID distinto (nunca existiu ou já saiu no sweep) vazava uma
    // entrada sem teto — mesmo padrão de crescimento da FIX-AUTH-67.
    // Família conhecida revoga normalmente; ID de família é UUID gerado
    // aqui, não há pré-revogação legítima de família ainda inexistente.
    const tokenIds = this.families.get(familyId);
    if (!tokenIds) return;
    this.revokedFamilies.add(familyId);
    for (const id of tokenIds) {
      const token = this.tokens.get(id);
      if (token) {
        token.revoked = true;
      }
    }
  }

  public isFamilyRevoked(familyId: string): boolean {
    return this.revokedFamilies.has(familyId);
  }

  /**
   * Remove tokens expirados dos Maps em memória. Sem isto, `tokens`/`families`/
   * `revokedFamilies` cresciam sem limite em um processo longevo (cada refresh emite um token
   * novo e o antigo, já `used`, nunca era removido) — memory leak em serviço de longa duração.
   * Seguro: um token expirado já é rejeitado por `rotateRefreshToken` antes desta limpeza, e uma
   * família sem nenhum token restante não pode mais ser rotacionada, então a marca de revogação
   * dela pode sair junto.
   */
  public sweepExpired(): void {
    const now = Date.now();
    // FIX-AUTH-62: token consumido de família ainda viva é a evidência da
    // detecção de reuso — apagá-lo no sweep destruía a detecção do replay
    // pós-expiração. Retém enquanto houver token não expirado na família;
    // família toda expirada limpa tudo (limite de memória preservado).
    const liveFamilies = new Set<string>();
    for (const record of this.tokens.values()) {
      if (record.expiresAt > now) liveFamilies.add(record.familyId);
    }
    for (const [tokenId, record] of this.tokens) {
      if (record.expiresAt <= now && !(record.used && liveFamilies.has(record.familyId))) {
        this.tokens.delete(tokenId);
        this.families.get(record.familyId)?.delete(tokenId);
      }
    }
    for (const [familyId, tokenIds] of this.families) {
      if (tokenIds.size === 0) {
        this.families.delete(familyId);
        this.revokedFamilies.delete(familyId);
      }
    }
    this.lastSweepAt = now;
  }

  private maybeSweepExpired(): void {
    if (Date.now() - this.lastSweepAt >= SessionService.SWEEP_INTERVAL_MS) {
      this.sweepExpired();
    }
  }

  public reset(): void {
    this.tokens.clear();
    this.families.clear();
    this.revokedFamilies.clear();
    this.lastSweepAt = 0;
  }
}

export const sessionService = new SessionService();
