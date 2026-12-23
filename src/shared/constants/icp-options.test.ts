import { describe, expect, it } from 'vitest';
import { ESTADO_OPTIONS, ESTADO_UF_OPTIONS, normalizeEstadoOption } from './icp-options.js';

describe('normalizeEstadoOption (datalist estado id4259)', () => {
  it('sigla em qualquer caixa vira o nome canônico', () => {
    expect(normalizeEstadoOption('SP')).toBe('São Paulo');
    expect(normalizeEstadoOption('sp')).toBe('São Paulo');
    expect(normalizeEstadoOption(' rj ')).toBe('Rio de Janeiro');
    expect(normalizeEstadoOption('DF')).toBe('Distrito Federal');
  });

  it('nome sem acento/caixa/espaços extras vira o nome canônico', () => {
    expect(normalizeEstadoOption('Sao Paulo')).toBe('São Paulo');
    expect(normalizeEstadoOption('são  paulo')).toBe('São Paulo');
    expect(normalizeEstadoOption('CEARA')).toBe('Ceará');
    expect(normalizeEstadoOption('mato grosso do sul')).toBe('Mato Grosso do Sul');
    expect(normalizeEstadoOption('Para')).toBe('Pará');
    expect(normalizeEstadoOption('Paraiba')).toBe('Paraíba');
  });

  it('formas "Nome - UF" e "UF - Nome" resolvem pelo trecho reconhecido', () => {
    expect(normalizeEstadoOption('São Paulo - SP')).toBe('São Paulo');
    expect(normalizeEstadoOption('SP - São Paulo')).toBe('São Paulo');
    expect(normalizeEstadoOption('Minas Gerais/MG')).toBe('Minas Gerais');
  });

  it('todas as siglas e nomes canônicos fazem round-trip', () => {
    expect(ESTADO_UF_OPTIONS).toHaveLength(ESTADO_OPTIONS.length);
    ESTADO_OPTIONS.forEach((nome, i) => {
      expect(normalizeEstadoOption(nome)).toBe(nome);
      expect(normalizeEstadoOption(ESTADO_UF_OPTIONS[i])).toBe(nome);
      expect(normalizeEstadoOption(ESTADO_UF_OPTIONS[i].toLowerCase())).toBe(nome);
    });
  });

  it('vazio volta vazio e não reconhecido volta só aparado, sem apagar', () => {
    expect(normalizeEstadoOption('')).toBe('');
    expect(normalizeEstadoOption('   ')).toBe('');
    expect(normalizeEstadoOption(null)).toBe('');
    expect(normalizeEstadoOption(undefined)).toBe('');
    expect(normalizeEstadoOption('  Grande SP ')).toBe('Grande SP');
    expect(normalizeEstadoOption('XX')).toBe('XX');
  });
});
