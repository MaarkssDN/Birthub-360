/**
 * Gate biométrico mobile (N79 — Agente 88 Sasha, Squad 80).
 *
 * Estado real (main): não há plugin nativo de biometria/Keystore instalado
 * (ver storage.ts, PEND-186). Este módulo é o núcleo de política — puro e
 * testável — atrás de uma porta (`BiometricAuthenticatorPort`) que o plugin
 * Capacitor (decisão/dependência do 81 Enzo + aprovação do 00, §15) vai
 * implementar. Sem plugin, a porta padrão é `createUnavailableBiometricPort`:
 * indisponível de verdade, nunca sucesso fabricado.
 *
 * Regras de segurança:
 * - Dado biométrico nunca sai do aparelho nem é armazenado aqui; persiste-se
 *   só o metadado de cadastro (userId/tenantId/datas/contador) no backend
 *   seguro existente (estruturalmente compatível com SecureStorageBackend).
 * - Cadastro só após login por senha recente e com prova biométrica.
 * - Desbloqueio vinculado a userId+tenantId: outro usuário/tenant apaga o
 *   cadastro e exige senha (biometria de um cliente nunca abre outro).
 * - Falha conta e bloqueia temporariamente (contador persistido, sobrevive a
 *   restart quando o backend é nativo); cancelamento não conta como falha.
 * - Senha é sempre o fallback: o gate nunca prende o usuário fora da conta.
 * - Biometria alterada/removida no aparelho, troca de senha, logout e
 *   expiração invalidam o cadastro — exige senha e novo cadastro.
 */

export const BIOMETRIC_ENROLLMENT_KEY = 'bh360_biometric_enrollment_v1';

export type BiometryType = 'face' | 'fingerprint' | 'iris' | 'unknown';

export type BiometricUnavailableReason =
  | 'plugin-nao-instalado'
  | 'hardware-indisponivel'
  | 'biometria-nao-cadastrada'
  | 'biometria-alterada'
  | 'permissao-negada';

export type BiometricErrorCode =
  | 'auth-failed'
  | 'user-cancel'
  | 'system-cancel'
  | 'device-lockout'
  | 'biometria-alterada'
  | 'biometria-nao-cadastrada'
  | 'indisponivel';

export interface BiometricAvailability {
  available: boolean;
  biometryType?: BiometryType;
  reason?: BiometricUnavailableReason;
}

export interface BiometricAuthResult {
  success: boolean;
  errorCode?: BiometricErrorCode;
}

/** Porta do plugin nativo (Face ID/Touch ID/Android BiometricPrompt). */
export interface BiometricAuthenticatorPort {
  isAvailable(): Promise<BiometricAvailability>;
  authenticate(params: { reason: string }): Promise<BiometricAuthResult>;
}

/** Porta honesta enquanto o plugin nativo não existe: nunca autentica. */
export function createUnavailableBiometricPort(): BiometricAuthenticatorPort {
  return {
    async isAvailable() {
      return { available: false, reason: 'plugin-nao-instalado' };
    },
    async authenticate() {
      return { success: false, errorCode: 'indisponivel' };
    },
  };
}

/** Estruturalmente compatível com SecureStorageBackend de storage.ts. */
export interface BiometricEnrollmentBackend {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface BiometricGatePolicy {
  /** Janela máxima entre login por senha e cadastro biométrico. */
  enrollPasswordWindowMs: number;
  /** Validade máxima do cadastro sem novo login por senha. */
  maxEnrollmentAgeMs: number;
  /** Falhas seguidas antes do bloqueio temporário. */
  maxFailedAttempts: number;
  /** Duração do bloqueio temporário após estourar as falhas. */
  lockoutMs: number;
  /** Carência em background antes de exigir desbloqueio ao voltar. */
  backgroundGraceMs: number;
}

export const DEFAULT_BIOMETRIC_POLICY: BiometricGatePolicy = {
  enrollPasswordWindowMs: 5 * 60 * 1000,
  maxEnrollmentAgeMs: 7 * 24 * 60 * 60 * 1000,
  maxFailedAttempts: 3,
  lockoutMs: 5 * 60 * 1000,
  backgroundGraceMs: 30 * 1000,
};

interface EnrollmentRecord {
  userId: string;
  tenantId: string;
  enrolledAt: number;
  lastPasswordAuthAt: number;
  failedAttempts: number;
  lockedUntil: number | null;
}

export type EnrollResult =
  | { status: 'cadastrado' }
  | {
      status: 'recusado';
      motivo: 'senha-nao-recente' | 'indisponivel' | 'prova-biometrica-falhou';
    };

export type UnlockResult =
  | { status: 'desbloqueado' }
  | { status: 'cancelado'; fallbackSenha: true }
  | {
      status: 'falha';
      tentativasRestantes: number;
      fallbackSenha: true;
    }
  | {
      status: 'bloqueado-temporariamente';
      retryAfterMs: number;
      fallbackSenha: true;
    }
  | {
      status: 'senha-necessaria';
      motivo:
        | 'nao-cadastrado'
        | 'outro-usuario-ou-tenant'
        | 'cadastro-expirado'
        | 'biometria-alterada'
        | 'indisponivel';
      fallbackSenha: true;
    };

export class BiometricGate {
  private readonly port: BiometricAuthenticatorPort;
  private readonly backend: BiometricEnrollmentBackend;
  private readonly policy: BiometricGatePolicy;
  private readonly now: () => number;

  constructor(
    port: BiometricAuthenticatorPort,
    backend: BiometricEnrollmentBackend,
    policy: Partial<BiometricGatePolicy> = {},
    now: () => number = () => Date.now(),
  ) {
    this.port = port;
    this.backend = backend;
    this.policy = { ...DEFAULT_BIOMETRIC_POLICY, ...policy };
    this.now = now;
  }

  private async load(): Promise<EnrollmentRecord | null> {
    const raw = await this.backend.getItem(BIOMETRIC_ENROLLMENT_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<EnrollmentRecord>;
      if (
        typeof parsed.userId !== 'string' ||
        typeof parsed.tenantId !== 'string' ||
        typeof parsed.enrolledAt !== 'number' ||
        typeof parsed.lastPasswordAuthAt !== 'number'
      ) {
        await this.disable();
        return null;
      }
      return {
        userId: parsed.userId,
        tenantId: parsed.tenantId,
        enrolledAt: parsed.enrolledAt,
        lastPasswordAuthAt: parsed.lastPasswordAuthAt,
        failedAttempts: parsed.failedAttempts ?? 0,
        lockedUntil: parsed.lockedUntil ?? null,
      };
    } catch {
      await this.disable();
      return null;
    }
  }

  private async save(record: EnrollmentRecord): Promise<void> {
    await this.backend.setItem(BIOMETRIC_ENROLLMENT_KEY, JSON.stringify(record));
  }

  /** Apaga o cadastro (logout, troca de senha, revogação). Idempotente. */
  async disable(): Promise<void> {
    await this.backend.removeItem(BIOMETRIC_ENROLLMENT_KEY);
  }

  async isEnrolledFor(userId: string, tenantId: string): Promise<boolean> {
    const record = await this.load();
    return record?.userId === userId && record?.tenantId === tenantId;
  }

  async enroll(params: {
    userId: string;
    tenantId: string;
    passwordAuthenticatedAt: number;
  }): Promise<EnrollResult> {
    const now = this.now();
    if (now - params.passwordAuthenticatedAt > this.policy.enrollPasswordWindowMs) {
      return { status: 'recusado', motivo: 'senha-nao-recente' };
    }
    const availability = await this.port.isAvailable();
    if (!availability.available) {
      return { status: 'recusado', motivo: 'indisponivel' };
    }
    const proof = await this.port.authenticate({
      reason: 'Confirme sua identidade para ativar o desbloqueio biométrico',
    });
    if (!proof.success) {
      return { status: 'recusado', motivo: 'prova-biometrica-falhou' };
    }
    await this.save({
      userId: params.userId,
      tenantId: params.tenantId,
      enrolledAt: now,
      lastPasswordAuthAt: params.passwordAuthenticatedAt,
      failedAttempts: 0,
      lockedUntil: null,
    });
    return { status: 'cadastrado' };
  }

  /** Login por senha bem-sucedido renova a validade do cadastro do mesmo dono. */
  async markPasswordAuthenticated(userId: string, tenantId: string): Promise<void> {
    const record = await this.load();
    if (!record || record.userId !== userId || record.tenantId !== tenantId) return;
    record.lastPasswordAuthAt = this.now();
    record.failedAttempts = 0;
    record.lockedUntil = null;
    await this.save(record);
  }

  async unlock(params: { userId: string; tenantId: string }): Promise<UnlockResult> {
    const now = this.now();
    const record = await this.load();
    if (!record) {
      return { status: 'senha-necessaria', motivo: 'nao-cadastrado', fallbackSenha: true };
    }
    if (record.userId !== params.userId || record.tenantId !== params.tenantId) {
      await this.disable();
      return {
        status: 'senha-necessaria',
        motivo: 'outro-usuario-ou-tenant',
        fallbackSenha: true,
      };
    }
    if (now - record.lastPasswordAuthAt > this.policy.maxEnrollmentAgeMs) {
      await this.disable();
      return { status: 'senha-necessaria', motivo: 'cadastro-expirado', fallbackSenha: true };
    }
    if (record.lockedUntil !== null && record.lockedUntil > now) {
      return {
        status: 'bloqueado-temporariamente',
        retryAfterMs: record.lockedUntil - now,
        fallbackSenha: true,
      };
    }

    const availability = await this.port.isAvailable();
    if (!availability.available) {
      if (
        availability.reason === 'biometria-alterada' ||
        availability.reason === 'biometria-nao-cadastrada'
      ) {
        await this.disable();
        return {
          status: 'senha-necessaria',
          motivo: 'biometria-alterada',
          fallbackSenha: true,
        };
      }
      return { status: 'senha-necessaria', motivo: 'indisponivel', fallbackSenha: true };
    }

    const result = await this.port.authenticate({
      reason: 'Desbloqueie o Birthub 360',
    });
    if (result.success) {
      record.failedAttempts = 0;
      record.lockedUntil = null;
      await this.save(record);
      return { status: 'desbloqueado' };
    }

    switch (result.errorCode) {
      case 'user-cancel':
      case 'system-cancel':
        return { status: 'cancelado', fallbackSenha: true };
      case 'biometria-alterada':
      case 'biometria-nao-cadastrada':
        await this.disable();
        return {
          status: 'senha-necessaria',
          motivo: 'biometria-alterada',
          fallbackSenha: true,
        };
      case 'device-lockout':
        record.lockedUntil = now + this.policy.lockoutMs;
        await this.save(record);
        return {
          status: 'bloqueado-temporariamente',
          retryAfterMs: this.policy.lockoutMs,
          fallbackSenha: true,
        };
      case 'indisponivel':
        return { status: 'senha-necessaria', motivo: 'indisponivel', fallbackSenha: true };
      default: {
        record.failedAttempts += 1;
        if (record.failedAttempts >= this.policy.maxFailedAttempts) {
          record.lockedUntil = now + this.policy.lockoutMs;
          record.failedAttempts = 0;
          await this.save(record);
          return {
            status: 'bloqueado-temporariamente',
            retryAfterMs: this.policy.lockoutMs,
            fallbackSenha: true,
          };
        }
        await this.save(record);
        return {
          status: 'falha',
          tentativasRestantes: this.policy.maxFailedAttempts - record.failedAttempts,
          fallbackSenha: true,
        };
      }
    }
  }
}

/** Ao voltar do background além da carência, exige desbloqueio de novo. */
export function shouldRequireUnlockOnResume(params: {
  backgroundedAt: number | null;
  resumedAt: number;
  graceMs?: number;
}): boolean {
  if (params.backgroundedAt === null) return false;
  const grace = params.graceMs ?? DEFAULT_BIOMETRIC_POLICY.backgroundGraceMs;
  return params.resumedAt - params.backgroundedAt > grace;
}

/** Oculta tela sensível no alternador de apps (inactive/background). */
export function shouldHideSensitiveScreen(appState: string): boolean {
  return appState === 'background' || appState === 'inactive';
}
