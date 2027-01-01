import type { DailyCohortRollupRow } from '../cohort.service.js';

/**
 * Superset Lote A — dataset 100% sintético de cohort/BI comercial.
 *
 * Ferramenta interna (overlay opt-in `docker-compose.services.yml`, ver
 * `docs/deploy/README.md` §6.1): nenhuma rota da aplicação depende do
 * Superset e ele não entra em produção. Este seed existe só para validar
 * dashboards localmente sem dado real.
 *
 * Isolamento real × sintético (B-06): todo registro carrega o marcador
 * `synthetic: true` e o tenant fictício abaixo; nenhum campo contém PII.
 * Lote B (dado real) segue bloqueado até as pré-condições de Íris 07
 * (Privacidade/LGPD) e Mara 10 (Dados & Persistência).
 */
export const SUPERSET_LOTE_A_DATASET = 'superset-lote-a-synthetic-cohort';
export const SYNTHETIC_TENANT_ID = 'synthetic-tenant-lote-a';

export interface SyntheticCohortRow extends DailyCohortRollupRow {
  synthetic: true;
  dataset: typeof SUPERSET_LOTE_A_DATASET;
}

export interface SyntheticCohortSeed {
  dataset: typeof SUPERSET_LOTE_A_DATASET;
  synthetic: true;
  tenantId: typeof SYNTHETIC_TENANT_ID;
  seed: number;
  rows: SyntheticCohortRow[];
}

export interface SyntheticCohortSeedOptions {
  /** Semente do PRNG; mesma semente ⇒ mesmo dataset (determinístico). */
  seed?: number;
  /** Quantidade de meses de coorte (1–36, mesmo teto do cohort.service). */
  months?: number;
  /** Último mês da janela, `YYYY-MM`. Fixo por padrão para determinismo. */
  endMonth?: string;
}

/** PRNG determinístico (mulberry32) — sem dependência externa. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addMonths(endMonth: string, offset: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(endMonth);
  if (!match) {
    throw new Error(`endMonth inválido: "${endMonth}" (esperado YYYY-MM).`);
  }
  const total = Number(match[1]) * 12 + (Number(match[2]) - 1) + offset;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function generateSyntheticCohortSeed(
  options: SyntheticCohortSeedOptions = {},
): SyntheticCohortSeed {
  const seed = options.seed ?? 49;
  const months = Math.min(Math.max(1, options.months ?? 12), 36);
  const endMonth = options.endMonth ?? '2026-11';
  const random = mulberry32(seed);

  const rows: SyntheticCohortRow[] = [];
  for (let index = 0; index < months; index += 1) {
    const activeCustomers = 40 + Math.floor(random() * 160);
    const retentionRatio = 0.55 + random() * 0.4;
    const retainedCustomers = Math.min(
      activeCustomers,
      Math.floor(activeCustomers * retentionRatio),
    );
    const churnedCustomers = activeCustomers - retainedCustomers;
    const ticketCents = 9900 + Math.floor(random() * 40000);
    rows.push({
      tenantId: SYNTHETIC_TENANT_ID,
      cohortMonth: addMonths(endMonth, index - (months - 1)),
      activeCustomers,
      retainedCustomers,
      mrrCents: retainedCustomers * ticketCents,
      churnedCents: churnedCustomers * ticketCents,
      synthetic: true,
      dataset: SUPERSET_LOTE_A_DATASET,
    });
  }

  return {
    dataset: SUPERSET_LOTE_A_DATASET,
    synthetic: true,
    tenantId: SYNTHETIC_TENANT_ID,
    seed,
    rows,
  };
}

/** Valida os invariantes do Lote A; lança na primeira violação. */
export function assertSyntheticCohortSeed(seedData: SyntheticCohortSeed): void {
  if (seedData.synthetic !== true || seedData.dataset !== SUPERSET_LOTE_A_DATASET) {
    throw new Error('Dataset sem marcador sintético do Lote A.');
  }
  if (seedData.tenantId !== SYNTHETIC_TENANT_ID) {
    throw new Error('Tenant do seed não é o tenant sintético do Lote A.');
  }
  if (seedData.rows.length === 0) {
    throw new Error('Seed sintético vazio.');
  }
  for (const row of seedData.rows) {
    if (row.synthetic !== true || row.dataset !== SUPERSET_LOTE_A_DATASET) {
      throw new Error(`Linha ${row.cohortMonth} sem marcador sintético.`);
    }
    if (row.tenantId !== SYNTHETIC_TENANT_ID) {
      throw new Error(`Linha ${row.cohortMonth} fora do tenant sintético.`);
    }
    if (!/^\d{4}-\d{2}$/.test(row.cohortMonth)) {
      throw new Error(`cohortMonth inválido: "${row.cohortMonth}".`);
    }
    if (row.retainedCustomers > row.activeCustomers || row.activeCustomers < 0) {
      throw new Error(`Contagens inconsistentes em ${row.cohortMonth}.`);
    }
    if (row.mrrCents < 0 || row.churnedCents < 0) {
      throw new Error(`Valores negativos em ${row.cohortMonth}.`);
    }
  }
}

/** CSV para upload manual no Superset local (coluna `synthetic` visível). */
export function syntheticCohortSeedToCsv(seedData: SyntheticCohortSeed): string {
  assertSyntheticCohortSeed(seedData);
  const header =
    'tenant_id,cohort_month,active_customers,retained_customers,mrr_cents,churned_cents,synthetic,dataset';
  const lines = seedData.rows.map((row) =>
    [
      row.tenantId,
      row.cohortMonth,
      row.activeCustomers,
      row.retainedCustomers,
      row.mrrCents,
      row.churnedCents,
      'true',
      row.dataset,
    ].join(','),
  );
  return [header, ...lines].join('\n');
}
