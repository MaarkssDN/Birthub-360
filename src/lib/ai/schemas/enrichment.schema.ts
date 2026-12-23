/**
 * Schemas Zod para extração estruturada de enriquecimento de dados
 */
import { z } from 'zod';

/**
 * Artefato de cópia (fullwidth/zero-width) na saída da IA: ids/URL/enum em
 * variante reprovavam na validação, score textual (`'８５,５'`) idem e texto
 * só-invisível passava em branco. Limpa antes de validar, sem inventar
 * valor: só-invisível em opcional vale ausente, item só-invisível de lista
 * sai, score fora da faixa ou não numérico segue rejeitado.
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

const optionalCopyScore = z
  .union([
    z.number(),
    z.string().transform((value) => {
      const cleaned = cleanCopyText(value);
      if (!cleaned) return Number.NaN;
      return Number(cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned);
    }),
  ])
  .pipe(z.number().min(0).max(100))
  .optional();

export const EnrichmentSchema = z.object({
  leadId: optionalCopyText,
  empresaId: optionalCopyText,
  fonte: optionalCopyText,
  score: optionalCopyScore,
  dados: z.object({
    website: optionalCopyUrl,
    linkedin: optionalCopyUrl,
    facebook: optionalCopyUrl,
    twitter: optionalCopyUrl,
    instagram: optionalCopyUrl,
    revenue: optionalCopyText,
    funcionarios: optionalCopyText,
    setor: optionalCopyText,
    tecnologia: optionalCopyTextList,
    localizacao: z
      .object({
        cidade: optionalCopyText,
        estado: optionalCopyText,
        pais: optionalCopyText,
      })
      .optional(),
    descricao: optionalCopyText,
    fundacao: optionalCopyText,
  }),
  metadados: z
    .object({
      dataEnriquecimento: optionalCopyText,
      confiabilidade: copyText.pipe(z.enum(['alta', 'media', 'baixa'])).optional(),
      fonteDados: optionalCopyTextList,
    })
    .optional(),
});

export type Enrichment = z.infer<typeof EnrichmentSchema>;
