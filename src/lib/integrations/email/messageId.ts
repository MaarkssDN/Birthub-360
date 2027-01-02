/**
 * Forma canônica de Message-ID para dedup e threading.
 *
 * O transporte SMTP devolve `<id@dominio>`, o parser MIME entrega `id@dominio`
 * e provedores de inbound variam entre as duas formas. Sem canonicalizar, a
 * mesma mensagem gera duas linhas em `EmailMessage` (a unique é
 * `(organizationId, providerMessageId)`) e o `inReplyTo` inbound nunca casa
 * com o `providerMessageId` outbound gravado com colchetes.
 *
 * Canonicalização deliberadamente conservadora: NFKC (largura total vira
 * ASCII), zero-width/BOM fora, espaços das bordas fora e um par de colchetes
 * angulares externos fora. Sem lowercase: Message-ID é case-sensitive.
 * Chaves sintéticas de disparo (`cadence:<run>:<order>`, `imap:<v>:<uid>`,
 * `cold-email:<campaign>:<target>`) não têm colchetes e passam intactas.
 */
export function normalizeMessageId(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  let cleaned = value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  if (cleaned.length >= 2 && cleaned.startsWith('<') && cleaned.endsWith('>')) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.length > 0 ? cleaned : null;
}
