/**
 * Schemas Zod para extração estruturada de empresas
 */
import { z } from 'zod';

/**
 * Artefato de cópia (fullwidth/zero-width) na saída da IA: CNPJ/URL/enum em
 * variante reprovavam na validação e razão só-invisível passava no `min(2)`
 * (trim não remove zero-width). Limpa antes de validar, sem inventar valor:
 * só-invisível em opcional vale ausente, em obrigatório reprova no mínimo,
 * item só-invisível de lista sai.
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

const optionalCopyTextList = z
  .array(z.string())
  .transform((values) => values.map(cleanCopyText).filter(Boolean))
  .optional();

export const CompanySchema = z.object({
  razaoSocial: copyText.pipe(z.string().min(2, 'Razão social deve ter pelo menos 2 caracteres')),
  cnpj: optionalCopyText,
  website: optionalCopyUrl,
  linkedin: optionalCopyUrl,
  setor: optionalCopyText,
  subsector: optionalCopyText,
  tamanho: copyText
    .pipe(z.enum(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+']))
    .optional(),
  revenue: optionalCopyText,
  endereco: z
    .object({
      rua: optionalCopyText,
      numero: optionalCopyText,
      cidade: optionalCopyText,
      estado: optionalCopyText,
      cep: optionalCopyText,
      pais: optionalCopyText,
    })
    .optional(),
  fundacao: optionalCopyText,
  descricao: optionalCopyText,
  tecnologias: optionalCopyTextList,
});

export type Company = z.infer<typeof CompanySchema>;
