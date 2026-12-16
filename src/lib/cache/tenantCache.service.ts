import { logger } from '../logger.js';
import { cacheConnection, redisConfigured } from '../queue/redis.js';

export interface TenantCacheOptions {
  ttlSeconds?: number;
}

/**
 * TenantCacheService - Agente 17 (Remo)
 *
 * Garante isolamento estrito multi-tenant no cache Redis.
 * Toda e qualquer chave é prefixada obrigatoriamente com `tenant:${tenantId}:${key}`.
 * Lança erro ou rejeita se `tenantId` for nulo, indefinido, vazio ou contiver separadores inválidos.
 */
export class TenantCacheService {
  /**
   * Valida o segmento de tenant da chave. Sem isto, tenantId com ':' colide com
   * outro tenant (tenant 'a' + chave 'b:c' == tenant 'a:b' + chave 'c') e
   * tenantId com metacaractere de glob ('*', '?', '[', '\\') faz o padrão de
   * invalidação casar chaves de OUTROS tenants. IDs reais (cuid/uuid) nunca
   * contêm esses caracteres; rejeitar é fail-closed, nunca normalizar em silêncio.
   */
  private static validateTenantId(tenantId: string): string {
    if (!tenantId || typeof tenantId !== 'string' || tenantId.trim().length === 0) {
      throw new Error('[TenantCache] tenantId é obrigatório e não pode ser vazio.');
    }
    const cleanTenantId = tenantId.trim();
    if (/[:*?[\]\\\s]/.test(cleanTenantId)) {
      throw new Error(
        '[TenantCache] tenantId contém separador ou metacaractere inválido para namespace de cache.',
      );
    }
    return cleanTenantId;
  }

  /**
   * Constrói a chave com prefixo canônico de isolamento por organização.
   */
  public static buildTenantKey(tenantId: string, key: string): string {
    const cleanTenantId = TenantCacheService.validateTenantId(tenantId);
    const cleanKey = key?.trim();
    if (!cleanKey) {
      throw new Error('[TenantCache] chave de cache não pode ser vazia.');
    }
    return `tenant:${cleanTenantId}:${cleanKey}`;
  }

  /**
   * Obtém um valor deserializado do cache.
   */
  public async get<T>(tenantId: string, key: string): Promise<T | null> {
    const fullKey = TenantCacheService.buildTenantKey(tenantId, key);
    if (!redisConfigured) return null;

    try {
      const raw = await cacheConnection.get(fullKey);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        // Entrada corrompida/envenenada: expulsa para não servir miss eterno
        // nem propagar payload inválido; chamador recarrega da fonte.
        logger.warn({ tenantId, key }, '[TenantCache] Valor corrompido no Redis; removendo chave');
        await cacheConnection.del(fullKey).catch(() => undefined);
        return null;
      }
    } catch (err) {
      logger.warn({ err, tenantId, key }, '[TenantCache] Falha ao recuperar chave do Redis');
      return null;
    }
  }

  /**
   * Armazena um valor no cache com TTL opcional em segundos.
   */
  public async set<T>(
    tenantId: string,
    key: string,
    value: T,
    options: TenantCacheOptions = {},
  ): Promise<boolean> {
    const fullKey = TenantCacheService.buildTenantKey(tenantId, key);
    if (
      options.ttlSeconds !== undefined &&
      (!Number.isFinite(options.ttlSeconds) || options.ttlSeconds < 0)
    ) {
      // TTL inválido é erro de programação: nunca degradar em silêncio para
      // "sem expiração" (chave eterna) nem fingir sucesso.
      throw new Error('[TenantCache] ttlSeconds deve ser finito e >= 0.');
    }
    if (!redisConfigured) return false;

    try {
      const serialized = JSON.stringify(value);
      const result =
        options.ttlSeconds && options.ttlSeconds > 0
          ? await cacheConnection.set(fullKey, serialized, 'EX', options.ttlSeconds)
          : await cacheConnection.set(fullKey, serialized);
      // Sem 'OK' não houve gravação confirmada — falso sucesso proibido.
      return result === 'OK';
    } catch (err) {
      logger.warn({ err, tenantId, key }, '[TenantCache] Falha ao gravar chave no Redis');
      return false;
    }
  }

  /**
   * Remove uma chave específica do tenant.
   */
  public async del(tenantId: string, key: string): Promise<boolean> {
    const fullKey = TenantCacheService.buildTenantKey(tenantId, key);
    if (!redisConfigured) return false;

    try {
      const deleted = await cacheConnection.del(fullKey);
      return deleted > 0;
    } catch (err) {
      logger.warn({ err, tenantId, key }, '[TenantCache] Falha ao deletar chave do Redis');
      return false;
    }
  }

  /**
   * Invalida todas as chaves de um determinado padrão pertencentes estritamente ao tenant.
   */
  public async invalidatePattern(tenantId: string, pattern: string): Promise<number> {
    const cleanTenantId = TenantCacheService.validateTenantId(tenantId);
    if (!pattern || typeof pattern !== 'string' || pattern.trim().length === 0) {
      throw new Error('[TenantCache] padrão de invalidação não pode ser vazio.');
    }
    if (!redisConfigured) return 0;

    const tenantPattern = `tenant:${cleanTenantId}:${pattern.trim()}`;
    try {
      const keys = await cacheConnection.keys(tenantPattern);
      if (keys.length === 0) return 0;
      return await cacheConnection.del(...keys);
    } catch (err) {
      logger.warn({ err, tenantId, pattern }, '[TenantCache] Falha ao invalidar padrão no Redis');
      return 0;
    }
  }
}

export const tenantCache = new TenantCacheService();
