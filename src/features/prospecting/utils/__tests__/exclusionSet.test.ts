import { describe, expect, it } from 'vitest';
import { ExclusionSet } from '../exclusionSet.js';

describe('ExclusionSet', () => {
  it('casa domínio com ponto final do host', () => {
    const exclusions = new ExclusionSet();
    exclusions.add('Empresa X', 'https://www.empresa-x.com.br/');
    expect(exclusions.has('Outra Grafia', 'empresa-x.com.br.')).toBe(true);
  });

  it('casa nome sem acento e com espaçamento diferente', () => {
    const exclusions = new ExclusionSet();
    exclusions.add('São Paulo  Logística');
    expect(exclusions.has('sao paulo logistica', 'https://splog.example.com')).toBe(true);
    expect(exclusions.has('SAO PAULO LOGISTICA')).toBe(true);
  });

  it('casa nome com pontuação e iniciais fragmentadas', () => {
    const exclusions = new ExclusionSet();
    exclusions.add('Acme S.A.');
    exclusions.add('A.B. Logística');
    // Sem domínio dos dois lados, a chave é o nome: pontuação não fragmenta.
    expect(exclusions.has('ACME SA')).toBe(true);
    expect(exclusions.has('AB Logistica')).toBe(true);
    // Sufixo societário distinto segue fora — não é a mesma chave.
    expect(exclusions.has('Acme Ltda.')).toBe(false);
  });

  it('casa nome com letra fullwidth e caractere invisível de cópia', () => {
    const exclusions = new ExclusionSet();
    exclusions.add('Acme S.A.');
    exclusions.add('São Paulo Logística');
    // Cópia de PDF/planilha: fullwidth não é descartada, invisível não
    // fragmenta o token — mesma empresa, segue excluída.
    expect(exclusions.has('Ａｃｍｅ ＳＡ')).toBe(true);
    expect(exclusions.has('Ac\u200Bme SA')).toBe(true);
    expect(exclusions.has('\uFEFFSao\u00A0Paulo Logistica')).toBe(true);
    // Nome distinto segue fora.
    expect(exclusions.has('Ａｃｍｅ Ltda')).toBe(false);
  });

  it('host inválido não vira chave de domínio', () => {
    const exclusions = new ExclusionSet();
    exclusions.add('Empresa Y', 'https://localhost');
    // Sem domínio válido dos dois lados, cai para o nome — empresa distinta não exclui.
    expect(exclusions.has('Empresa Z', 'https://localhost')).toBe(false);
    expect(exclusions.has('Empresa Y')).toBe(true);
  });
});
