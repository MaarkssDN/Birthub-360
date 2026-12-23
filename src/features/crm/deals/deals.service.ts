export interface DealRecord {
  id: string;
  tenantId: string;
  title: string;
  stageId: string;
  valueCents: number;
  version: number;
  updatedAt: Date;
}

export interface DealUpdatePatch {
  title?: string;
  stageId?: string;
  valueCents?: number;
}

export interface DealRepositoryPort {
  findById(tenantId: string, dealId: string): Promise<DealRecord | null>;
  /**
   * Atualiza o deal atomicamente somente se `id`, `tenantId` e `version === expectedVersion`
   * coincidirem, incrementando `version` em +1 (`version: { increment: 1 }`).
   * Retorna o registro atualizado ou `null` quando a versão não bate (concorrência detectada).
   */
  updateIfVersionMatches(params: {
    tenantId: string;
    dealId: string;
    expectedVersion: number;
    patch: DealUpdatePatch;
  }): Promise<DealRecord | null>;
  runInTransaction<T>(fn: (txRepo: DealRepositoryPort) => Promise<T>): Promise<T>;
}

export class OptimisticLockConflictError extends Error {
  readonly code = 'OPTIMISTIC_LOCK_CONFLICT';
  readonly dealId: string;
  readonly expectedVersion: number;

  constructor(dealId: string, expectedVersion: number) {
    super(
      `Conflito de concorrência ao atualizar o Deal "${dealId}" (expectedVersion=${expectedVersion}). Recarregue os dados antes de tentar novamente.`,
    );
    this.name = 'OptimisticLockConflictError';
    this.dealId = dealId;
    this.expectedVersion = expectedVersion;
  }
}

export class InvalidDealPatchError extends Error {
  readonly code = 'INVALID_DEAL_PATCH';

  constructor(reason: string) {
    super(`Patch de Deal inválido: ${reason}`);
    this.name = 'InvalidDealPatchError';
  }
}

const PATCH_KEYS = new Set(['title', 'stageId', 'valueCents']);
/** Teto do lote atômico: transação gigante segura locks e estoura timeout sem erro claro. */
export const MAX_DEAL_BATCH_SIZE = 500;

// Cópia de PDF/planilha/página traz id em largura total ou com zero-width:
// NFKC dobra fullwidth/NBSP para ASCII e invisível sai — nenhum faz parte de id real.
function cleanCopyId(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function normalizeId(value: string | undefined, field: string): string {
  const normalized = value === undefined ? '' : cleanCopyId(value);
  if (!normalized) throw new Error(`${field} é obrigatório para atualizar um Deal.`);
  return normalized;
}

function assertValidDealPatch(patch: DealUpdatePatch): DealUpdatePatch {
  // Chave desconhecida não pode ser ignorada em silêncio queimando version:
  // o caller acreditaria que gravou um campo que nunca foi persistido.
const DEAL_PATCH_KEYS = new Set(['title', 'stageId', 'valueCents']);
/** Teto do lote atômico: transação gigante segura locks e estoura timeout sem erro claro. */
export const MAX_DEAL_BATCH_SIZE = 500;
/**
 * Valida e NORMALIZA o patch (trim em title/stageId). FIX-PIPELINES-7: chave desconhecida
 * (ex.: `tenantId`, `version`, `id` vindos de body sem schema) passava na validação e era
 * repassada ao repositório — mass assignment se a implementação espalhar o patch. Agora
 * só title/stageId/valueCents, e o repositório recebe o patch normalizado, não o cru.
 */
function normalizeValidDealPatch(patch: DealUpdatePatch): DealUpdatePatch {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new InvalidDealPatchError('o patch deve ser um objeto.');
  }
  // Chave máquina copiada (fullwidth/zero-width) casa o campo limpo; a mesma
  // chave em duas grafias com valores divergentes é ambígua, não "última vence".
  const canonical: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(patch as Record<string, unknown>)) {
    if (value === undefined) continue;
    const key = cleanCopyId(rawKey);
    if (key in canonical && canonical[key] !== value) {
      throw new InvalidDealPatchError(`campo "${key}" aparece duplicado no patch.`);
    }
    canonical[key] = value;
  }
  const keys = Object.keys(canonical);
  if (keys.length === 0) {
    // Patch vazio não deve queimar um incremento de `version` nem gravar no-op.
    throw new InvalidDealPatchError('o patch não pode ser vazio.');
  }
  const unknown = keys.filter((k) => !PATCH_KEYS.has(k));
  if (unknown.length > 0) {
    throw new InvalidDealPatchError(`campo(s) desconhecido(s): ${unknown.join(', ')}.`);
    throw new InvalidDealPatchError(
      `campo(s) não permitido(s) no patch: ${unknown.join(', ')}. Permitidos: title, stageId, valueCents.`,
    );
  }
  patch = canonical as DealUpdatePatch;
  // Título é texto do usuário: só invisível sai e bordas aparadas (sem NFKC —
  // largura/acento preservados); só-invisível vale como vazio, não título fantasma.
  const title =
    patch.title === undefined
      ? undefined
      : typeof patch.title === 'string'
        ? patch.title.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').trim()
        : null;
  const unknownKeys = keys.filter((k) => !DEAL_PATCH_KEYS.has(k));
  if (unknownKeys.length > 0) {
    throw new InvalidDealPatchError(
      `campo(s) não permitido(s) no patch: ${unknownKeys.join(', ')}. Permitidos: title, stageId, valueCents.`,
    );
  if (patch.title !== undefined) {
    if (!title || title.length > 500) {
      throw new InvalidDealPatchError('title deve ser uma string não vazia (máx. 500 caracteres).');
    }
  }
  const stageId =
    patch.stageId === undefined
      ? undefined
      : typeof patch.stageId === 'string'
        ? cleanCopyId(patch.stageId)
        : null;
  if (patch.stageId !== undefined) {
    if (!stageId) {
      throw new InvalidDealPatchError('stageId deve ser uma string não vazia quando informado.');
    }
  }
  if (
    patch.valueCents !== undefined &&
    (!Number.isSafeInteger(patch.valueCents) || patch.valueCents < 0)
  ) {
    throw new InvalidDealPatchError('valueCents deve ser um inteiro seguro >= 0 (centavos).');
  }
  return {
    ...(title ? { title } : {}),
    ...(stageId ? { stageId } : {}),
    ...(patch.valueCents !== undefined ? { valueCents: patch.valueCents } : {}),
  };
}

function assertReturnedRecord(
  record: DealRecord,
  tenantId: string,
  dealId: string,
  expectedVersion: number,
): DealRecord {
  // Não confiar cegamente no port: registro de outro tenant/deal ou sem o
  // incremento de version é falso sucesso, não atualização comprovada.
  if (record.tenantId !== tenantId || record.id !== dealId || record.version !== expectedVersion + 1) {
    throw new Error(
      `Repositório retornou registro inconsistente para o Deal "${dealId}" do tenant informado.`,
    );
  }
  return record;
  const normalized: DealUpdatePatch = {};
  if (patch.title !== undefined) normalized.title = patch.title.trim();
  if (patch.stageId !== undefined) normalized.stageId = patch.stageId.trim();
  if (patch.valueCents !== undefined) normalized.valueCents = patch.valueCents;
  return normalized;
}

export class DealsService {
  constructor(private readonly repo: DealRepositoryPort) {}

  async updateDealWithOptimisticLock(params: {
    tenantId: string;
    dealId: string;
    expectedVersion: number;
    patch: DealUpdatePatch;
  }): Promise<DealRecord> {
    const tenantId = normalizeId(params.tenantId, 'tenantId');
    const dealId = normalizeId(params.dealId, 'dealId');
    if (!Number.isInteger(params.expectedVersion) || params.expectedVersion < 1) {
      throw new Error('expectedVersion deve ser um inteiro positivo (>= 1).');
    }
    const patch = assertValidDealPatch(params.patch);

    const updated = await this.repo.updateIfVersionMatches({
      tenantId,
      dealId,
    const patch = normalizeValidDealPatch(params.patch);
      tenantId: params.tenantId.trim(),
      dealId: params.dealId.trim(),
      expectedVersion: params.expectedVersion,
      patch,
    });
    if (!updated) {
      throw new OptimisticLockConflictError(dealId, params.expectedVersion);
    }
    return assertReturnedRecord(updated, tenantId, dealId, params.expectedVersion);
  }

  async batchUpdateDealStagesAtomically(params: {
    tenantId: string;
    targetStageId: string;
    deals: readonly { dealId: string; expectedVersion: number }[];
  }): Promise<DealRecord[]> {
    const tenantId = normalizeId(params.tenantId, 'tenantId');
    const targetStageId = normalizeId(params.targetStageId, 'targetStageId');
    if (!Array.isArray(params.deals) || params.deals.length === 0) {
      throw new Error('A lista de deals para atualização em lote não pode ser vazia.');
    }
    if (params.deals.length > MAX_DEAL_BATCH_SIZE) {
      throw new InvalidDealPatchError(
        `lote com ${params.deals.length} deals excede o máximo de ${MAX_DEAL_BATCH_SIZE} por transação.`,
      );
    }
    // dealId duplicado na mesma leva faria a 2ª tentativa falhar com
    // OptimisticLockConflictError (a versão já foi incrementada pela 1ª) — erro enganoso
    // para o que é um defeito de entrada do cliente. Detectar antes de abrir a transação.
    const seen = new Set<string>();
    const items = params.deals.map((item) => ({
      dealId: normalizeId(item.dealId, 'dealId'),
      expectedVersion: item.expectedVersion,
    }));
    for (const item of items) {
      if (!Number.isInteger(item.expectedVersion) || item.expectedVersion < 1) {
        throw new Error(
          `expectedVersion deve ser um inteiro positivo (>= 1) para o deal "${item.dealId}".`,
        );
      }
      // 'd-1' e ' d-1 ' são o mesmo deal: deduplicar pelo id normalizado.
      const normalizedDealId = item.dealId.trim();
      if (seen.has(normalizedDealId)) {
        throw new InvalidDealPatchError(
          `dealId "${normalizedDealId}" aparece duplicado na atualização em lote.`,
        );
      }
      seen.add(normalizedDealId);
    }
    return this.repo.runInTransaction(async (txRepo) => {
      const results: DealRecord[] = [];
      for (const item of items) {
        const updated = await txRepo.updateIfVersionMatches({
          tenantId,
          dealId: item.dealId,
          expectedVersion: item.expectedVersion,
          patch: { stageId: targetStageId },
          tenantId: params.tenantId.trim(),
          dealId: item.dealId.trim(),
          patch: { stageId: params.targetStageId.trim() },
        });
        if (!updated) {
          throw new OptimisticLockConflictError(item.dealId, item.expectedVersion);
        }
        results.push(assertReturnedRecord(updated, tenantId, item.dealId, item.expectedVersion));
      }
      return results;
    });
  }
}
