/**
 * Seletor puro de roteamento de leads (Agente 47 — Dante, Fatia 2 pesos/férias).
 *
 * Mora em `src/shared/domain/` porque o consumidor de produção
 * (`src/shared/services/leadAssignment.service.ts`) não pode importar de
 * `src/features/**` (regra `no-cross-feature-imports` do dependency-cruiser).
 * `src/features/crm/routing/round-robin.ts` re-exporta estes símbolos para
 * compatibilidade com os testes/imports existentes — fonte única é este arquivo.
 *
 * Desenho: `preparacao/47-pesos-ferias-desenho.md` (decisões Ravi 40 §7 e
 * 20:16): ciclo expandido determinístico (SWRR offline indexado pelo cursor
 * existente, sem estado novo), score quente opção A, férias como período
 * `[início, fim)` em UTC.
 */

export interface SalesRepCandidate {
  id: string;
  name: string;
  /** User.routingActive — só governa o rodízio, não bloqueia login. */
  routingActive: boolean;
  /** User.performanceWeight, inteiro 1–5 (ausente = 1). Fora da faixa é erro. */
  performanceWeight?: number;
  /**
   * User.vacationStartsAt/EndsAt — período `[início, fim)` em UTC: no
   * instante do início está de férias, no instante do fim voltou. Ambos
   * ausentes = sem férias; par incompleto/inválido/invertido é erro
   * observável (o CHECK da migration impede no banco; aqui é a borda pura).
   */
  vacationStartsAt?: Date | string | null;
  vacationEndsAt?: Date | string | null;
  /** Usado só na ordem canônica `createdAt-id`; ausente vai para o fim. */
  createdAt?: Date | string | null;
  /**
   * Bloqueio de login (User.lockedUntil). Futuro em relação ao `now` da
   * decisão exclui do rodízio com motivo `bloqueado` na trilha (decisão
   * Ravi 40 §4.4); passado/ausente/inválido não exclui — mesma semântica
   * da autenticação, onde data inválida não bloqueia.
   */
  lockedUntil?: Date | string | null;
}

/** Candidato fora do rodízio nesta decisão, com motivo sem PII (só id). */
export interface ExcludedRep {
  repId: string;
  reason: 'inativo' | 'ferias' | 'bloqueado';
}

/** Faixa de score aplicada na decisão (opção A do desenho §2). */
export type RoutingScoreBand = 'comum' | 'quente' | 'faixa_quente_vazia';

/** Verdadeiro só com `lockedUntil` válido e estritamente futuro. */
export function isRepLocked(candidate: Pick<SalesRepCandidate, 'lockedUntil'>, now: Date): boolean {
  if (candidate.lockedUntil == null) return false;
  const time =
    candidate.lockedUntil instanceof Date
      ? candidate.lockedUntil.getTime()
      : new Date(candidate.lockedUntil).getTime();
  return !Number.isNaN(time) && time > now.getTime();
}

function toTime(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/**
 * Verdadeiro se `now` está em `[vacationStartsAt, vacationEndsAt)`.
 * Par incompleto, data inválida ou fim ≤ início lança erro observável —
 * elegibilidade ambígua nunca vira atribuição silenciosa.
 */
export function isRepOnVacation(
  candidate: Pick<SalesRepCandidate, 'id' | 'vacationStartsAt' | 'vacationEndsAt'>,
  now: Date,
): boolean {
  const { vacationStartsAt: startsAt, vacationEndsAt: endsAt } = candidate;
  if (startsAt == null && endsAt == null) return false;
  if (startsAt == null || endsAt == null) {
    throw new Error(
      `Período de férias incompleto para o candidato ${candidate.id}: início e fim são obrigatórios juntos.`,
    );
  }
  const start = toTime(startsAt);
  const end = toTime(endsAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    throw new Error(
      `Período de férias inválido para o candidato ${candidate.id}: esperado início < fim em UTC.`,
    );
  }
  const t = now.getTime();
  return start <= t && t < end;
}

/** Peso validado do candidato (ausente = 1); fora de 1–5 inteiro é erro. */
function repWeight(candidate: SalesRepCandidate): number {
  const weight = candidate.performanceWeight ?? 1;
  if (!Number.isInteger(weight) || weight < 1 || weight > 5) {
    throw new Error(
      `Peso de roteamento inválido para o candidato ${candidate.id}: ${candidate.performanceWeight} (esperado inteiro entre 1 e 5).`,
    );
  }
  return weight;
}

/**
 * Trilha de decisão retornada por `selectTenantRoundRobinDeterministic` — usada para
 * auditoria e para persistir o `nextCursor` no store do chamador (Redis INCR, DB etc.).
 * Não contém PII: apenas ids de candidatos e metadados da decisão. Hash do
 * snapshot + snapshot no log bastam para reproduzir a decisão (Ravi §7.5).
 */
export interface TenantRoutingDecision {
  /** Id do candidato selecionado. */
  assignedRepId: string;
  /** Cursor a ser persistido pelo chamador para a próxima atribuição deste tenant. */
  nextCursor: number;
  /** Offset determinístico derivado do tenantId (descorrelaciona tenants distintos). */
  tenantOffset: number;
  /** Ids dos candidatos elegíveis na ordem canônica aplicada. */
  eligibleRepIds: readonly string[];
  /** Elegíveis com peso, na ordem canônica — snapshot reproduzível da decisão. */
  eligibleWeights: readonly { repId: string; weight: number }[];
  /** Candidatos excluídos nesta decisão, com motivo (sem PII). */
  excluded: readonly ExcludedRep[];
  /** Comprimento W do ciclo expandido (soma dos pesos do pool aplicado). */
  cycleLength: number;
  /** Posição no ciclo: `(cursor + tenantOffset) % W`. */
  cyclePosition: number;
  /** Faixa de score aplicada (`comum` quando score ausente/abaixo do limiar). */
  scoreBand: RoutingScoreBand;
  /** Hash estável do snapshot (elegíveis+pesos, excluídos+motivos, faixa). */
  snapshotHash: string;
  /** Estratégia/versão da decisão, para trilha de auditoria. */
  strategy: 'tenant-weighted-round-robin-v2';
  /** Motivo legível da decisão, para trilha de auditoria. */
  reason: string;
}

/**
 * Hash estável (FNV-1a 32-bit) de uma string. Determinístico entre processos e
 * plataformas — usado para derivar offset por tenant e hash do snapshot.
 */
function stableHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function createdAtTime(candidate: SalesRepCandidate): number {
  if (candidate.createdAt == null) return Number.POSITIVE_INFINITY;
  const time =
    candidate.createdAt instanceof Date
      ? candidate.createdAt.getTime()
      : new Date(candidate.createdAt).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/**
 * Ciclo expandido suave (SWRR offline determinístico): a cada passo soma o
 * peso ao saldo de cada rep, escolhe o maior saldo (desempate pela ordem
 * canônica) e subtrai W do escolhido. Cada rep aparece exatamente `w_i`
 * vezes em W posições, espalhado. Pesos iguais ⇒ ordem canônica.
 */
function buildWeightedCycle(pool: readonly { id: string; weight: number }[]): string[] {
  const total = pool.reduce((sum, rep) => sum + rep.weight, 0);
  const balances = pool.map(() => 0);
  const cycle: string[] = [];
  for (let step = 0; step < total; step++) {
    let chosen = 0;
    for (let i = 0; i < pool.length; i++) {
      balances[i] += pool[i].weight;
      if (balances[i] > balances[chosen]) chosen = i;
    }
    balances[chosen] -= total;
    cycle.push(pool[chosen].id);
  }
  return cycle;
}

/**
 * Round-robin ponderado determinístico escopado por tenant (Fatia 2).
 *
 * Propriedades:
 * - **Determinístico e puro**: mesma entrada ⇒ mesma decisão, sem estado
 *   novo; o cursor existente (Redis INCR / fallback por contagem) indexa o
 *   ciclo expandido. Queda do Redis degrada como na Fatia 1 (B2-11).
 * - **Proporção exata**: em W atribuições consecutivas com pool estável,
 *   cada elegível recebe exatamente o seu peso. Pesos todos 1 ⇒ ciclo =
 *   ordem canônica, comportamento idêntico ao round-robin anterior.
 * - **Score quente (opção A)**: `score >= hotScoreThreshold` restringe o
 *   pool a quem tem peso ≥ `hotWeightThreshold`; faixa vazia cai para o
 *   pool inteiro com `scoreBand: 'faixa_quente_vazia'` — lead quente nunca
 *   fica sem dono por configuração. Score null/ausente = faixa comum.
 * - **Elegibilidade**: `routingActive && fora de férias [início, fim) &&
 *   !bloqueado`, precedência de motivo `inativo` → `ferias` → `bloqueado`.
 * - **Ordem canônica**: `id` ou `createdAt-id`; ids duplicados contam uma
 *   vez só (primeira ocorrência).
 *
 * Lança erro observável sem elegível, com cursor/tenant inválidos, peso
 * fora de 1–5, score fora de 0–100, limiares inválidos ou período de
 * férias incompleto/invertido — nunca atribuição silenciosa.
 */
export function selectTenantRoundRobinDeterministic(params: {
  tenantId: string;
  candidates: readonly SalesRepCandidate[];
  /** Quantidade de atribuições já realizadas pelo tenant (0 = primeira). */
  cursor: number;
  canonicalOrder?: 'id' | 'createdAt-id';
  /** Instante da decisão p/ férias/`lockedUntil`; injetável p/ determinismo. */
  now?: Date;
  /** Score do lead (0–100); null/ausente = faixa comum. */
  score?: number | null;
  /** Organization.routingHotScoreThreshold (default 75). */
  hotScoreThreshold?: number;
  /** Organization.routingHotWeightThreshold (default 3). */
  hotWeightThreshold?: number;
}): TenantRoutingDecision {
  if (!Number.isInteger(params.cursor) || params.cursor < 0) {
    throw new Error(
      `Cursor de roteamento inválido: ${params.cursor} (esperado inteiro maior ou igual a zero).`,
    );
  }
  if (params.tenantId.trim().length === 0) {
    throw new Error('tenantId é obrigatório para roteamento round-robin determinístico.');
  }
  const score = params.score ?? null;
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > 100)) {
    throw new Error(`Score de roteamento inválido: ${score} (esperado entre 0 e 100 ou null).`);
  }
  const hotScoreThreshold = params.hotScoreThreshold ?? 75;
  if (!Number.isInteger(hotScoreThreshold) || hotScoreThreshold < 0 || hotScoreThreshold > 100) {
    throw new Error(
      `Limiar de score quente inválido: ${hotScoreThreshold} (esperado inteiro entre 0 e 100).`,
    );
  }
  const hotWeightThreshold = params.hotWeightThreshold ?? 3;
  if (!Number.isInteger(hotWeightThreshold) || hotWeightThreshold < 1 || hotWeightThreshold > 5) {
    throw new Error(
      `Limiar de peso da faixa quente inválido: ${hotWeightThreshold} (esperado inteiro entre 1 e 5).`,
    );
  }

  const canonicalOrder = params.canonicalOrder ?? 'id';
  const now = params.now ?? new Date();
  const seen = new Set<string>();
  const excluded: ExcludedRep[] = [];
  const eligible = params.candidates
    .filter((c) => {
      // Id duplicado conta uma vez só (primeira ocorrência), elegível ou não.
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      // Peso inválido é erro mesmo em excluído: configuração quebrada não
      // pode passar despercebida até o rep voltar ao pool.
      repWeight(c);
      if (!c.routingActive) {
        excluded.push({ repId: c.id, reason: 'inativo' });
        return false;
      }
      if (isRepOnVacation(c, now)) {
        excluded.push({ repId: c.id, reason: 'ferias' });
        return false;
      }
      if (isRepLocked(c, now)) {
        excluded.push({ repId: c.id, reason: 'bloqueado' });
        return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (canonicalOrder === 'createdAt-id') {
        const byCreatedAt = createdAtTime(a) - createdAtTime(b);
        if (byCreatedAt !== 0) return byCreatedAt;
      }
      return a.id.localeCompare(b.id);
    });

  if (eligible.length === 0) {
    throw new Error(
      'Nenhum vendedor ativo e disponível (fora de férias) para atribuição round-robin.',
    );
  }

  const eligibleWeights = eligible.map((c) => ({ repId: c.id, weight: repWeight(c) }));

  // Faixa quente (opção A): restringe sem nunca deixar o lead sem dono.
  let scoreBand: RoutingScoreBand = 'comum';
  let pool = eligibleWeights;
  if (score !== null && score >= hotScoreThreshold) {
    const hotPool = eligibleWeights.filter((rep) => rep.weight >= hotWeightThreshold);
    if (hotPool.length > 0) {
      scoreBand = 'quente';
      pool = hotPool;
    } else {
      scoreBand = 'faixa_quente_vazia';
    }
  }

  const cycle = buildWeightedCycle(pool.map((rep) => ({ id: rep.repId, weight: rep.weight })));
  const cycleLength = cycle.length;
  const tenantOffset = stableHash(params.tenantId) % cycleLength;
  const cyclePosition = (params.cursor + tenantOffset) % cycleLength;
  const assignedRepId = cycle[cyclePosition];

  const snapshotHash = stableHash(
    [
      eligibleWeights.map((rep) => `${rep.repId}:${rep.weight}`).join(','),
      excluded.map((e) => `${e.repId}:${e.reason}`).join(','),
      scoreBand,
      String(hotScoreThreshold),
      String(hotWeightThreshold),
    ].join('|'),
  )
    .toString(16)
    .padStart(8, '0');

  return {
    assignedRepId,
    nextCursor: params.cursor + 1,
    tenantOffset,
    eligibleRepIds: eligible.map((c) => c.id),
    eligibleWeights,
    excluded,
    cycleLength,
    cyclePosition,
    scoreBand,
    snapshotHash,
    strategy: 'tenant-weighted-round-robin-v2',
    reason:
      `weighted-round-robin tenant=${params.tenantId} cursor=${params.cursor} offset=${tenantOffset} ` +
      `eligible=${eligible.length} cycle=${cyclePosition}/${cycleLength} band=${scoreBand} ` +
      `snapshot=${snapshotHash} order=${canonicalOrder}` +
      (excluded.length > 0
        ? ` excluded=${excluded.map((e) => `${e.repId}:${e.reason}`).join(',')}`
        : ''),
  };
}
