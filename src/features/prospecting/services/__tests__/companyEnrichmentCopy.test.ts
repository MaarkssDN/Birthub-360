import { describe, expect, it } from 'vitest';

import { PrismaCompanyCacheRepository } from '../../infra/PrismaCompanyCacheRepository';
import { CompanyEnrichmentService } from '../companyEnrichment.service';

/**
 * FIX-PROSPECCAO-45 — o enriquecimento por CNPJ limpava com `replace(/\D/g, '')` cru e o
 * cache de empresas chaveava pela string crua. Cópia de PDF/planilha/página traz o CNPJ em
 * largura total (`００．０００．０００／０００１-９１`): o `\D` apagava os dígitos fullwidth,
 * o CNPJ real virava chave vazia e TODAS as empresas copiadas colidiam no mesmo registro
 * fantasma do cache de 30 dias — a segunda empresa recebia o enriquecimento da primeira.
 * Só-invisível também virava a mesma chave vazia. No repositório direto, CNPJ pontuado,
 * só dígitos e fullwidth eram três chaves distintas para a mesma empresa.
 */
describe('FIX-PROSPECCAO-45 — CNPJ copiado fullwidth/invisível no enriquecimento e no cache', () => {
  it('CNPJ fullwidth enriquece na forma limpa e não colide com outra empresa', async () => {
    const service = new CompanyEnrichmentService();

    const first = await service.enrichByCnpj('００．０００．０００／０００１-９１');
    expect(first.cnpj).toBe('00000000000191');

    const second = await service.enrichByCnpj('１１．２２２．３３３／０００１\u200b-８１');
    expect(second.cnpj).toBe('11222333000181');
    expect(second.name).not.toBe(first.name);

    // A mesma empresa na forma limpa/pontuada acerta o mesmo registro em cache.
    const again = await service.enrichByCnpj('00.000.000/0001-91');
    expect(again.cnpj).toBe('00000000000191');
    expect(again.cachedAt).toBe(first.cachedAt);
  });

  it('CNPJ só-invisível é erro visível, nunca registro fantasma em cache', async () => {
    const service = new CompanyEnrichmentService();

    await expect(service.enrichByCnpj('\u200b\ufeff')).rejects.toThrow();
    await expect(service.enrichByCnpj('')).rejects.toThrow();
  });

  it('repositório direto: pontuado/dígitos/fullwidth são a mesma chave; só-invisível não grava nem consulta', async () => {
    const repo = new PrismaCompanyCacheRepository();

    const saved = await repo.set({ cnpj: '00.000.000/0001-91', name: 'Ａｃｍｅ\u200b Ｌｔｄａ' });
    expect(saved.cnpj).toBe('00000000000191');
    expect(saved.name).toBe('Acme Ltda');

    await expect(repo.get('00000000000191')).resolves.toMatchObject({ name: 'Acme Ltda' });
    await expect(repo.get('０００００００００００１９１')).resolves.toMatchObject({
      name: 'Acme Ltda',
    });

    await expect(repo.get('\u200b\ufeff')).resolves.toBeNull();
    await expect(repo.set({ cnpj: '\u200b', name: 'Fantasma' })).rejects.toThrow();
    await expect(repo.get('')).resolves.toBeNull();
  });
});
