/**
 * Schemas Zod para extração estruturada de leads
 */
import { z } from 'zod';

/**
 * Artefato de cópia (fullwidth/zero-width) na saída da IA: e-mail/URL/enum em
 * variante reprovavam na validação e nome só-invisível passava no `min(2)`
 * (trim não remove zero-width). Limpa antes de validar, sem inventar valor:
 * só-invisível em opcional vale ausente, em obrigatório reprova no mínimo.
 */
function cleanCopyText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

const copyText = z.string().transform(cleanCopyText);

const optionalCopyText = z
  .string()
  .transform((value) => cleanCopyText(value) || undefined)
  .optional();

const optionalCopyUrl = z
  .string()
  .transform(cleanCopyText)
  .pipe(z.string().url().or(z.literal('')))
  .optional();

export const LeadSchema = z.object({
  nome: copyText.pipe(z.string().min(2, 'Nome deve ter pelo menos 2 caracteres')),
  email: copyText.pipe(z.string().email('Email inválido')),
  telefone: optionalCopyText,
  empresa: optionalCopyText,
  cargo: optionalCopyText,
  linkedin: optionalCopyUrl,
  website: optionalCopyUrl,
  setor: optionalCopyText,
  tamanhoEmpresa: copyText
    .pipe(z.enum(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+']))
    .optional(),
  revenue: optionalCopyText,
  fonte: optionalCopyText,
  notas: optionalCopyText,
});

export type Lead = z.infer<typeof LeadSchema>;
