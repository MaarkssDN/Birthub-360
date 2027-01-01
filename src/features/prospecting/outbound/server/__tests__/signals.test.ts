import { describe, expect, it } from 'vitest';
import {
  detectNewOperationSignalFromCnpj,
  detectSignalsForLead,
  isSignalActive,
} from '../signals.js';

/**
 * MIS-043 (Squad H40) — sinal `nova_operacao` só com Base A sintética:
 * empresa recém-aberta mas com situação cadastral consta e não-ATIVA
 * (BAIXADA/SUSPENSA/INAPTA/NULA) não é momento de compra e não gera sinal
 * para o Intent Score. Situação ausente não suprime (fonte não confirmou).
 */
const NOW = new Date('2026-12-17T12:00:00.000Z');
const RECENT = '2026-09-01';

describe('detectNewOperationSignalFromCnpj — situação cadastral', () => {
  it.each(['BAIXADA', 'SUSPENSA', 'INAPTA', 'NULA', ' baixada '])(
    'não gera sinal com situação %s',
    (situacao_cadastral) => {
      expect(
        detectNewOperationSignalFromCnpj(
          { data_inicio_atividade: RECENT, situacao_cadastral },
          NOW,
        ),
      ).toBeUndefined();
    },
  );

  it('gera sinal com situação ATIVA (com espaços/caixa normalizados)', () => {
    const signal = detectNewOperationSignalFromCnpj(
      { data_inicio_atividade: RECENT, situacao_cadastral: ' ativa ' },
      NOW,
    );
    expect(signal?.type).toBe('nova_operacao');
    expect(signal?.confidence).toBe(0.75);
  });

  it('reforça confiança quando ATIVA desde perto da abertura', () => {
    const signal = detectNewOperationSignalFromCnpj(
      {
        data_inicio_atividade: RECENT,
        situacao_cadastral: 'ATIVA',
        data_situacao_cadastral: '2026-09-10',
      },
      NOW,
    );
    expect(signal?.confidence).toBe(0.85);
  });

  it('situação ausente ou vazia não suprime o sinal', () => {
    expect(detectNewOperationSignalFromCnpj({ data_inicio_atividade: RECENT }, NOW)?.type).toBe(
      'nova_operacao',
    );
    expect(
      detectNewOperationSignalFromCnpj(
        { data_inicio_atividade: RECENT, situacao_cadastral: '  ' },
        NOW,
      )?.type,
    ).toBe('nova_operacao');
  });

  it('detectSignalsForLead não emite sinal para empresa baixada', () => {
    expect(
      detectSignalsForLead(
        { name: 'Empresa Sintética' },
        {
          cnpjData: { data_inicio_atividade: RECENT, situacao_cadastral: 'BAIXADA' },
          now: NOW,
        },
      ),
    ).toEqual([]);
  });
});

describe('FIX-PROSPECCAO-49 — sinal copiado fullwidth/invisível casa a forma limpa', () => {
  it('data e situação ATIVA em variante geram sinal reforçado com evidência limpa', () => {
    const signal = detectNewOperationSignalFromCnpj(
      {
        data_inicio_atividade: '２０２６-０９-０１\u200b',
        situacao_cadastral: 'ＡＴＩＶＡ\ufeff',
        data_situacao_cadastral: '２０２６-０９-１０',
      },
      NOW,
    );
    expect(signal?.type).toBe('nova_operacao');
    expect(signal?.confidence).toBe(0.85);
    expect(signal?.evidence.join(' ')).toContain('2026-09-01');
    expect(signal?.evidence.join(' ')).toContain('2026-09-10');
  });

  it('situação só-invisível vale como ausente e BAIXADA em variante segue sem sinal', () => {
    expect(
      detectNewOperationSignalFromCnpj(
        { data_inicio_atividade: RECENT, situacao_cadastral: '\u200b\ufeff' },
        NOW,
      )?.type,
    ).toBe('nova_operacao');
    expect(
      detectNewOperationSignalFromCnpj(
        { data_inicio_atividade: RECENT, situacao_cadastral: 'ＢＡＩＸＡＤＡ\u200b' },
        NOW,
      ),
    ).toBeUndefined();
  });

  it('expiresAt em variante não mantém sinal expirado ativo', () => {
    const base = {
      type: 'nova_operacao' as const,
      observedAt: NOW.toISOString(),
      source: 'cnpj_receita_federal',
      evidence: [],
      confidence: 0.75,
      commercialRelevance: 0.5,
    };
    expect(isSignalActive({ ...base, expiresAt: '２０２６-１２-０１T00:00:00.000Z' }, NOW)).toBe(
      false,
    );
    expect(isSignalActive({ ...base, expiresAt: '２０２７-０６-０１T00:00:00.000Z' }, NOW)).toBe(
      true,
    );
  });
});
