import { logger } from '../../../lib/logger.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type {
  FeatureFlagDefinition,
  FeatureFlagRecord,
  FeatureFlagRepository,
  FeatureFlagSource,
  OrganizationOverride,
  ResolvedFeatureFlag,
} from '../domain/FeatureFlag.js';
import { FEATURE_FLAG_REGISTRY } from '../domain/FeatureFlag.js';
import { rolloutBucket } from '../domain/rolloutBucket.js';

function isTransactionAcquireTimeout(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2028'
  );
}

/** Normalização pura do kill-switch total DEC-06: só `1`/`true` (trim, case-insensitive)
 *  ativam; qualquer outro valor é inativo. A leitura da env acontece na DI/env validada —
 *  este helper não lê `process.env` por conta própria na resolução. */
export function isFeatureFlagsKillSwitchActive(
  env: { FEATURE_FLAGS_KILL_SWITCH?: string } = {},
): boolean {
  const value = env.FEATURE_FLAGS_KILL_SWITCH?.trim().toLowerCase();
  return value === '1' || value === 'true';
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FeatureFlagsObservabilitySnapshot {
  /** Epoch determinístico da configuração resolvida (catálogo + kill-switches). Réplicas com
   *  o mesmo epoch resolvem igual; epoch divergente entre réplicas = rolling deploy em curso. */
  configEpoch: string;
  /** true se o total DEC-06 OU qualquer chave estiver ativo. */
  killSwitchActive: boolean;
  /** Kill-switch total (todas as flags), injetado via DI a partir da env validada. */
  globalKillSwitchActive: boolean;
  killSwitchKeys: string[];
  resolutionsBySource: Record<FeatureFlagSource, number>;
  unknownKeyHits: number;
  rolloutResolutions: { enabled: number; disabled: number };
}

function configEpochOf(
  registry: readonly FeatureFlagDefinition[],
  killSwitches: ReadonlySet<string>,
  globalKillSwitchActive: boolean,
): string {
  const canonical = JSON.stringify({
    registry: registry.map((f) => [f.key, f.enabledByDefault, f.rolloutPercentage ?? null]),
    killSwitches: [...killSwitches].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    globalKillSwitchActive,
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `ff-${hash.toString(16).padStart(8, '0')}`;
}

export class FeatureFlagsUseCases {
  private readonly killSwitches: ReadonlySet<string>;
  private readonly globalKillSwitchActive: boolean;
  private readonly configEpoch: string;
  private readonly resolutionsBySource: Record<FeatureFlagSource, number> = {
    'kill-switch': 0,
    override: 0,
    rollout: 0,
    default: 0,
  };
  private unknownKeyHits = 0;
  private readonly rolloutResolutions = { enabled: 0, disabled: 0 };

  /**
   * `killSwitches`: chaves desligadas globalmente em emergência (fatia B1), vindas da env
   * `FEATURE_KILL_SWITCHES` via DI (src/shared/di/setup.ts) — injetadas aqui para a resolução
   * ser testável sem parse de env. Default vazio = nenhum kill-switch. Quem aciona é quem
   * opera o deploy (restart/redeploy); não há rota nem papel de plataforma para isso, e um
   * ADMIN de tenant nunca desliga flag para os demais tenants.
   *
   * `registry`: catálogo sincronizado no boot; parâmetro só para teste da validação de
   * percentual — em produção é sempre FEATURE_FLAG_REGISTRY.
   *
   * `globalKillSwitchActive`: kill-switch total DEC-06 (`FEATURE_FLAGS_KILL_SWITCH`),
   * normalizado na env validada e injetado via DI no mesmo nível do por chave. Só desliga;
   * sem rota/UI/tenant capaz de ativá-lo. Default false para construção em teste.
   */
  constructor(
    private featureFlagRepository: FeatureFlagRepository,
    killSwitches: Iterable<string> = [],
    private registry: readonly FeatureFlagDefinition[] = FEATURE_FLAG_REGISTRY,
    globalKillSwitchActive = false,
  ) {
    this.killSwitches = new Set(killSwitches);
    this.globalKillSwitchActive = globalKillSwitchActive;
    // RES-050 correção 1: chave de kill-switch fora do catálogo (typo do operador) falha
    // visível no boot/DI — nunca silêncio, que faria o operador crer ter desligado a flag.
    const catalogKeys = new Set(this.registry.map((f) => f.key));
    const unknownKillKeys = [...this.killSwitches].filter((k) => !catalogKeys.has(k));
    if (unknownKillKeys.length > 0) {
      logger.error(
        {
          unknownKillKeys,
          mechanism: 'FEATURE_KILL_SWITCHES',
          event: 'feature_flags.kill_switch_unknown_key',
        },
        '[FeatureFlags] FEATURE_KILL_SWITCHES contém chave(s) fora do catálogo — boot abortado',
      );
      throw new Error(
        `[FeatureFlags] FEATURE_KILL_SWITCHES com chave(s) desconhecida(s): ${unknownKillKeys.join(', ')}. ` +
          'Corrija a env para chaves do catálogo; nenhuma flag foi desligada por essas chaves.',
      );
    }
    this.configEpoch = configEpochOf(this.registry, this.killSwitches, this.globalKillSwitchActive);
    if (this.globalKillSwitchActive || this.killSwitches.size > 0) {
      // Log do acionamento: mecanismo é a env, autor é quem opera o deploy (sem rota).
      logger.warn(
        {
          keys: [...this.killSwitches].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
          globalKillSwitchActive: this.globalKillSwitchActive,
          mechanism: this.globalKillSwitchActive
            ? 'FEATURE_FLAGS_KILL_SWITCH'
            : 'FEATURE_KILL_SWITCHES',
          configEpoch: this.configEpoch,
          event: 'feature_flags.kill_switch_active',
        },
        '[FeatureFlags] Kill-switch ATIVO (total e/ou chaves listadas)',
      );
    }
  }

  /**
   * Ordem única de resolução no servidor — `listResolvedForOrganization`, `isEnabled` e os
   * retornos de set/clear override passam todos por aqui, proibido duplicar a ordem:
   * 1. kill-switch total DEC-06 OU por chave ligado → false (só desliga, nunca liga);
   * 2. override da organização existe → valor do override;
   * 3. `rolloutPercentage` não-nulo → bucket determinístico da organização < percentual;
   * 4. default global `enabled`.
   * Chave desconhecida não chega aqui: `isEnabled` resolve false (fail-closed) antes.
   */
  private resolve(
    flag: FeatureFlagRecord & { organizationOverride: OrganizationOverride | null },
    organizationId: string,
  ): ResolvedFeatureFlag {
    let enabled: boolean;
    let source: FeatureFlagSource;

    if (this.globalKillSwitchActive || this.killSwitches.has(flag.key)) {
      // Kill-switch não apaga nada: override/percentual/default ficam intactos e desligar
      // o kill-switch (remover da env + restart) restaura exatamente o estado anterior.
      enabled = false;
      source = 'kill-switch';
    } else if (flag.organizationOverride) {
      enabled = flag.organizationOverride.enabled;
      source = 'override';
    } else if (flag.rolloutPercentage !== null) {
      enabled = rolloutBucket(flag.key, organizationId) < flag.rolloutPercentage;
      source = 'rollout';
    } else {
      enabled = flag.enabled;
      source = 'default';
    }

    this.resolutionsBySource[source] += 1;
    if (source === 'rollout') {
      if (enabled) this.rolloutResolutions.enabled += 1;
      else this.rolloutResolutions.disabled += 1;
    }

    return {
      key: flag.key,
      description: flag.description,
      enabled,
      isOverridden: Boolean(flag.organizationOverride),
      source,
      rolloutPercentage: flag.rolloutPercentage,
      updatedByUserId: flag.organizationOverride?.updatedByUserId ?? undefined,
      updatedAt: flag.organizationOverride?.updatedAt ?? undefined,
    };
  }

  /**
   * Garante, de forma idempotente, que toda chave declarada em FEATURE_FLAG_REGISTRY existe
   * como linha em FeatureFlag — chamado uma vez no boot do servidor (server.ts). Não apaga
   * chaves órfãs (removidas do registro em código mas ainda no banco): um flag "morto" só de
   * catálogo não tem efeito nenhum sem nenhum caller checando `isEnabled(key, ...)`.
   *
   * O Prisma usa transações curtas para aplicar o contexto RLS. Em produção, durante cold-start
   * do Render/Supabase, a aquisição da transação pode excepcionalmente estourar o maxWait padrão
   * e retornar P2028 antes de qualquer SQL do upsert executar. Esse erro específico é transitório
   * e seguro de repetir porque o upsert é idempotente. Outros erros sobem imediatamente: não há
   * retry para constraint, SQL inválido, RLS ou falhas de aplicação.
   */
  async syncRegistry(): Promise<void> {
    // Validação antes de qualquer upsert: percentual fora de 0–100 (ou não-inteiro) é erro
    // de catálogo e derruba o boot com mensagem explícita — nunca clamp silencioso, que
    // esconderia uma decisão de plataforma digitada errada.
    for (const flag of this.registry) {
      if (
        flag.rolloutPercentage !== undefined &&
        (!Number.isInteger(flag.rolloutPercentage) ||
          flag.rolloutPercentage < 0 ||
          flag.rolloutPercentage > 100)
      ) {
        throw new Error(
          `[FeatureFlags] rolloutPercentage inválido para "${flag.key}": ` +
            `${flag.rolloutPercentage}. Esperado inteiro entre 0 e 100, ou ausente (sem rollout).`,
        );
      }
    }

    const maxAttempts = 4;

    for (const flag of this.registry) {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          await this.featureFlagRepository.upsertCatalogEntry(flag);
          break;
        } catch (error: any) {
          if (!isTransactionAcquireTimeout(error) || attempt === maxAttempts) {
            throw error;
          }

          const delayMs = 250 * 2 ** (attempt - 1);
          logger.warn(
            { key: flag.key, attempt, maxAttempts, delayMs },
            '[FeatureFlags] P2028 transitório ao adquirir transação; repetindo sync',
          );
          await sleep(delayMs);
        }
      }
    }
    logger.info({ count: this.registry.length }, '[FeatureFlags] Catálogo sincronizado');
  }

  /** Lista resolvida (kill-switch/override/rollout/default já aplicados) para exibição/uso. */
  async listResolvedForOrganization(organizationId: string): Promise<ResolvedFeatureFlag[]> {
    const flags = await this.featureFlagRepository.findAllWithOrganizationOverride(organizationId);

    return flags.map((flag) => this.resolve(flag, organizationId));
  }

  /** Checagem pontual — usada por outras features do backend para decidir comportamento. */
  async isEnabled(key: string, organizationId: string): Promise<boolean> {
    let flag;
    try {
      flag = await this.featureFlagRepository.findByKeyWithOrganizationOverride(
        key,
        organizationId,
      );
    } catch (error: any) {
      // ORD052 #599: erro de infra na leitura (ex.: P2021 tabela ausente) resolve
      // desligado (fail-closed) em vez de escapar para o chamador. Log redigido:
      // só código do erro, sem mensagem/PII/organizationId.
      logger.error(
        {
          key,
          configEpoch: this.configEpoch,
          errorCode: typeof error?.code === 'string' ? error.code : 'unknown',
          event: 'feature_flags.read_error_fail_closed',
        },
        '[FeatureFlags] erro de leitura em isEnabled — resolvido desligado (fail-closed)',
      );
      return false;
    }
    // Chave desconhecida (nunca registrada) resolve para desligada — mesmo raciocínio
    // fail-closed de UNVERIFIED_ROLE em src/lib/auth/authorization.ts: um flag que não existe
    // nunca deve acidentalmente liberar um comportamento.
    if (!flag) {
      this.unknownKeyHits += 1;
      logger.warn(
        { key, configEpoch: this.configEpoch, event: 'feature_flags.unknown_key' },
        '[FeatureFlags] isEnabled com chave desconhecida — resolvido desligado (fail-closed)',
      );
      return false;
    }

    return this.resolve(flag, organizationId).enabled;
  }

  /** RES-050 correções 2–3: snapshot de observabilidade sem PII (sem organizationId) para
   *  painel/consulta pós-acionamento e conferência de convergência entre réplicas pelo
   *  configEpoch. Limitação formal: kill-switch é env+restart; durante rolling deploy
   *  réplicas podem divergir — o epoch expõe a divergência, não a elimina. */
  getObservabilitySnapshot(): FeatureFlagsObservabilitySnapshot {
    return {
      configEpoch: this.configEpoch,
      killSwitchActive: this.globalKillSwitchActive || this.killSwitches.size > 0,
      globalKillSwitchActive: this.globalKillSwitchActive,
      killSwitchKeys: [...this.killSwitches].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      resolutionsBySource: { ...this.resolutionsBySource },
      unknownKeyHits: this.unknownKeyHits,
      rolloutResolutions: { ...this.rolloutResolutions },
    };
  }

  /** ADMIN liga/desliga um flag só para a própria organização — nunca o default global,
   *  o percentual de rollout nem o kill-switch. */
  async setOverrideForOrganization(
    organizationId: string,
    key: string,
    enabled: boolean,
    updatedByUserId: string,
  ): Promise<ResolvedFeatureFlag> {
    const flag = await this.featureFlagRepository.findByKey(key);
    if (!flag) {
      throw new AppError(`Feature flag desconhecida: "${key}".`, 404);
    }

    await this.featureFlagRepository.upsertOrganizationOverride(
      organizationId,
      flag.id,
      enabled,
      updatedByUserId,
    );

    logger.info(
      { organizationId, key, enabled, updatedByUserId },
      '[FeatureFlags] Override de organização alterado',
    );

    // Retorna o valor EFETIVO resolvido: com kill-switch ativo, o override é gravado mas
    // o efetivo continua false (source 'kill-switch') até o kill-switch ser desligado.
    return this.resolve(
      { ...flag, organizationOverride: { enabled, updatedByUserId } },
      organizationId,
    );
  }

  /** Remove o override da organização, revertendo o flag para rollout percentual (se houver)
   *  ou para o default global do catálogo — kill-switch continua vencendo, se ativo. */
  async clearOverrideForOrganization(
    organizationId: string,
    key: string,
  ): Promise<ResolvedFeatureFlag> {
    const flag = await this.featureFlagRepository.findByKey(key);
    if (!flag) {
      throw new AppError(`Feature flag desconhecida: "${key}".`, 404);
    }

    await this.featureFlagRepository.deleteOrganizationOverride(organizationId, flag.id);

    logger.info({ organizationId, key }, '[FeatureFlags] Override de organização removido');

    return this.resolve({ ...flag, organizationOverride: null }, organizationId);
  }
}
