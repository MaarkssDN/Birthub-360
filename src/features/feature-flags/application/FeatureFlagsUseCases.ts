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

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class FeatureFlagsUseCases {
  private readonly killSwitches: ReadonlySet<string>;

  /**
   * `killSwitches`: chaves desligadas globalmente em emergência (fatia B1), vindas da env
   * `FEATURE_KILL_SWITCHES` via DI (src/shared/di/setup.ts) — injetadas aqui para a resolução
   * ser testável sem parse de env. Default vazio = nenhum kill-switch. Quem aciona é quem
   * opera o deploy (restart/redeploy); não há rota nem papel de plataforma para isso, e um
   * ADMIN de tenant nunca desliga flag para os demais tenants.
   *
   * `registry`: catálogo sincronizado no boot; parâmetro só para teste da validação de
   * percentual — em produção é sempre FEATURE_FLAG_REGISTRY.
   */
  constructor(
    private featureFlagRepository: FeatureFlagRepository,
    killSwitches: Iterable<string> = [],
    private registry: readonly FeatureFlagDefinition[] = FEATURE_FLAG_REGISTRY,
  ) {
    this.killSwitches = new Set(killSwitches);
    if (this.killSwitches.size > 0) {
      // Log do acionamento: mecanismo é a env, autor é quem opera o deploy (sem rota).
      logger.warn(
        { keys: [...this.killSwitches], mechanism: 'FEATURE_KILL_SWITCHES' },
        '[FeatureFlags] Kill-switch global ATIVO para as chaves listadas',
      );
    }
  }

  /**
   * Ordem única de resolução no servidor — `listResolvedForOrganization`, `isEnabled` e os
   * retornos de set/clear override passam todos por aqui, proibido duplicar a ordem:
   * 1. kill-switch global ligado → false;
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

    if (this.killSwitches.has(flag.key)) {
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
    const flag = await this.featureFlagRepository.findByKeyWithOrganizationOverride(
      key,
      organizationId,
    );
    // Chave desconhecida (nunca registrada) resolve para desligada — mesmo raciocínio
    // fail-closed de UNVERIFIED_ROLE em src/lib/auth/authorization.ts: um flag que não existe
    // nunca deve acidentalmente liberar um comportamento.
    if (!flag) return false;

    return this.resolve(flag, organizationId).enabled;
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
