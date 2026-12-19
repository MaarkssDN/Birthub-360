import { describe, expect, it } from 'vitest';
import {
  computePhoneticKeyPtBr,
  detectScoredDuplicates,
  jaroWinklerSimilarity,
  type ScoredCrmContact,
} from '../dedup.service.js';
import {
  type DedupConfidenceTier,
  evaluateMatchPairs,
  type MatchPair,
  tierForReasons,
} from '../dedupGroups.js';

/**
 * R1 (G4 Silas) — medição precisão/recall por tier em base SINTÉTICA
 * rotulada e adversarial: 256 contatos, 85 pares duplicados verdadeiros
 * e negativos difíceis sobrerrepresentados de propósito (telefone
 * compartilhado, e-mail genérico, CNPJ de matriz, homônimos). Por isso a
 * precisão aqui é estresse, NÃO estimativa da base real — e nenhum tier
 * atinge os 99% exigidos para merge automático: pré-seleção continua
 * exigindo revisão humana. Sem dado real, sem limiar promovido.
 */

const FIRST = [
  'Ana',
  'Bruno',
  'Carla',
  'Diego',
  'Elisa',
  'Fabio',
  'Gisele',
  'Heitor',
  'Igor',
  'Julia',
  'Kaique',
  'Larissa',
  'Marcos',
  'Natalia',
  'Otavio',
  'Paula',
  'Rafael',
  'Sabrina',
  'Tiago',
  'Vanessa',
  'Wagner',
  'Yasmin',
  'Andre',
  'Beatriz',
  'Caio',
  'Daniela',
  'Eduardo',
  'Fernanda',
  'Gabriel',
  'Helena',
  'Ivan',
  'Jessica',
  'Kleber',
  'Luciana',
  'Marcelo',
  'Nadia',
  'Orlando',
  'Patricia',
  'Renan',
  'Simone',
  'Tales',
  'Ursula',
  'Vinicius',
  'Wesley',
  'Ximena',
  'Yuri',
  'Zeca',
  'Alice',
  'Breno',
  'Cintia',
];
const LAST = [
  'Almeida',
  'Barbosa',
  'Cardoso',
  'Duarte',
  'Esteves',
  'Ferreira',
  'Gomes',
  'Henriques',
  'Iglesias',
  'Junqueira',
  'Klein',
  'Lacerda',
  'Macedo',
  'Nogueira',
  'Oliveira',
  'Peixoto',
  'Queiroz',
  'Ribeiro',
  'Siqueira',
  'Teixeira',
  'Uchoa',
  'Vasques',
  'Werneck',
  'Xavier',
  'Yamamoto',
  'Zanetti',
  'Aguiar',
  'Bittencourt',
  'Cavalcanti',
  'Drummond',
  'Espindola',
  'Falcao',
  'Galvao',
  'Horta',
  'Ibrahim',
  'Jardim',
  'Kfouri',
  'Leitao',
  'Maldonado',
  'Noronha',
  'Ornellas',
  'Pacheco',
  'Quintela',
  'Rangel',
  'Sales',
  'Tavares',
  'Urbano',
  'Valente',
  'Wanderley',
  'Ximenes',
];

function buildSyntheticBase(): { contacts: ScoredCrmContact[]; truth: MatchPair[] } {
  const org = 'org-sintetica';
  const contacts: ScoredCrmContact[] = [];
  const truth: MatchPair[] = [];
  const acceptedNames: string[] = [];
  // Nome único garantido: sem colisão fonética e longe no fuzzy (< 0,88),
  // para nenhum FP nascer de acidente do gerador — só dos negativos rotulados.
  const uniqueName = (): string => {
    for (let i = acceptedNames.length * 31 + 7; ; i += 31) {
      const candidate = `${FIRST[i % 50]} ${LAST[Math.floor(i / 50) % 50]} ${LAST[(i * 7 + 13) % 50]}`;
      const ok = acceptedNames.every(
        (n) =>
          computePhoneticKeyPtBr(n) !== computePhoneticKeyPtBr(candidate) &&
          jaroWinklerSimilarity(n.toLowerCase(), candidate.toLowerCase()) < 0.88,
      );
      if (ok) {
        acceptedNames.push(candidate);
        return candidate;
      }
    }
  };
  let phoneSeq = 0;
  const phone = () => `+55 16 9${String(80_000_000 + phoneSeq++ * 137).slice(0, 8)}`;
  const pair = (
    prefix: string,
    a: Partial<ScoredCrmContact>,
    b: Partial<ScoredCrmContact>,
    isTruth: boolean,
    sameName = true,
  ) => {
    const n = contacts.length;
    const nameA = uniqueName();
    const nameB = sameName ? nameA : uniqueName();
    contacts.push({ id: `${prefix}${n}a`, organizationId: org, name: nameA, ...a });
    contacts.push({ id: `${prefix}${n}b`, organizationId: org, name: nameB, ...b });
    if (isTruth) truth.push({ aId: `${prefix}${n}a`, bId: `${prefix}${n}b` });
  };

  // Verdadeiros: 30 e-mail (A), 20 documento (A), 20 telefone (A-).
  for (let i = 0; i < 30; i++) {
    const email = `pessoa${i}@exemplo-sintetico.com`;
    pair(
      'te',
      { email, phone: phone() },
      { email: ` ${email.toUpperCase()} `, phone: phone() },
      true,
    );
  }
  for (let i = 0; i < 20; i++) {
    const doc = String(10_000_000_000 + i * 111_111);
    pair(
      'td',
      { document: doc, email: `doc${i}a@exemplo-sintetico.com` },
      {
        document: `${doc.slice(0, 3)}.${doc.slice(3, 6)}.${doc.slice(6, 9)}-${doc.slice(9)}`,
        email: `doc${i}b@exemplo-sintetico.com`,
      },
      true,
    );
  }
  for (let i = 0; i < 20; i++) {
    const shared = phone();
    pair(
      'tp',
      { phone: shared, email: `tel${i}a@exemplo-sintetico.com` },
      { phone: shared.replace('+55 ', ''), email: `tel${i}b@exemplo-sintetico.com` },
      true,
    );
  }
  // Verdadeiros só por nome (C): variante fonética/fuzzy, sem chave forte.
  const nameVariants: Array<[string, string]> = [
    ['Phelipe Sintetico Um', 'Felipe Sintetico Um'],
    ['Yuri Sintetico Dois', 'Iuri Sintetico Dois'],
    ['Anna Sintetica Tres', 'Ana Sintetica Tres'],
    ['Wagner Sintetico Quatro', 'Vagner Sintetico Quatro'],
    ['Zelia Sintetica Cinco', 'Selia Sintetica Cinco'],
    ['Thiago Sintetico Seis', 'Tiago Sintetico Seis'],
    ['Katia Sintetica Sete', 'Catia Sintetica Sete'],
    ['Yasmin Sintetica Oito', 'Iasmin Sintetica Oito'],
    ['Wallace Sintetico Nove', 'Vallace Sintetico Nove'],
    ['Philipe Sintetico Dez', 'Filipe Sintetico Dez'],
  ];
  nameVariants.forEach(([nameA, nameB], i) => {
    contacts.push({ id: `tn${i}a`, organizationId: org, name: nameA });
    contacts.push({ id: `tn${i}b`, organizationId: org, name: nameB });
    truth.push({ aId: `tn${i}a`, bId: `tn${i}b` });
  });
  // Verdadeiros não encontráveis: nome, e-mail e telefone todos mudaram.
  for (let i = 0; i < 5; i++) {
    pair(
      'tx',
      { email: `antes${i}@exemplo-sintetico.com`, phone: phone() },
      { email: `depois${i}@exemplo-sintetico.com`, phone: phone() },
      true,
      false,
    );
  }

  // Negativos difíceis (pessoas distintas): 10 telefone compartilhado (A-),
  // 5 e-mail genérico (A), 3 CNPJ de matriz (A), 10 homônimos (C).
  for (let i = 0; i < 10; i++) {
    const shared = `+55 16 3333-${1000 + i}`;
    pair(
      'np',
      { phone: shared, email: `familia${i}a@exemplo-sintetico.com` },
      { phone: shared, email: `familia${i}b@exemplo-sintetico.com` },
      false,
      false,
    );
  }
  for (let i = 0; i < 5; i++) {
    const email = `contato@empresa-sintetica-${i}.com`;
    pair('ne', { email, phone: phone() }, { email, phone: phone() }, false, false);
  }
  for (let i = 0; i < 3; i++) {
    const doc = String(20_000_000_000_000 + i * 111_111);
    pair(
      'nd',
      { document: doc, email: `matriz${i}a@exemplo-sintetico.com` },
      { document: doc, email: `matriz${i}b@exemplo-sintetico.com` },
      false,
      false,
    );
  }
  for (let i = 0; i < 10; i++) {
    pair(
      'nh',
      { email: `homonimo${i}a@exemplo-sintetico.com`, phone: phone() },
      { email: `homonimo${i}b@exemplo-sintetico.com`, phone: phone() },
      false,
    );
  }
  // Cross-tenant: mesmo e-mail e nome em outra org nunca casa.
  for (let i = 0; i < 5; i++) {
    const name = uniqueName();
    const email = `cross${i}@exemplo-sintetico.com`;
    contacts.push({ id: `nc${i}a`, organizationId: org, name, email });
    contacts.push({ id: `nc${i}b`, organizationId: 'org-outra', name, email });
  }
  for (let i = 0; i < 20; i++) {
    contacts.push({
      id: `s${i}`,
      organizationId: org,
      name: uniqueName(),
      email: `unico${i}@exemplo-sintetico.com`,
      phone: phone(),
    });
  }
  return { contacts, truth };
}

describe('R1 — precisão/recall por tier em base sintética rotulada (256 contatos, 85 verdades)', () => {
  const { contacts, truth } = buildSyntheticBase();
  const matches = detectScoredDuplicates(contacts);
  const predictedFor = (tiers: DedupConfidenceTier[]): MatchPair[] =>
    matches
      .filter((m) => tiers.includes(tierForReasons(m.reasons)))
      .map((m) => ({ aId: m.primaryId, bId: m.duplicateId }));

  it('base tem o tamanho rotulado e nenhum match cross-tenant', () => {
    expect(contacts).toHaveLength(256);
    expect(truth).toHaveLength(85);
    expect(
      matches.some((m) => m.primaryId.startsWith('nc') || m.duplicateId.startsWith('nc')),
    ).toBe(false);
  });

  it('tier A isolado: 50 TP, 8 FP (5 e-mail genérico + 3 CNPJ matriz)', () => {
    const metrics = evaluateMatchPairs(predictedFor(['A']), truth);
    expect(metrics).toMatchObject({ truePositives: 50, falsePositives: 8, falseNegatives: 35 });
    expect(metrics.precision).toBeCloseTo(50 / 58, 10);
    expect(metrics.recall).toBeCloseTo(50 / 85, 10);
  });

  it('tier A- isolado: 20 TP, 10 FP (telefone compartilhado)', () => {
    const metrics = evaluateMatchPairs(predictedFor(['A-']), truth);
    expect(metrics).toMatchObject({ truePositives: 20, falsePositives: 10 });
    expect(metrics.precision).toBeCloseTo(20 / 30, 10);
  });

  it('tier C isolado: 9 TP, 10 FP (homônimos); Katia/Catia é FN conhecido', () => {
    const metrics = evaluateMatchPairs(predictedFor(['C']), truth);
    expect(metrics).toMatchObject({ truePositives: 9, falsePositives: 10 });
    expect(metrics.precision).toBeCloseTo(9 / 19, 10);
  });

  it('acumulado A+A- (pré-selecionável): precisão 79,55%, recall 82,35%', () => {
    const metrics = evaluateMatchPairs(predictedFor(['A', 'A-']), truth);
    expect(metrics).toMatchObject({ truePositives: 70, falsePositives: 18, falseNegatives: 15 });
    expect(metrics.precision).toBeCloseTo(70 / 88, 10);
    expect(metrics.recall).toBeCloseTo(70 / 85, 10);
  });

  it('todos os tiers: precisão 73,83%, recall 92,94%, 6 FN (5 sem chave + 1 grafia)', () => {
    const metrics = evaluateMatchPairs(predictedFor(['A', 'A-', 'B', 'C']), truth);
    expect(metrics).toMatchObject({ truePositives: 79, falsePositives: 28, falseNegatives: 6 });
    expect(metrics.precision).toBeCloseTo(79 / 107, 10);
    expect(metrics.recall).toBeCloseTo(79 / 85, 10);
  });

  it('nenhum acumulado atinge 99% de precisão — merge automático segue proibido', () => {
    for (const tiers of [['A'], ['A', 'A-'], ['A', 'A-', 'B', 'C']] as DedupConfidenceTier[][]) {
      expect(evaluateMatchPairs(predictedFor(tiers), truth).precision).toBeLessThan(0.99);
    }
  });
});
