import { describe, it, expect, vi } from 'vitest';
import {
  companySchema,
  companyUpdateSchema,
  contactSchema,
  contactUpdateSchema,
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
});
