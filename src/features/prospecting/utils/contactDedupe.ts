// Dedupe de contato por e-mail/telefone normalizado — requisito explícito da missão de
// Prospecção (AGENTS.md → "05 garante proveniência... e não enriquece além do estritamente
// necessário"; .agents/prompts/05-prospeccao.md → "Evitar criar múltiplos leads da mesma
// empresa/contato por... e-mail normalizado; telefone normalizado").
//
// Antes deste módulo, `runEnrichment` (enrichment.service.ts) inseria os decisores encontrados
// via Apollo/Hunter com `prisma.contact.createMany` sem checar se aquele contato já existia para
// a mesma empresa — um reenriquecimento (manual, ou após o cache de `enrichCompany` expirar)
// duplicava o mesmo decisor a cada execução. Puro e testável sem Prisma: o chamador busca os
// contatos já existentes no banco e passa aqui.

export interface ContactIdentity {
  email?: string | null;
  phone?: string | null;
}

/** E-mail normalizado para comparação de duplicidade: trim + lowercase, extraindo o
 * addr-spec de "Nome <ana@empresa.com>" e de "mailto:ana@empresa.com?subject=...".
 * `null` quando vazio ou sem forma de e-mail — placeholder de provider ("n/a", "-",
 * "sem email") não é identidade: dois contatos distintos com o mesmo placeholder
 * nunca são considerados "o mesmo" só por isso (e um placeholder não derruba um
 * candidato real como duplicado). */
export function normalizeEmailForDedupe(email?: string | null): string | null {
  // Cópia de PDF/página/planilha traz caractere invisível ou de largura
  // total ("ana\u200B@empresa.com", BOM no início, "ａｎａ＠ｅｍｐｒｅｓａ．ｃｏｍ"):
  // mesma caixa do cadastro limpo, mas a chave nunca casava e o decisor
  // duplicava. NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/
  // hífen suave são removidos — nenhum é válido num addr-spec, presença é
  // sempre artefato de cópia, nunca caixa distinta. Acento real é
  // preservado (NFKC não remove diacrítico).
  let value = (email || '')
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .trim()
    .toLowerCase();

  const angle = value.match(/<([^<>]+)>/);
  if (angle) value = angle[1].trim();

  if (value.startsWith('mailto:')) {
    value = value.slice('mailto:'.length).split(/[?#]/)[0].replace(/%40/g, '@').trim();
  }

  // Exportação de formulário/URL sem o prefixo mailto traz o e-mail
  // percent-encoded ("ana%40empresa%2ecom"): sem "@" literal, a chave nunca
  // casava com o cadastro limpo e o decisor duplicava. Com "@" presente,
  // "%40" na parte local é preservado (pode ser caixa distinta).
  if (!value.includes('@') && value.includes('%40')) {
    value = value.replace(/%40/g, '@').replace(/%2e/g, '.');
  }

  // Lista raspada de página pública traz o e-mail ofuscado anti-spam
  // ("ana [at] empresa [dot] com", "ana(arroba)empresa(ponto)com"): sem "@"
  // literal, a chave nunca casava e o decisor duplicava. Só decodifica
  // marcador cercado por colchetes/parênteses/chaves e só aceita se o
  // resultado fechar addr-spec com domínio pontuado (validação abaixo);
  // texto livre com "[at]" sem domínio segue sem virar e-mail inventado.
  if (!value.includes('@')) {
    value = value
      .replace(/\s*[[({]\s*(?:at|arroba)\s*[\])}]\s*/g, '@')
      .replace(/\s*[[({]\s*(?:dot|ponto)\s*[\])}]\s*/g, '.');
  }

  // Pontuação de lista importada cercante ("(ana@empresa.com),",
  // "[ana@empresa.com.]") e espaços ao redor do "@"/pontos
  // ("ana @ empresa . com") não fazem parte do endereço.
  value = value
    .replace(/^[[({]+/, '')
    .replace(/[,;)\]}]+$/, '')
    .replace(/\.$/, '')
    .replace(/\s*@\s*/g, '@')
    .replace(/\s*\.\s*/g, '.');

  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) ? value : null;
}

/** Telefone normalizado para comparação de duplicidade: só dígitos. Descarta números com menos de
 * 8 dígitos — curto demais para ser um telefone real, ruído se usado como chave de dedupe. */
export function normalizePhoneForDedupe(phone?: string | null): string | null {
  // Cópia de PDF/página/planilha traz o telefone com dígito de largura
  // total ou caractere invisível ("（１１）９００００-０００１",
  // "＋５５ １１ ９００００-０００１", "11\u200B90000-0001"): mesmo número
  // do cadastro limpo, mas \d só casa ASCII — os dígitos fullwidth eram
  // descartados, a chave virava null/truncada e o decisor duplicava no
  // reenriquecimento. NFKC dobra fullwidth/NBSP para ASCII e
  // zero-width/BOM/hífen suave são removidos antes de qualquer regra
  // (DDI/tronco) — nenhum faz parte de número discável.
  const digits = (phone || '')
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\D/g, '');
  if (digits.length < 8) return null;

  // Mesmo número BR em formatos de providers diferentes: "+55 11 9....",
  // "0055 11 9....", "0 11 9...." (tronco) e "(11) 9...." precisam gerar a
  // mesma chave — só dígitos mantinha DDI/tronco e o decisor duplicava.
  // Só canonicaliza quando o restante é DDD + 8/9 dígitos; número
  // estrangeiro (ex.: +1 ...) segue intacto.
  if (digits.startsWith('0055') && (digits.length === 14 || digits.length === 15)) {
    return digits.slice(4);
  }
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits.slice(2);
  }
  if (digits.startsWith('0') && (digits.length === 11 || digits.length === 12)) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * Remove de `candidates` quem já existe em `existing` por e-mail normalizado OU telefone
 * normalizado — e também quem repete, dentro do próprio lote, um candidato já aceito
 * (ex.: o mesmo decisor vindo de Apollo e Hunter na mesma cascata, ou duplicado na resposta
 * de um único provider). Sem a segunda parte, as duas cópias passavam pelo filtro contra
 * `existing` e eram inseridas como contatos duplicados. Mantém a ordem original e a
 * primeira ocorrência; candidato sem e-mail/telefone normalizável nunca é tratado como
 * duplicado de outro.
 */
export function filterNewContacts<T extends ContactIdentity>(
  candidates: T[],
  existing: ContactIdentity[],
): T[] {
  const seenEmails = new Set(
    existing.map((c) => normalizeEmailForDedupe(c.email)).filter((v): v is string => v !== null),
  );
  const seenPhones = new Set(
    existing.map((c) => normalizePhoneForDedupe(c.phone)).filter((v): v is string => v !== null),
  );

  return candidates.filter((c) => {
    const email = normalizeEmailForDedupe(c.email);
    const phone = normalizePhoneForDedupe(c.phone);
    const duplicate = (!!email && seenEmails.has(email)) || (!!phone && seenPhones.has(phone));
    const duplicate =
      (!!email && existingEmails.has(email)) || (!!phone && existingPhones.has(phone));
    // Dedupe também DENTRO do lote: provider que repete o mesmo decisor na mesma
    // resposta não pode criar dois Contacts. Identidades são registradas mesmo
    // quando o candidato é rejeitado por um canal — senão o mesmo decisor volta
    // pelo outro canal (só telefone) no item seguinte do lote.
    if (email) seenEmails.add(email);
    if (phone) seenPhones.add(phone);
    if (email) existingEmails.add(email);
    if (phone) existingPhones.add(phone);
    return !duplicate;
    if (email && seenEmails.has(email)) return false;
    if (phone && seenPhones.has(phone)) return false;
    return true;
  });
}
