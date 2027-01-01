import { describe, it, expect, vi } from 'vitest';
import {
  companySchema,
  companyUpdateSchema,
  contactSchema,
  contactUpdateSchema,
  leadSchema,
  leadUpdateSchema,
} from '@/lib/zod';

describe('Zod Schemas', () => {
  describe('companySchema', () => {
    it('should validate valid company', () => {
      const validCompany = {
        legalName: 'Test Corp',
        tradeName: 'Test',
      };
      const result = companySchema.safeParse(validCompany);
      expect(result.success).toBe(true);
    });

    it('should reject company without legalName', () => {
      const invalid = { tradeName: 'Test', legalName: '' };
      const result = companySchema.safeParse(invalid);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toBe('Razão Social é obrigatória');
      }
    });
  });

  describe('contactSchema', () => {
    it('should validate valid contact', () => {
      const validContact = {
        name: 'John Doe',
        companyId: '123',
      };
      const result = contactSchema.safeParse(validContact);
      expect(result.success).toBe(true);
    });

    it('should reject invalid email', () => {
      const invalid = {
        name: 'John Doe',
        companyId: '123',
        email: 'invalid-email',
      };
      const result = contactSchema.safeParse(invalid);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toBe('E-mail inválido');
      }
    });
  });

  describe('schemas de update sem defaults (FIX-LEADS-UPDATE-SCHEMA)', () => {
    it('PUT de lead sem status não injeta Lead Recebido', () => {
      expect(leadUpdateSchema.parse({ title: 'Novo título' })).toEqual({ title: 'Novo título' });
    });

    it('PUT de contato sem status não injeta Ativo', () => {
      expect(contactUpdateSchema.parse({ name: 'Ana' })).toEqual({ name: 'Ana' });
    });

    it('PUT de empresa sem campos não injeta status/phones/emails/tags', () => {
      expect(companyUpdateSchema.parse({ city: 'São Paulo' })).toEqual({ city: 'São Paulo' });
    });
  });

  describe('identidade só com espaços (FIX-LEADS-15)', () => {
    it('empresa com razão social/nome fantasia só-espaços é rejeitada', () => {
      expect(companySchema.safeParse({ legalName: '   ', tradeName: 'Test' }).success).toBe(false);
      expect(companySchema.safeParse({ legalName: 'Test Corp', tradeName: '  ' }).success).toBe(
        false,
      );
    });

    it('empresa normaliza bordas do nome', () => {
      const parsed = companySchema.parse({ legalName: '  Test Corp  ', tradeName: ' Test ' });
      expect(parsed.legalName).toBe('Test Corp');
      expect(parsed.tradeName).toBe('Test');
    });

    it('contato com nome só-espaços ou companyId em branco é rejeitado', () => {
      expect(contactSchema.safeParse({ name: '   ', companyId: '123' }).success).toBe(false);
      expect(contactSchema.safeParse({ name: 'Ana', companyId: '' }).success).toBe(false);
      expect(contactSchema.safeParse({ name: 'Ana', companyId: '   ' }).success).toBe(false);
    });

    it('contato normaliza bordas de nome e companyId', () => {
      const parsed = contactSchema.parse({ name: '  Ana  ', companyId: ' 123 ' });
      expect(parsed.name).toBe('Ana');
      expect(parsed.companyId).toBe('123');
    });

    it('PUT com nome só-espaços também é rejeitado (update herda o schema)', () => {
      expect(companyUpdateSchema.safeParse({ legalName: '   ' }).success).toBe(false);
      expect(contactUpdateSchema.safeParse({ name: '   ' }).success).toBe(false);
      expect(contactUpdateSchema.safeParse({ companyId: '' }).success).toBe(false);
    });
  });

  describe('listas da empresa (FIX-LEADS-16)', () => {
    const base = { legalName: 'Test Corp', tradeName: 'Test' };

    it('rejeita item vazio/só-espaços e e-mail inválido em create e update', () => {
      expect(companySchema.safeParse({ ...base, phones: [''] }).success).toBe(false);
      expect(companySchema.safeParse({ ...base, tags: ['   '] }).success).toBe(false);
      expect(companySchema.safeParse({ ...base, emails: ['nao-e-email'] }).success).toBe(false);
      expect(companyUpdateSchema.safeParse({ emails: [''] }).success).toBe(false);
      expect(companyUpdateSchema.safeParse({ phones: ['  '] }).success).toBe(false);
    });

    it('normaliza bordas/caixa do e-mail e remove duplicata', () => {
      const parsed = companySchema.parse({
        ...base,
        phones: [' 11 99999-0000 ', '11 99999-0000'],
        emails: [' Contato@Empresa.com ', 'contato@empresa.com'],
        tags: [' vip ', 'vip'],
      });
      expect(parsed.phones).toEqual(['11 99999-0000']);
      expect(parsed.emails).toEqual(['contato@empresa.com']);
      expect(parsed.tags).toEqual(['vip']);
    });
  });

  describe('owner e refs do lead com bordas (FIX-LEADS-17)', () => {
    it('owner só-espaços vira null (round-robin roda) e borda some', () => {
      expect(leadSchema.parse({ owner: '   ' }).owner).toBeNull();
      expect(leadSchema.parse({ owner: ' user-1 ' }).owner).toBe('user-1');
      expect(leadUpdateSchema.parse({ owner: '  ' }).owner).toBeNull();
    });

    it('ref só-espaços vira null (sem vínculo) e id com bordas normaliza', () => {
      const parsed = leadSchema.parse({
        companyId: '   ',
        contactId: ' contato-1 ',
        pipelineId: '',
        pipelineStageId: ' etapa-1 ',
      });
      expect(parsed.companyId).toBeNull();
      expect(parsed.contactId).toBe('contato-1');
      expect(parsed.pipelineId).toBeNull();
      expect(parsed.pipelineStageId).toBe('etapa-1');
    });
  });

  describe('owner e refs do lead com cópia invisível/fullwidth (FIX-LEADS-35)', () => {
    it('só-invisível vira null e fullwidth/invisível normaliza para o id limpo', () => {
      const parsed = leadSchema.parse({
        owner: '\u200B\uFEFF',
        companyId: 'ｃｏｍｐａｎｙ-１',
        contactId: 'contato\u200B-1',
        pipelineId: '\uFEFF',
        pipelineStageId: ' ｅｔａｐａ-１ ',
      });
      expect(parsed.owner).toBeNull();
      expect(parsed.companyId).toBe('company-1');
      expect(parsed.contactId).toBe('contato-1');
      expect(parsed.pipelineId).toBeNull();
      expect(parsed.pipelineStageId).toBe('etapa-1');
      expect(leadUpdateSchema.parse({ owner: 'ｕｓｅｒ-９' }).owner).toBe('user-9');
      expect(leadSchema.safeParse({ companyId: 'x'.repeat(129) }).success).toBe(false);
    });
  });

  describe('texto e moeda do lead na criação (FIX-LEADS-34)', () => {
    it('source/channel/title com bordas/invisível normalizam e só-invisível vira null', () => {
      const parsed = leadSchema.parse({
        source: ' Ｓｉｔｅ\u200B ',
        channel: '\uFEFF\u200B',
        title: '  Proposta\u200B Ana  ',
      });
      expect(parsed.source).toBe('Site');
      expect(parsed.channel).toBeNull();
      expect(parsed.title).toBe('Proposta Ana');
      expect(leadUpdateSchema.parse({ source: '   ' }).source).toBeNull();
    });

    it('title no teto após aparar passa e acima do teto segue rejeitado', () => {
      expect(leadSchema.parse({ title: ` ${'a'.repeat(180)} ` }).title).toHaveLength(180);
      expect(leadSchema.safeParse({ title: 'a'.repeat(181) }).success).toBe(false);
    });

    it('currency normaliza caixa/bordas/fullwidth e código inválido é rejeitado', () => {
      expect(leadSchema.parse({ currency: ' brl ' }).currency).toBe('BRL');
      expect(leadSchema.parse({ currency: 'ｕｓｄ' }).currency).toBe('USD');
      expect(leadSchema.parse({}).currency).toBeUndefined();
      expect(leadSchema.safeParse({ currency: '123' }).success).toBe(false);
      expect(leadSchema.safeParse({ currency: 'REAL' }).success).toBe(false);
      expect(leadUpdateSchema.safeParse({ currency: 'R$' }).success).toBe(false);
    });
  });

  describe('enums e data do lead com cópia invisível/fullwidth (FIX-LEADS-37)', () => {
    it('temperature/funnel/pic fullwidth/invisível normalizam, inválido segue rejeitado', () => {
      const parsed = leadSchema.parse({
        temperature: 'Ｑｕｅｎｔｅ',
        funnel: 'Ｌｅａｄ',
        pic: 'ＰＩＣ１＿Ｅｘｐａｎｓａｏ',
      });
      expect(parsed.temperature).toBe('Quente');
      expect(parsed.funnel).toBe('Lead');
      expect(parsed.pic).toBe('PIC1_Expansao');
      expect(leadUpdateSchema.parse({ temperature: 'Morno\u200B' }).temperature).toBe('Morno');
      expect(leadSchema.safeParse({ temperature: 'Gelado' }).success).toBe(false);
      expect(leadSchema.safeParse({ funnel: '\u200B\uFEFF' }).success).toBe(false);
    });

    it('expectedCloseAt fullwidth/invisível normaliza e inválida segue rejeitada', () => {
      expect(leadSchema.parse({ expectedCloseAt: '２０２６-１２-２０' }).expectedCloseAt).toBe(
        '2026-12-20',
      );
      expect(leadSchema.parse({ expectedCloseAt: ' 2026-12-20\u200B ' }).expectedCloseAt).toBe(
        '2026-12-20',
      );
      expect(leadSchema.safeParse({ expectedCloseAt: 'amanhã' }).success).toBe(false);
    });
  });

  describe('canais do contato com bordas (FIX-LEADS-18)', () => {
    const base = { name: 'Ana', companyId: '123' };

    it('phone/whatsapp com bordas normalizam e só-espaços vira null', () => {
      const parsed = contactSchema.parse({
        ...base,
        phone: ' 11987654321 ',
        whatsapp: '   ',
      });
      expect(parsed.phone).toBe('11987654321');
      expect(parsed.whatsapp).toBeNull();
      expect(contactUpdateSchema.parse({ phone: '  ' }).phone).toBeNull();
    });

    it('e-mail com bordas/caixa normaliza, vazio vira null e inválido segue rejeitado', () => {
      expect(contactSchema.parse({ ...base, email: ' Ana@Empresa.com ' }).email).toBe(
        'ana@empresa.com',
      );
      expect(contactSchema.parse({ ...base, email: '' }).email).toBeNull();
      expect(contactSchema.parse({ ...base, email: '   ' }).email).toBeNull();
      expect(contactSchema.safeParse({ ...base, email: ' nao-e-email ' }).success).toBe(false);
      expect(contactUpdateSchema.parse({ email: ' Ana@Empresa.com ' }).email).toBe(
        'ana@empresa.com',
      );
    });
  });

  describe('CNPJ da empresa com dígito verificador (FIX-LEADS-19)', () => {
    const base = { legalName: 'Empresa LTDA', tradeName: 'Empresa' };

    it('CNPJ válido pontuado normaliza para dígitos e vazio vira null', () => {
      expect(companySchema.parse({ ...base, cnpj: '11.222.333/0001-81' }).cnpj).toBe(
        '11222333000181',
      );
      expect(companySchema.parse({ ...base, cnpj: '' }).cnpj).toBeNull();
      expect(companySchema.parse({ ...base, cnpj: '   ' }).cnpj).toBeNull();
      expect(companySchema.parse({ ...base }).cnpj).toBeNull();
    });

    it('CNPJ inválido é rejeitado em create e update', () => {
      expect(companySchema.safeParse({ ...base, cnpj: '11.222.333/0001-82' }).success).toBe(false);
      expect(companySchema.safeParse({ ...base, cnpj: '123' }).success).toBe(false);
      expect(companySchema.safeParse({ ...base, cnpj: '11111111111111' }).success).toBe(false);
      expect(companyUpdateSchema.safeParse({ cnpj: '11222333000182' }).success).toBe(false);
      expect(companyUpdateSchema.parse({ cnpj: '11222333000181' }).cnpj).toBe('11222333000181');
    });
  });
});
