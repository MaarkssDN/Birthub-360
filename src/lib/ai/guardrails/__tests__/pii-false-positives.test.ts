import { describe, expect, it } from 'vitest';
import { evaluateFalsePositives, type FalsePositiveCategory } from '../pii-harness.js';
import { PII_ACTION_THRESHOLD, PII_REVIEW_THRESHOLD, detectPiiBr } from '../pii-recognizers-br.js';

// Corpus sintético de negativos duros (seed fixa, nenhum dado real).
// Objetivo: FP acionável por categoria antes de qualquer enforce —
// redação/bloqueio de texto comercial legítimo é o custo que a observação
// precisa quantificar para a decisão de critério voltar ao Marcelo.
let state = 20261213 >>> 0;
const rnd = () => {
  state = (state * 1664525 + 1013904223) >>> 0;
  return state / 2 ** 32;
};
const digits = (n: number) => Array.from({ length: n }, () => Math.floor(rnd() * 10)).join('');
const uuid = () =>
  `${digits(8)}-${digits(4)}-4${digits(3)}-a${digits(3)}-${digits(12)}`.replace(
    /\d/g,
    (d) => '0123456789abcdef'[Number(d) % 16],
  );
const many = (n: number, make: () => string) => Array.from({ length: n }, make);

const CATEGORIES: FalsePositiveCategory[] = [
  {
    name: 'comercial-operacional',
    expected: 'preserve',
    documents: many(
      100,
      () =>
        [
          `pedido PED-${digits(6)} confirmado para entrega`,
          `protocolo ${digits(9)} aberto no sistema`,
          `SKU-${digits(6)} em estoque no centro de distribuicao`,
          `identificador interno ${uuid()} registrado`,
          `reuniao em ${10 + Math.floor(rnd() * 18)}/0${1 + Math.floor(rnd() * 9)}/2026 as 10h`,
          `valor total R$ ${digits(3)},90 aprovado no orcamento`,
          `versao 2.${Math.floor(rnd() * 9)}.${Math.floor(rnd() * 9)} publicada`,
          `codigo de rastreio BR${digits(9)}BR postado`,
          `central de atendimento 0800 ${digits(3)} ${digits(4)} gratuita`,
          `operacao em Ribeirao Preto com coleta diaria`,
        ][Math.floor(rnd() * 10)],
    ),
  },
  {
    name: 'formato-sem-contexto',
    expected: 'review',
    documents: many(
      100,
      () =>
        [
          `codigo ${digits(5)}-${digits(3)} solto no relatorio`,
          `codigo ${['ABC', 'XYZ', 'BRA'][Math.floor(rnd() * 3)]}${Math.floor(rnd() * 10)}D${digits(2)} solto`,
          `codigo ${digits(2)}.${digits(3)}.${digits(3)}-${Math.floor(rnd() * 10)} solto`,
        ][Math.floor(rnd() * 3)],
    ),
  },
  {
    name: 'checksum-invalido-sem-contexto',
    expected: 'review',
    documents: many(
      60,
      () =>
        [
          // CPF/CNPJ/cartão com dígito verificador quebrado de propósito
          // (valores fixos inválidos; aleatório acertaria o DV por acaso).
          `sequencia 111.222.333-44 no teste de formato ${digits(3)}`,
          `sequencia 11.222.333/0001-82 no teste ${digits(3)}`,
          `numero 4111 1111 1111 1112 no teste de pagamento ${digits(3)}`,
        ][Math.floor(rnd() * 3)],
    ),
  },
  {
    name: 'documento-fiscal',
    expected: 'review',
    documents: many(
      40,
      () =>
        [
          `nota fiscal ${digits(4)} ${digits(4)} ${digits(4)} ${digits(4)} emitida`,
          `linha digitavel ${digits(5)}.${digits(5)} ${digits(5)}.${digits(6)} conferida`,
        ][Math.floor(rnd() * 2)],
    ),
  },
  {
    // Ação automática conhecida; preservar ou não é decisão de política
    // pendente (e-mail genérico, empresa, endereço comercial). Contada à
    // parte para não maquiar o FP das categorias acima.
    name: 'politica-preservacao-pendente',
    expected: 'policy',
    documents: [
      'fale com contato@empresa.example para suporte',
      'exemplo no manual: usuario@example.com',
      'cliente Atlas Gerenciadora relatou atraso na coleta',
      'filial na Rua das Palmeiras, 123 - Centro',
    ],
  },
];

const results = evaluateFalsePositives(CATEGORIES, detectPiiBr, {
  action: PII_ACTION_THRESHOLD,
  review: PII_REVIEW_THRESHOLD,
});
const byName = new Map(results.map((r) => [r.name, r]));

describe('harness de falsos positivos — negativos duros sintéticos', () => {
  it('comercial/operacional: zero ação e zero revisão', () => {
    const r = byName.get('comercial-operacional');
    expect(r?.actionDocuments).toBe(0);
    expect(r?.reviewDocuments).toBe(0);
  });

  it('formato sem contexto (CEP/placa/RG): só revisão, nunca ação', () => {
    const r = byName.get('formato-sem-contexto');
    expect(r?.actionDocuments).toBe(0);
    expect(r?.reviewDocuments).toBeGreaterThan(0);
  });

  it('checksum inválido sem contexto: só revisão, nunca ação', () => {
    const r = byName.get('checksum-invalido-sem-contexto');
    expect(r?.actionDocuments).toBe(0);
  });

  it('documento fiscal: fragmentos não viram ação automática', () => {
    const r = byName.get('documento-fiscal');
    expect(r?.actionDocuments).toBe(0);
  });

  it('política pendente é contada à parte, com entidade declarada', () => {
    const r = byName.get('politica-preservacao-pendente');
    expect(r?.actionByEntity.EMAIL_ADDRESS).toBe(2);
    expect(r?.actionByEntity.PERSON).toBe(1);
    expect(r?.actionByEntity.ADDRESS).toBe(1);
  });

  it('FP acionável fora da política pendente é zero no corpus', () => {
    const foraDaPolitica = results.filter((r) => r.expected !== 'policy');
    const documentos = foraDaPolitica.reduce((acc, r) => acc + r.documents, 0);
    const fp = foraDaPolitica.reduce((acc, r) => acc + r.actionDocuments, 0);
    expect(documentos).toBe(300);
    expect(fp).toBe(0);
  });
});
