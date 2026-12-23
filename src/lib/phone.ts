import { getWhatsAppLink } from '../shared/utils/contact-links.js';

/**
 * Artefato de cópia (PDF/planilha/página) não é outro telefone: dígitos em
 * largura total dobram para ASCII (NFKC) e zero-width/BOM/hífen suave somem
 * antes de extrair dígitos — sem isso o `\D` apagava o número copiado e a
 * consulta de opt-out/consentimento perdia o identificador (R626-2).
 */
function cleanCopyPhone(value: string): string {
  return value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
}

/**
 * Números de celular brasileiros (DDD + 9 dígitos, começando com 9) normalmente têm WhatsApp —
 * heurística padrão de SDR, não uma verificação real. Devolve o primeiro telefone já coletado que
 * bate com esse formato (nunca inventa um número novo) para montar um link direto de WhatsApp.
 */
export function findLikelyWhatsapp(phones: string[] | undefined | null): string | null {
  for (const phone of phones || []) {
    const digits = cleanCopyPhone(phone)
      .replace(/\D/g, '')
      .replace(/^55(?=\d{11}$)/, '');
    if (digits.length === 11 && digits[2] === '9') return phone;
  }
  return null;
}

/**
 * Monta o link wa.me a partir de um telefone brasileiro já no formato de celular.
 * Delega ao helper canônico: DDD 55 local (10/11 dígitos) não é código do país.
 */
export function whatsappLink(phone: string): string {
  const digits = cleanCopyPhone(phone).replace(/\D/g, '');
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${withCountry}`;
  return getWhatsAppLink(phone);
}

/**
 * Converte um telefone brasileiro para E.164 (`+5511999998888`), formato exigido por qualquer
 * discador. Devolve `null` quando o número não tem tamanho plausível — melhor não ligar do que
 * ligar para um número inventado a partir de um cadastro incompleto.
 *
 * O guarda de comprimento é o que desfaz a ambiguidade do DDD 55 (Santa Maria/RS): `5532165498`
 * tem 10 dígitos, então é DDD 55 + número local, e não código do país + número de 8 dígitos.
 */
export function toE164BR(phone: string | null | undefined): string | null {
  if (!phone) return null;

  // O prefixo de discagem interurbana (0xx) não faz parte do número.
  const digits = cleanCopyPhone(phone).replace(/\D/g, '').replace(/^0+/, '');

  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return `+${digits}`;
  }
  // 10 dígitos = fixo (DDD + 8), 11 = celular (DDD + 9).
  if (digits.length === 10 || digits.length === 11) {
    return `+55${digits}`;
  }
  return null;
}
