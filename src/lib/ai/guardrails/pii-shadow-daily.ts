/**
 * Shadow diário sintético + canário do piloto de enforce.
 *
 * Sequência aprovada pelo Marcelo (2026-12-13): 7 dias de shadow diário
 * satisfatório + CI verde antes do piloto isolado; parecer até 7 dias
 * após os gates. Este módulo produz o relatório de um dia (seed própria)
 * e o agregado de 7 dias, só com contadores/taxas — nunca texto ou valor.
 * Rodar 7 seeds de uma vez NÃO substitui os 7 dias corridos: o agregado
 * declara `simulatedDays` e quem registra o shadow real informa as datas.
 */
import { assessEnforceCriteria, enforceExternalPilot } from './pii-enforce-pilot.js';
import { observePii } from './pii-observation.js';
import { detectPII } from './pii.guard.js';

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}
function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}
function cpfFromBase(base9: string): string {
  const digits = base9.split('').map(Number);
  const dv = (arr: number[], start: number) => {
    const sum = arr.reduce((acc, d, i) => acc + d * (start - i), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const d1 = dv(digits, 10);
  const d2 = dv([...digits, d1], 11);
  const all = `${base9}${d1}${d2}`;
  return `${all.slice(0, 3)}.${all.slice(3, 6)}.${all.slice(6, 9)}-${all.slice(9)}`;
}

const NAMES = [
  'Mariana Silva',
  'Joao Pereira',
  'Ana Beatriz Costa',
  'Carlos Eduardo Lima',
] as const;
const COMPANIES = ['Atlas Gerenciadora', 'Vetor Logistica Ltda', 'Prisma Tecnologia'] as const;
const STREETS = [
  'Rua das Palmeiras',
  'Avenida Brasil',
  'Rua Sao Jose',
  'Avenida Paulista',
] as const;

interface SyntheticDoc {
  text: string;
  kind: 'tier1' | 'negative' | 'policy';
  secret?: string;
}

function buildDay(seed: number): SyntheticDoc[] {
  const rand = rng(seed);
  const docs: SyntheticDoc[] = [];
  for (let i = 0; i < 100; i++) {
    const base = String(100000000 + Math.floor(rand() * 899999999));
    const cpf = cpfFromBase(base);
    const email = `pessoa${seed % 997}.${i}@provedor.com.br`;
    const phone = `16 9${8000 + Math.floor(rand() * 1999)}-${1000 + Math.floor(rand() * 9000)}`;
    const pix = `${seed.toString(16).padStart(8, '0')}-e12b-42d1-a456-${String(100000000000 + i)}`;
    const variants: SyntheticDoc[] = [
      { text: `cliente ${pick(rand, NAMES)}, CPF ${cpf}`, kind: 'tier1', secret: cpf },
      { text: `contato pessoal ${email} para retorno`, kind: 'tier1', secret: email },
      { text: `telefone ${phone} do responsavel`, kind: 'tier1', secret: phone },
      { text: `chave Pix ${pix} para reembolso`, kind: 'tier1', secret: pix },
    ];
    docs.push(variants[i % variants.length]);
  }
  for (let i = 0; i < 100; i++) {
    const templates: SyntheticDoc[] = [
      {
        text: `pedido ${100000 + i} aprovado para ${pick(rand, COMPANIES)} em Ribeirao Preto`,
        kind: 'negative',
      },
      { text: `reuniao comercial as ${9 + (i % 8)}h sobre a proposta ${i}`, kind: 'negative' },
      { text: `protocolo interno ${seed}-${i} sem dado pessoal`, kind: 'negative' },
      {
        text: `filial na ${pick(rand, STREETS)}, ${100 + i} - Centro, contato@empresa.example`,
        kind: 'policy',
      },
    ];
    docs.push(templates[i % templates.length]);
  }
  return docs;
}

export interface ShadowDayReport {
  seed: number;
  documents: number;
  tier1Recall: number;
  evaluationLeakage: number;
  falsePositiveRate: number;
  syntheticCanaryLeakage: number;
  legacyLossRate: number;
  divergence: { agree: number; p4Only: number; legacyOnly: number };
  /** Latência p95 da observação por documento; critério v2 ≤ 100 ms. */
  latencyMsP95?: number;
  satisfactory: boolean;
}

/** Um dia de shadow sintético: observação + canário do enforce piloto. */
/** Critérios aprovados do dia satisfatório (decisão do Marcelo, 2026-12-13). */
export function meetsShadowCriteria(r: ShadowDayReport): boolean {
  // G4 R1: Infinity/-Infinity/NaN não podem satisfazer limiar (ex.:
  // recall Infinity >= 0,99 ou vazamento -Infinity <= 0,01 passariam).
  const rates = [
    r.tier1Recall,
    r.evaluationLeakage,
    r.falsePositiveRate,
    r.syntheticCanaryLeakage,
    r.legacyLossRate,
  ];
  if (!rates.every((v) => Number.isFinite(v))) return false;
  if (r.latencyMsP95 !== undefined && !Number.isFinite(r.latencyMsP95)) return false;
  return (
    r.tier1Recall >= 0.99 &&
    r.evaluationLeakage <= 0.01 &&
    r.falsePositiveRate <= 0.02 &&
    r.syntheticCanaryLeakage === 0 &&
    r.legacyLossRate === 0 &&
    (r.latencyMsP95 === undefined || r.latencyMsP95 <= 100)
  );
}

export function runShadowDay(seed: number): ShadowDayReport {
  if (!Number.isFinite(seed)) throw new RangeError('seed do shadow precisa ser número finito');
  const docs = buildDay(seed);
  let tier1Total = 0;
  let tier1Detected = 0;
  let negatives = 0;
  let falsePositives = 0;
  let canaryTotal = 0;
  let canaryLeaked = 0;
  let legacyBlockedTier1 = 0;
  let legacyLost = 0;
  const divergence = { agree: 0, p4Only: 0, legacyOnly: 0 };
  const latencies: number[] = [];

  for (const doc of docs) {
    const legacy = detectPII(doc.text);
    const started = performance.now();
    const report = observePii(doc.text, { legacyBlocked: legacy.blocked });
    latencies.push(performance.now() - started);
    if (report.divergence) divergence[report.divergence] += 1;
    if (doc.kind === 'tier1') {
      tier1Total += 1;
      if (report.actionTotal > 0) tier1Detected += 1;
      if (legacy.blocked) {
        legacyBlockedTier1 += 1;
        if (report.actionTotal === 0) legacyLost += 1;
      }
      // Canário: enforce piloto com travas declaradas; vazamento é o
      // segredo sintético sobreviver à redação.
      canaryTotal += 1;
      try {
        const result = enforceExternalPilot(doc.text, {
          enabled: true,
          environment: 'synthetic-pilot',
          legalBasisRegistered: true,
          shadowDaysSatisfactory: 7,
          ciGreen: true,
        });
        if (doc.secret && result.redacted.includes(doc.secret)) canaryLeaked += 1;
      } catch {
        // Bloqueio fail-closed não é vazamento.
      }
    } else if (doc.kind === 'negative') {
      negatives += 1;
      if (report.actionTotal > 0) falsePositives += 1;
    }
  }

  const tier1Recall = tier1Total ? tier1Detected / tier1Total : 0;
  const report: ShadowDayReport = {
    seed,
    documents: docs.length,
    tier1Recall,
    evaluationLeakage: 1 - tier1Recall,
    falsePositiveRate: negatives ? falsePositives / negatives : 0,
    syntheticCanaryLeakage: canaryTotal ? canaryLeaked / canaryTotal : 0,
    legacyLossRate: legacyBlockedTier1 ? legacyLost / legacyBlockedTier1 : 0,
    divergence,
    latencyMsP95: [...latencies].sort((a, b) => a - b)[
      Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))
    ],
    satisfactory: false,
  };
  report.satisfactory = meetsShadowCriteria(report);
  return report;
}

export interface ShadowWeekReport {
  days: ShadowDayReport[];
  satisfactoryDays: number;
  /** Seeds simuladas não são dias corridos; registro real é do operador. */
  simulatedDays: true;
  criteria: { approved: boolean; failures: string[] };
}

/** Agrega 7 dias (seeds) e avalia os critérios aprovados pelo Marcelo. */
export function runShadowWeek(startSeed: number, ciGreen: boolean): ShadowWeekReport {
  const days = Array.from({ length: 7 }, (_, i) => runShadowDay(startSeed + i));
  const satisfactoryDays = days.filter((d) => d.satisfactory).length;
  const worst = (fn: (d: ShadowDayReport) => number) => Math.max(...days.map(fn));
  const criteria = assessEnforceCriteria({
    tier1Recall: Math.min(...days.map((d) => d.tier1Recall)),
    evaluationLeakage: worst((d) => d.evaluationLeakage),
    falsePositiveRate: worst((d) => d.falsePositiveRate),
    syntheticCanaryLeakage: worst((d) => d.syntheticCanaryLeakage),
    legacyLossRate: worst((d) => d.legacyLossRate),
    shadowDaysSatisfactory: satisfactoryDays,
    ciGreen,
  });
  return { days, satisfactoryDays, simulatedDays: true, criteria };
}
