export interface CrmContactCandidate {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
}

/**
 * SQUAD40-48-DEDUP — estende o candidato puro com os campos que a detecção pontuada e o
 * planejador de merge precisam. `organizationId` é OBRIGATÓRIO aqui de propósito: toda
 * comparação/fusão é escopada por tenant — dois contatos de organizações diferentes com o
 * mesmo e-mail são clientes distintos, nunca duplicata (mesmo princípio documentado em
 * `deduplication.worker.ts`). `document` aceita CPF (11 dígitos) ou CNPJ (14 dígitos) em
 * qualquer máscara; `normalizeDocument` extrai só os dígitos.
 */
export interface ScoredCrmContact extends CrmContactCandidate {
  organizationId: string;
  document?: string | null;
}

export type DuplicateMatchReason =
  | 'EMAIL'
  | 'PHONE_E164'
  | 'DOCUMENT'
  | 'PHONETIC_NAME'
  | 'FUZZY_NAME';

export interface ScoredDuplicateMatch {
  primaryId: string;
  duplicateId: string;
  organizationId: string;
  /** Score de similaridade 0..1 — match exato de chave forte fica >= 0.9; fuzzy usa Jaro-Winkler. */
  score: number;
  reasons: DuplicateMatchReason[];
  /**
   * false quando a única evidência é nome (fonético/fuzzy): homônimos são comuns e nome
   * sozinho nunca autoriza merge automático — exige revisão humana (frente 8).
   */
  autoMergeEligible: boolean;
}

/** Scores fixos por tipo de evidência — quanto mais forte a chave, maior o score. */
const EXACT_MATCH_SCORES: Record<Exclude<DuplicateMatchReason, 'FUZZY_NAME'>, number> = {
  EMAIL: 1,
  DOCUMENT: 0.98,
  PHONE_E164: 0.95,
  PHONETIC_NAME: 0.9,
};

/** Limiar default para casar nomes "parecidos" (ex.: acento/grafia divergente). */
export const DEFAULT_FUZZY_NAME_THRESHOLD = 0.92;

/**
 * FIX-DEDUP-36: identificador copiado de PDF/planilha/página traz fullwidth ou
 * zero-width — "ｏｒｇ-１\u200B" nunca casa o tenant limpo (preview/merge de
 * dedup vazios em silêncio, RLS em tenant fantasma) e só-invisível
 * ("\u200B\uFEFF") passa como presente. NFKC dobra fullwidth/NBSP para ASCII
 * e zero-width/BOM/hífen suave saem; só-invisível vale como ausente e rejeita
 * sem consultar — nunca "sem duplicatas" sobre tenant inexistente.
 */
export function cleanDedupOrganizationId(rawOrganizationId: string): string {
  const organizationId = rawOrganizationId
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!organizationId) {
    throw new Error('organizationId é obrigatório para deduplicação');
  }
  return organizationId;
}

/**
 * FIX-DEDUP-37: mesma dobra para id/chave/valor de campo — cópia traz
 * fullwidth ou zero-width e a forma variante nunca casa a limpa.
 * Exportada na FIX-DEDUP-38 para a fronteira de agrupamento/merge de
 * empresa usar a MESMA limpeza (id do registro e duplicateId do conflito).
 */
export const cleanDedupCopyText = (value: string): string =>
  value
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .trim();

function normalizePhoneToE164Raw(
  rawPhone: string | null | undefined,
  defaultCountryCode: string = '55',
): string | null {
  if (!rawPhone) return null;
  // FIX-DEDUP-29: cópia de PDF/página/planilha traz o telefone com dígito
  // fullwidth ou caractere invisível — "（１１）９８７６５-４３２１",
  // "＋５５ １１ ９８７６５-４３２１", "11\u200B98765-4321" — mesmo número do
  // cadastro limpo, mas \d só casa ASCII: os dígitos fullwidth eram
  // descartados, a chave virava null (ou número truncado) e a duplicata
  // nunca casava por PHONE_E164. NFKC dobra fullwidth/NBSP para ASCII e
  // os zero-width/BOM/hífen suave saem antes de qualquer regra — nenhum
  // deles faz parte de um número discável.
  const cleanPhone = rawPhone.normalize('NFKC').replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '');
  // FIX-DEDUP-16: ramal/extensão de PABX ("(11) 3456-7890 ramal 123",
  // "+55 11 3456-7890 ext. 123", "...;ext=123") é o MESMO número discável do
  // cadastro sem ramal. Sem remover o sufixo, os dígitos do ramal colavam no
  // número e a chave virava +551134567890123 — duplicata invisível para a
  // chave forte PHONE_E164. O ramal não faz parte do E.164.
  const withoutExtension = cleanPhone.replace(
    /(?:;ext=|\b(?:ramal|ext|pabx)\.?\s*[:#-]?\s*|\bx\s*)\d{1,6}\s*$/i,
    '',
  );
  const digits = withoutExtension.replace(/\D+/g, '');
  // FIX-DEDUP-18: "+" explícito já é E.164 — o DDI vem no próprio número.
  const explicitIntl = withoutExtension.trimStart().startsWith('+');
  if (!explicitIntl && digits.length < 10) return null;
  // FIX-DEDUP-12: celular BR antigo sem o nono dígito — base importada traz
  // "(11) 8765-4321" (DDD + 8 dígitos começando 6–9) e o cadastro atual traz
  // "(11) 98765-4321": mesmo telefone, chaves diferentes, duplicata invisível.
  // Fixo tem 8 dígitos começando 2–5, então só 6–9 ganha o "9" — sem isso,
  // fixo viraria celular inventado. Só vale para o plano BR (DDI 55).
  const withNinthDigit = (national: string): string =>
    defaultCountryCode === '55' && national.length === 10 && /[6-9]/.test(national[2])
      ? `${national.slice(0, 2)}9${national.slice(2)}`
      : national;
  // FIX-DEDUP-11: discagem nacional BR com tronco "0" — "0 11 98765-4321"
  // (0+DDD+número, 11/12 dígitos) e "0 21 11 98765-4321" (0+CSP+DDD+número,
  // 13/14 dígitos) são o MESMO telefone de "+55 11 98765-4321". Sem remover
  // tronco/CSP, a chave virava +55011987654321/+5502111987654321 e a
  // duplicata nunca casava com o cadastro em E.164. DDD não começa com 0.
  // FIX-DEDUP-13: prefixo internacional "00" — "00 55 11 98765-4321" é a
  // discagem internacional do MESMO "+55 11 98765-4321" (base importada de
  // discador/CRM estrangeiro). Sem remover o "00", a chave virava
  // +55005511987654321 e a duplicata nunca casava com o cadastro em E.164.
  // Depois do "00" vem o número já com DDI: se for o DDI padrão, o nono
  // dígito segue a mesma regra; outro DDI é preservado como veio.
  // FIX-DEDUP-18: "+1 415 555 0132" / "+44 20 7946 0958" já trazem o DDI —
  // sem respeitar o "+", o DDI padrão era injetado na frente (+5514155550132)
  // e a duplicata nunca casava com a forma "00 1 415…" (FIX-DEDUP-13) nem
  // com o cadastro E.164. Só o DDI padrão ganha a regra do nono dígito.
  if (explicitIntl) {
    if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return null;
    if (digits.startsWith(defaultCountryCode) && digits.length >= 12) {
      return `+${defaultCountryCode}${withNinthDigit(digits.slice(defaultCountryCode.length))}`;
    }
    return `+${digits}`;
  }
  if (digits.startsWith('00')) {
    const intl = digits.slice(2);
    if (intl.length < 8 || intl.length > 15 || intl.startsWith('0')) return null;
    if (intl.startsWith(defaultCountryCode) && intl.length >= 12) {
      return `+${defaultCountryCode}${withNinthDigit(intl.slice(defaultCountryCode.length))}`;
    }
    return `+${intl}`;
  }
  if (digits.startsWith('0') && digits[1] !== '0') {
    if (digits.length === 11 || digits.length === 12) {
      return `+${defaultCountryCode}${withNinthDigit(digits.slice(1))}`;
    }
    if ((digits.length === 13 || digits.length === 14) && digits[3] !== '0') {
      return `+${defaultCountryCode}${withNinthDigit(digits.slice(3))}`;
    }
  }
  if (digits.startsWith(defaultCountryCode) && digits.length >= 12) {
    return `+${defaultCountryCode}${withNinthDigit(digits.slice(defaultCountryCode.length))}`;
  }
  return `+${defaultCountryCode}${withNinthDigit(digits)}`;
}

/**
 * FIX-DEDUP-42: telefone placeholder de importação/cadastro incompleto —
 * "(11) 99999-9999", "(11) 00000-0000" — é compartilhado por contatos
 * DISTINTOS sem telefone real, mas gerava a chave forte PHONE_E164
 * (score 0.95, autoMergeEligible) e mesclava pessoas diferentes.
 * Assinante de dígito único repetido não é número discável real: sem chave.
 */
export function normalizePhoneToE164(
  rawPhone: string | null | undefined,
  rawDefaultCountryCode: string = '55',
): string | null {
  // FIX-DEDUP-51: o DDI padrão vinha cru da configuração/cópia — '５５',
  // ' +55 ' ou só-invisível nunca casava o prefixo dos dígitos e a chave
  // saía fantasma ('+５５11…') ou com DDI duplicado, duplicata invisível
  // pela chave forte PHONE_E164. DDI é limpo (NFKC dobra fullwidth, '+' e
  // invisível fora, só dígitos); inválido/só-invisível cai no padrão
  // documentado '55', nunca inventa país.
  const cleanedCountryCode = cleanDedupCopyText(rawDefaultCountryCode).replace(/^\+/, '');
  const defaultCountryCode = /^[1-9]\d{0,2}$/.test(cleanedCountryCode) ? cleanedCountryCode : '55';
  defaultCountryCode: string = '55',
  const e164 = normalizePhoneToE164Raw(rawPhone, defaultCountryCode);
  if (!e164) return null;
  const digits = e164.slice(1);
  const subscriber = digits.startsWith(defaultCountryCode)
    ? digits.slice(defaultCountryCode.length + 2)
    : digits.slice(-9);
  if (/^(\d)\1+$/.test(subscriber)) return null;
  return e164;
}

/**
 * FIX-DEDUP-14: chave de e-mail de base importada — exportação Outlook/Google traz
 * "Ana Souza <ana@empresa.com>" e planilha traz "mailto:ana@empresa.com" ou domínio com
 * ponto final FQDN "ana@empresa.com.": mesma caixa do cadastro limpo, mas trim+lowercase
 * gerava chave diferente e a duplicata nunca casava pela chave forte EMAIL (score 1).
 * Extrai o addr-spec dos colchetes/prefixo mailto e remove o ponto final do domínio.
 * Sem addr-spec reconhecível, devolve o valor trim+lowercase como antes (placeholder
 * compartilhado é frente paralela da Helena 102, não reexecutada aqui).
 */
export function normalizeEmailKey(rawEmail: string | null | undefined): string | null {
  if (!rawEmail) return null;
  // FIX-DEDUP-28: cópia de PDF/página/planilha traz caractere invisível ou de
  // largura total — "ana\u200B@empresa.com" (zero-width), "\uFEFFana@empresa.com"
  // (BOM), "ａｎａ＠ｅｍｐｒｅｓａ．ｃｏｍ" (fullwidth) — mesma caixa do cadastro limpo,
  // mas a chave incluía o invisível ou nem tinha "@" literal e a duplicata
  // nunca casava por EMAIL. NFKC dobra fullwidth/NBSP para ASCII e os
  // zero-width/BOM/hífen suave saem: nenhum deles é válido num addr-spec,
  // então a presença é sempre artefato de cópia, nunca caixa distinta.
  let clean = rawEmail
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toLowerCase();
  const bracketed = clean.match(/<([^<>]+)>/);
  if (bracketed) clean = bracketed[1].trim();
  if (clean.startsWith('mailto:')) {
    // FIX-DEDUP-22: link mailto de página/planilha traz query/fragmento
    // ("mailto:ana@empresa.com?subject=Oi") e às vezes o "@" percent-encoded
    // ("mailto:ana%40empresa.com") — mesma caixa do cadastro limpo, mas a
    // chave incluía "?subject=..." e a duplicata nunca casava por EMAIL.
    // Query/fragmento só são cortados na forma mailto (URI): num addr-spec
    // puro, "?" pode fazer parte do usuário e é preservado.
    clean = clean.slice('mailto:'.length).split(/[?#]/)[0].trim().replace(/%40/g, '@');
  }
  // FIX-DEDUP-26: exportação de formulário/URL traz o e-mail percent-encoded
  // SEM o prefixo mailto — "ana%40empresa.com" ou "ana%40empresa%2Ecom" —
  // mesma caixa do cadastro limpo, mas sem "@" literal a chave nunca casava
  // por EMAIL (a FIX-DEDUP-22 só decodificava dentro do mailto). Só decodifica
  // quando não há "@": com "@" presente, "%40" pode ser parte legítima do
  // usuário e é preservado.
  if (!clean.includes('@') && clean.includes('%40')) {
    clean = clean.replace(/%40/g, '@').replace(/%2e/g, '.');
  }
  // FIX-DEDUP-27: lista raspada de página pública traz o e-mail ofuscado
  // anti-spam — "ana [at] empresa [dot] com", "ana(arroba)empresa(ponto)com"
  // — mesma caixa do cadastro limpo, mas sem "@" literal a chave nunca
  // casava por EMAIL. Só decodifica marcador entre colchetes/parênteses/
  // chaves e só aceita se o resultado fechar um addr-spec com domínio
  // pontuado; texto livre com "[at]" sem domínio segue como veio, sem
  // inventar e-mail.
  if (!clean.includes('@') && /[([{]\s*(?:at|arroba)\s*[)\]}]/.test(clean)) {
    const decoded = clean
      .replace(/\s*[([{]\s*(?:at|arroba)\s*[)\]}]\s*/g, '@')
      .replace(/\s*[([{]\s*(?:dot|ponto)\s*[)\]}]\s*/g, '.');
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(decoded)) clean = decoded;
  }
  // FIX-DEDUP-25: cópia de lista/planilha traz o e-mail cercado de pontuação
  // e com espaços ao redor do "@"/pontos — "(ana @ empresa . com)," ou
  // "ana@empresa.com;" — mesma caixa do cadastro limpo, mas a chave incluía
  // parênteses/vírgula/espaços e a duplicata nunca casava por EMAIL.
  // Só com "@" presente: placeholder sem "@" segue como veio.
  if (clean.includes('@')) {
    clean = clean
      .replace(/^[\s([{]+/, '')
      .replace(/[\s,;)\]}]+$/, '')
      .replace(/\s*@\s*/g, '@')
      .replace(/\s*\.\s*/g, '.');
  }
  // Ponto final de domínio FQDN não muda a caixa: "ana@empresa.com." = "ana@empresa.com".
  if (/^[^@\s]+@[^@\s]+\.$/.test(clean)) clean = clean.slice(0, -1);
  // FIX-DEDUP-17: caixa Gmail — o Google ignora pontos no usuário, trata
  // "+tag" como alias da mesma caixa e "googlemail.com" é o mesmo domínio de
  // "gmail.com". "ana.souza+news@googlemail.com" e "anasouza@gmail.com" são a
  // MESMA caixa, mas geravam chaves diferentes e a duplicata nunca casava pela
  // chave forte EMAIL. Só gmail/googlemail: em outros provedores ponto e "+"
  // podem distinguir caixas reais e são preservados.
  const gmail = clean.match(/^([^@\s]+)@(?:gmail|googlemail)\.com$/);
  if (gmail) {
    const local = gmail[1].split('+')[0].replace(/\./g, '');
    if (local) clean = `${local}@gmail.com`;
  }
  // FIX-DEDUP-42: e-mail placeholder de importação/cadastro incompleto —
  // "sememail@empresa.com", "nao-informado@...", "contato@sememail.com",
  // "ana@example.com" — é compartilhado por contatos DISTINTOS sem e-mail
  // real, mas gerava a chave forte EMAIL (score 1, autoMergeEligible) e
  // mesclava pessoas diferentes. Placeholder reconhecível não é caixa:
  // sem chave (nome/fonético seguem como sinal fraco com revisão).
  const addr = clean.match(/^([^@\s]+)@([^@\s]+)$/);
  if (addr) {
    const local = addr[1].split('+')[0].replace(/[._-]+/g, '');
    const domain = addr[2].replace(/[._-]+/g, '');
    const placeholderLocals = new Set([
      'sememail',
      'naoinformado',
      'emailnaoinformado',
      'semcontato',
      'naopossui',
      'desconhecido',
    ]);
    const placeholderDomains = new Set(['examplecom', 'sememailcom', 'naoinformadocom']);
    if (placeholderLocals.has(local) || placeholderDomains.has(domain)) return null;
  }
  return clean || null;
}

export function computePhoneticKeyPtBr(rawName: string): string {
  // FIX-DEDUP-31: cópia de PDF/página/planilha traz o nome em largura total
  // ou com NBSP — "Ａｎａ　Ｓｏｕｚａ", "Ana\u00A0Souza" — mesma pessoa do
  // cadastro limpo, mas [A-Z0-9 ] só casa ASCII: o fullwidth era descartado
  // (chave fonética vazia) e o NBSP colava os tokens, então a duplicata
  // nunca casava por PHONETIC_NAME nem entrava no bucket fuzzy. NFKC dobra
  // fullwidth/NBSP/espaço ideográfico para ASCII e os zero-width/BOM/hífen
  // suave saem — nenhum deles faz parte de um nome real.
  // FIX-DEDUP-53: separador/espaçamento de cópia também dividia a chave —
  // "Maria-Clara", "Ana\tSouza" e "Ana   Souza" colavam ou espaçavam os
  // tokens diferente do cadastro "Maria Clara"/"Ana Souza" e a duplicata
  // nunca casava por PHONETIC_NAME (no detector legado, sem fuzzy, ela era
  // invisível). Hífen/pontuação/tab viram um espaço e o espaçamento colapsa;
  // apóstrofo é elisão ("D'Ávila" = "Davila") e sai sem separar. Nome
  // distinto segue com chave distinta — separador não inventa pessoa.
  // FIX-DEDUP-54: a ordem dos tokens também dividia a chave — importação
  // de diretório/planilha traz sobrenome primeiro ("Souza, Ana Maria",
  // "Silva Maria") e a duplicata nunca casava por PHONETIC_NAME; no
  // detector legado (sem fuzzy) ela era invisível, e no pontuado só o
  // fuzzy por tokens ordenados (FIX-DEDUP-10) a alcançava. A chave é o
  // conjunto ordenado de tokens (repetição preservada: token a mais ou
  // repetido segue distinto) — nome sozinho continua sem automerge.
  // FIX-DEDUP-55: a partícula de ligação também dividia a chave — cadastro
  // completo traz "Maria da Silva"/"João dos Santos" e importação/cadastro
  // enxuto traz "Maria Silva"/"Joao Santos": mesma pessoa, mas a duplicata
  // nunca casava por PHONETIC_NAME (no detector legado, sem fuzzy, ela era
  // invisível). Partícula (de/da/do/das/dos/e) sai da chave só quando sobram
  // ao menos dois tokens reais — nome incompleto ("Maria da") segue distinto
  // de "Maria", partícula não inventa pessoa; nome sozinho sem automerge.
  // FIX-DEDUP-56: o título de tratamento também dividia a chave — importação
  // de diretório/agenda traz "Dra. Ana Souza"/"Sr. João Santos" e o cadastro
  // traz "Ana Souza"/"Joao Santos": mesma pessoa, mas a duplicata nunca
  // casava por PHONETIC_NAME (no detector legado, sem fuzzy, ela era
  // invisível). Título sai da chave só quando sobram ao menos dois tokens
  // reais — "Dr. Ana" segue distinto de "Ana". Sufixo geracional
  // (Filho/Neto/Jr) NÃO sai: distingue pai de filho homônimo.
  // FIX-DEDUP-57: a inicial de nome do meio também dividia a chave —
  // importação/diretório traz "Ana M. Souza"/"João P. Santos" e o cadastro
  // enxuto traz "Ana Souza"/"Joao Santos": mesma pessoa, mas a duplicata
  // nunca casava por PHONETIC_NAME (no detector legado, sem fuzzy, ela era
  // invisível). Token de uma letra só sai da chave só quando sobram ao
  // menos dois tokens reais — "Ana M." segue distinto de "Ana" e nome do
  // meio por extenso ("Ana Maria Souza") segue distinto do enxuto; inicial
  // não inventa pessoa e nome sozinho continua sem automerge.
  const tokens = rawName
  return rawName
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/PH/g, 'F')
    .replace(/Y/g, 'I')
    .replace(/W/g, 'V')
    .replace(/Z/g, 'S')
    .replace(/([A-Z])\1+/g, '$1')
    .replace(/['’`]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const particles = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
  const titles = new Set([
    'DR',
    'DRA',
    'DOUTOR',
    'DOUTORA',
    'SR',
    'SRA',
    'SRTA',
    'SENHOR',
    'SENHORA',
    'SENHORITA',
    'PROF',
    'PROFA',
    'PROFESOR',
    'PROFESORA',
    'ENG',
    'DONA',
    'DOM',
  ]);
  const withoutParticles = tokens.filter(
    (token) => !particles.has(token) && !titles.has(token) && !/^[A-Z]$/.test(token),
  );
  return (withoutParticles.length >= 2 ? withoutParticles : tokens).sort().join(' ');
}

export function detectDuplicateCrmContacts(
  contacts: readonly CrmContactCandidate[],
): { primaryId: string; duplicateId: string; reason: 'EMAIL' | 'PHONE_E164' | 'PHONETIC_NAME' }[] {
  const duplicates: {
    primaryId: string;
    duplicateId: string;
    reason: 'EMAIL' | 'PHONE_E164' | 'PHONETIC_NAME';
  }[] = [];

  const byEmail = new Map<string, string>();
  const byPhone = new Map<string, string>();
  const byPhonetic = new Map<string, string>();

  // FIX-DEDUP-39: o detector legado comparava e devolvia o id cru — o mesmo
  // registro reenviado pela importação/cópia ('ｃ１\u200B' × 'c1') entrava como
  // duplicata de si mesmo e o id fullwidth saía incasável no resultado.
  // Id é limpo na entrada (só-invisível rejeita, como no pontuado) e a
  // repetição do mesmo registro conta uma vez só (primeira ocorrência).
  const byId = new Map<string, CrmContactCandidate>();
  for (const contact of contacts) {
    const id = cleanDedupCopyText(contact.id);
    if (!id) throw new Error('id é obrigatório para deduplicação');
    if (!byId.has(id)) byId.set(id, { ...contact, id });
  }

  for (const c of byId.values()) {
    const cleanEmail = normalizeEmailKey(c.email);
    const e164 = normalizePhoneToE164(c.phone);
    const phonetic = computePhoneticKeyPtBr(c.name);

    // Match transitivo (frente 8): as chaves do duplicado são indexadas apontando para o
    // primário — sem isso, C que só compartilha chave com B (duplicado de A) nunca casava.
    const primaryId =
      (cleanEmail && byEmail.get(cleanEmail)) ||
      (e164 && byPhone.get(e164)) ||
      (phonetic && byPhonetic.get(phonetic)) ||
      null;
    if (primaryId) {
      duplicates.push({
        primaryId,
        duplicateId: c.id,
        reason:
          cleanEmail && byEmail.get(cleanEmail) === primaryId
            ? 'EMAIL'
            : e164 && byPhone.get(e164) === primaryId
              ? 'PHONE_E164'
              : 'PHONETIC_NAME',
      });
      if (cleanEmail && !byEmail.has(cleanEmail)) byEmail.set(cleanEmail, primaryId);
      if (e164 && !byPhone.has(e164)) byPhone.set(e164, primaryId);
      if (phonetic && !byPhonetic.has(phonetic)) byPhonetic.set(phonetic, primaryId);
      continue;
    }

    if (cleanEmail) byEmail.set(cleanEmail, c.id);
    if (e164) byPhone.set(e164, c.id);
    if (phonetic) byPhonetic.set(phonetic, c.id);
  }

  return duplicates;
}

function checkDigit(digits: string, weights: number[]): number {
  const sum = weights.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Dígitos verificadores CPF/CNPJ + rejeição de sequências repetidas (111.111.111-11). */
export function isValidDocumentDigits(rawDigits: string): boolean {
  // FIX-DEDUP-51: chamador direto com documento de cópia — dígito fullwidth
  // ('５２９…') virava NaN no DV e máscara/invisível quebrava o comprimento:
  // documento válido reprovava em silêncio. Limpa a variante e a máscara;
  // letra ou resíduo segue inválido, DV continua conferindo.
  const digits = cleanDedupCopyText(rawDigits).replace(/[.\-/ ]/g, '');
  if (!/^\d+$/.test(digits)) return false;
export function isValidDocumentDigits(digits: string): boolean {
  if (/^(\d)\1+$/.test(digits)) return false;
  if (digits.length === 11) {
    // CPF: dígito = (soma ponderada * 10) % 11, com 10 virando 0.
    const cpfDigit = (weights: number[]) => {
      const sum = weights.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0);
      const r = (sum * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return (
      cpfDigit([10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(digits[9]) &&
      cpfDigit([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(digits[10])
    );
  }
  if (digits.length === 14) {
    return (
      checkDigit(digits, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(digits[12]) &&
      checkDigit(digits, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(digits[13])
    );
  }
  return false;
}

/**
 * Normaliza CPF/CNPJ para dígitos puros. Retorna `null` quando o comprimento é inválido
 * OU o dígito verificador não confere (frente 8): documento inválido compartilhado
 * (ex.: 111.111.111-11 digitado em vários cadastros) não é chave forte de identidade e
 * não pode casar contatos distintos com score 0.98.
 */
/**
 * DV do CNPJ alfanumérico (12 posições [0-9A-Z] + 2 DV numéricos): cada
 * posição vale charCode - 48, mesmos pesos do CNPJ numérico — mesma regra
 * já validada em `isValidCnpj` (pii-recognizers-br.ts).
 */
function isValidAlphanumericCnpj(chars: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(chars) || /^([0-9A-Z])\1{11}\d{2}$/.test(chars)) return false;
  const vals = [...chars.slice(0, 12)].map((ch) => ch.charCodeAt(0) - 48);
  const calc = (v: number[], weights: number[]): number => {
    const rest = v.reduce((acc, n, i) => acc + n * weights[i], 0) % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return (
    calc(vals, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(chars[12]) &&
    calc([...vals, Number(chars[12])], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) ===
      Number(chars[13])
  );
}

export function normalizeDocument(rawDocument: string | null | undefined): string | null {
  if (!rawDocument) return null;
  // FIX-DEDUP-30: cópia de PDF/página/planilha traz o documento com dígito/
  // letra fullwidth ou caractere invisível — "５２９．９８２．２４７-２５",
  // "ＣＰＦ： 529.982.247-25", "ＡＢ.123.456/7801-07" — mesmo documento do
  // cadastro limpo, mas [0-9A-Za-z] só casa ASCII: os fullwidth eram
  // descartados, o comprimento/DV não fechava e a chave forte DOCUMENT
  // (score 0.98) era perdida. NFKC dobra fullwidth/NBSP para ASCII e os
  // zero-width/BOM/hífen suave saem antes do rótulo e de qualquer regra —
  // nenhum deles faz parte de CPF/CNPJ; o DV segue conferindo.
  const cleanDocument = rawDocument.normalize('NFKC').replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '');
  // FIX-DEDUP-23: campo livre importado traz o rótulo junto — "CPF: 529.982.247-25",
  // "CNPJ/MF nº 01.234.567/0001-95" — e as letras do rótulo entravam na forma
  // alfanumérica (FIX-DEDUP-19), o comprimento/DV não fechava e a chave forte
  // DOCUMENT (score 0.98) era descartada: duplicata invisível. Remove só o
  // rótulo inicial CPF/CNPJ (com /MF, nº, # ou separador); o DV segue conferindo
  // e documento alfanumérico sem rótulo não é tocado.
  const withoutLabel = cleanDocument.replace(
    /^\s*(?:cpf|cnpj)(?:\s*\/\s*mf)?\s*(?:n[ºo°.]?|#|:|-)?\s*/i,
    '',
  );
  // FIX-DEDUP-19: CNPJ alfanumérico ("AB.123.456/7801-07") é documento
  // válido — o próprio repo já o valida em isValidCnpj — mas extrair só
  // dígitos derrubava as letras, o comprimento não fechava 14 e a chave
  // forte DOCUMENT (score 0.98) era descartada: duplicata invisível.
  // Com letra nas 12 primeiras posições, a chave é a forma alfanumérica
  // canônica (maiúsculas, sem máscara), só com DV conferindo.
  const chars = withoutLabel.replace(/[^0-9A-Za-z]+/g, '').toUpperCase();
  if (/[A-Z]/.test(chars)) {
    return chars.length === 14 && isValidAlphanumericCnpj(chars) ? chars : null;
  }
  const digits = chars;
  if ((digits.length === 11 || digits.length === 14) && isValidDocumentDigits(digits)) {
    return digits;
  }
  // FIX-DEDUP-15: célula numérica de planilha derruba o zero à esquerda —
  // CPF "012.345.678-90" importado vira 10 dígitos e CNPJ "01.…/0001-95"
  // vira 13: mesmo documento do cadastro completo, mas a chave forte
  // DOCUMENT (score 0.98) era descartada e a duplicata ficava invisível.
  // Repõe UM zero só quando o dígito verificador confere com ele — sem DV
  // válido continua null, nenhum documento é inventado.
  if (digits.length === 10 || digits.length === 13) {
    const padded = `0${digits}`;
    if (isValidDocumentDigits(padded)) return padded;
  }
  return null;
}

/** Normalização para comparação fuzzy de nomes: minúsculas, sem acento, só [a-z0-9 ]. */
function normalizeNameForSimilarity(rawName: string): string {
  // FIX-DEDUP-31: mesma dobra da chave fonética — sem NFKC o nome fullwidth
  // virava espaços e o fuzzy nunca comparava a duplicata de cópia.
  return rawName
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Similaridade de Jaro-Winkler (0..1) sobre strings já normalizadas. Usada só como sinal
 * fraco de detecção — nunca como critério único de merge automático.
 */
export function jaroWinklerSimilarity(rawA: string, rawB: string): number {
  // FIX-DEDUP-51: chamador direto com nome de cópia — fullwidth/invisível
  // ('ｍａｒｉａ', 'maria\u200B') não casava nenhum caractere da forma limpa
  // e a similaridade caía a 0, desligando o sinal fuzzy. Dobra a variante
  // (NFKC/invisível fora) preservando caixa/acento; só-invisível vale vazio.
  const a = cleanDedupCopyText(rawA);
  const b = cleanDedupCopyText(rawB);
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;

  const matchDistance = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = new Array<boolean>(a.length).fill(false);
  const bMatches = new Array<boolean>(b.length).fill(false);

  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatches[j] || a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  transpositions /= 2;

  const jaro = (matches / a.length + matches / b.length + (matches - transpositions) / matches) / 3;

  // Prefixo comum até 4 caracteres recebe boost (Winkler).
  let prefix = 0;
  const maxPrefix = Math.min(4, a.length, b.length);
  while (prefix < maxPrefix && a[prefix] === b[prefix]) prefix++;

  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * Detecta pares de contatos duplicados DENTRO de um mesmo tenant, com score e razões.
 *
 * Diferenças em relação a `detectDuplicateCrmContacts` (mantida intacta por compatibilidade):
 * - exige `organizationId` em cada candidato e NUNCA cruza tenants (as chaves dos mapas são
 *   prefixadas por tenant);
 * - adiciona `document` (CPF/CNPJ normalizado) como chave forte;
 * - adiciona match fuzzy de nome via Jaro-Winkler quando nenhuma chave exata bate
 *   (`FUZZY_NAME`, só reportado se `score >= fuzzyNameThreshold`);
 * - cada par carrega `score` + `reasons` para priorização/auditoria na UI de merge.
 *
 * Complexidade: chaves exatas são O(n); o fuzzy é O(n²) limitado por bucket de inicial do
 * nome normalizado por tenant — aceitável para lotes de preview/varredura de higiene.
 */
export function detectScoredDuplicates(
  contacts: readonly ScoredCrmContact[],
  options?: { fuzzyNameThreshold?: number },
): ScoredDuplicateMatch[] {
  // FIX-DEDUP-48: o limiar vinha cru da configuração/cópia — textual em
  // variante ('０,８') ou NaN fazia `sim >= limiar` sempre falso e desligava
  // o fuzzy em silêncio (duplicata real invisível), só-invisível idem, e
  // limiar <= 0 dava passe livre a qualquer candidato do bucket. Textual é
  // limpo (NFKC dobra fullwidth, vírgula decimal casa, zero-width fora);
  // inválido ou fora de (0,1] cai no default documentado, nunca inventa
  // limiar nem desliga/libera o fuzzy.
  const rawThreshold: unknown = options?.fuzzyNameThreshold;
  const parsedThreshold =
    typeof rawThreshold === 'string'
      ? Number(cleanDedupCopyText(rawThreshold).replace(',', '.'))
      : rawThreshold;
  const fuzzyThreshold =
    typeof parsedThreshold === 'number' &&
    Number.isFinite(parsedThreshold) &&
    parsedThreshold > 0 &&
    parsedThreshold <= 1
      ? parsedThreshold
      : DEFAULT_FUZZY_NAME_THRESHOLD;
  const matches: ScoredDuplicateMatch[] = [];
  // FIX-DEDUP-37: a FIX-DEDUP-36 limpou o tenant na entrada dos serviços,
  // mas o detector pontuado comparava organizationId/id crus do candidato —
  // 'ｏｒｇ-１\u200B' caía em tenant fantasma (duplicata real invisível, falso
  // "sem duplicatas"), id fullwidth saía incasável no match e tenant
  // só-invisível casava com outro fantasma. Tenant/id são limpos na entrada
  // (só-invisível rejeita, como nos serviços); tenant real distinto segue
  // isolado e nunca cruza.
  // FIX-DEDUP-39: mesmo registro repetido no lote (reenviado pela
  // importação/cópia, id em variante 'ｃ１\u200B' × 'c1') casava consigo mesmo
  // pela chave forte e saía como duplicata autoMergeEligible de si mesmo.
  // Repetição conta uma vez só (primeira ocorrência), escopada por tenant:
  // mesmo id em outro tenant é outro registro e segue isolado.
  const byTenantAndId = new Map<string, ScoredCrmContact>();
  for (const c of contacts) {
    const id = cleanDedupCopyText(c.id);
    if (!id) throw new Error('id é obrigatório para deduplicação');
    const organizationId = cleanDedupOrganizationId(c.organizationId);
    const key = `${organizationId}|${id}`;
    if (!byTenantAndId.has(key)) byTenantAndId.set(key, { ...c, id, organizationId });
  }
  const cleanContacts = [...byTenantAndId.values()];

  const byEmail = new Map<string, ScoredCrmContact>();
  const byPhone = new Map<string, ScoredCrmContact>();
  const byDocument = new Map<string, ScoredCrmContact>();
  const byPhonetic = new Map<string, ScoredCrmContact>();
  const fuzzyBuckets = new Map<string, ScoredCrmContact[]>();

  const tenantKey = (org: string, value: string) => `${org}|${value}`;
  // Buckets fuzzy pelas iniciais do primeiro E do último token (FIX-DEDUP-10):
  // importação "Sobrenome Nome" caía em bucket diferente e nunca era comparada.
  const fuzzyBucketKeys = (org: string, normalizedName: string): string[] => {
    const tokens = normalizedName.split(' ').filter(Boolean);
    const initials = new Set([tokens[0]?.charAt(0), tokens[tokens.length - 1]?.charAt(0)]);
    return [...initials].filter(Boolean).map((initial) => `${org}|${initial}`);
  };
  const tokenSorted = (normalizedName: string) =>
    normalizedName.split(' ').filter(Boolean).sort().join(' ');

  const scoreFor = (reasons: DuplicateMatchReason[]): number => {
    let best = 0;
    for (const reason of reasons) {
      if (reason !== 'FUZZY_NAME') best = Math.max(best, EXACT_MATCH_SCORES[reason]);
    }
    return best;
  };

  for (const c of cleanContacts) {
    const cleanEmail = normalizeEmailKey(c.email);
    const e164 = normalizePhoneToE164(c.phone);
    const document = normalizeDocument(c.document);
    const phonetic = computePhoneticKeyPtBr(c.name);
    const normalizedName = normalizeNameForSimilarity(c.name);

    // Coleta TODAS as chaves exatas que batem, agrupadas por primário (frente 8):
    // e-mail e telefone podem apontar para primários DIFERENTES — o registro é ponte
    // entre dois primários e cada vínculo é emitido, nunca só o primeiro em silêncio.
    const hits = new Map<string, { primary: ScoredCrmContact; reasons: DuplicateMatchReason[] }>();
    const addHit = (hit: ScoredCrmContact | undefined, reason: DuplicateMatchReason) => {
      if (!hit) return;
      const entry = hits.get(hit.id) ?? { primary: hit, reasons: [] };
      entry.reasons.push(reason);
      hits.set(hit.id, entry);
    };
    if (cleanEmail) addHit(byEmail.get(tenantKey(c.organizationId, cleanEmail)), 'EMAIL');
    if (e164) addHit(byPhone.get(tenantKey(c.organizationId, e164)), 'PHONE_E164');
    if (document) addHit(byDocument.get(tenantKey(c.organizationId, document)), 'DOCUMENT');
    if (phonetic) addHit(byPhonetic.get(tenantKey(c.organizationId, phonetic)), 'PHONETIC_NAME');

    let fuzzyScore = 0;
    if (hits.size === 0 && normalizedName.length >= 4 && phonetic) {
      const candidates = new Map<string, ScoredCrmContact>();
      for (const key of fuzzyBucketKeys(c.organizationId, normalizedName)) {
        for (const seen of fuzzyBuckets.get(key) ?? []) candidates.set(seen.id, seen);
      }
      let fuzzyPrimary: ScoredCrmContact | undefined;
      for (const seen of candidates.values()) {
        const seenName = normalizeNameForSimilarity(seen.name);
        // Ordem dos tokens não muda a pessoa: compara também a forma ordenada.
        const sim = Math.max(
          jaroWinklerSimilarity(normalizedName, seenName),
          jaroWinklerSimilarity(tokenSorted(normalizedName), tokenSorted(seenName)),
        );
        if (sim >= fuzzyThreshold && sim > fuzzyScore) {
          fuzzyScore = sim;
          fuzzyPrimary = seen;
        }
      }
      if (fuzzyPrimary) addHit(fuzzyPrimary, 'FUZZY_NAME');
    }

    if (hits.size > 0) {
      for (const { primary, reasons } of hits.values()) {
        matches.push({
          primaryId: primary.id,
          duplicateId: c.id,
          organizationId: c.organizationId,
          score: reasons.includes('FUZZY_NAME')
            ? Math.max(scoreFor(reasons), fuzzyScore)
            : scoreFor(reasons),
          reasons,
          autoMergeEligible: reasons.some(
            (r) => r === 'EMAIL' || r === 'PHONE_E164' || r === 'DOCUMENT',
          ),
        });
      }
      // Transitivo: indexa as chaves novas do duplicado para o primário mais forte
      // (primeiro hit na ordem e-mail/documento/telefone/fonético de coleta acima é
      // e-mail; chaves já indexadas nunca são sobrescritas).
      const anchor = [...hits.values()][0].primary;
      if (cleanEmail && !byEmail.has(tenantKey(c.organizationId, cleanEmail)))
        byEmail.set(tenantKey(c.organizationId, cleanEmail), anchor);
      if (e164 && !byPhone.has(tenantKey(c.organizationId, e164)))
        byPhone.set(tenantKey(c.organizationId, e164), anchor);
      if (document && !byDocument.has(tenantKey(c.organizationId, document)))
        byDocument.set(tenantKey(c.organizationId, document), anchor);
      if (phonetic && !byPhonetic.has(tenantKey(c.organizationId, phonetic)))
        byPhonetic.set(tenantKey(c.organizationId, phonetic), anchor);
      continue;
    }

    if (cleanEmail) byEmail.set(tenantKey(c.organizationId, cleanEmail), c);
    if (e164) byPhone.set(tenantKey(c.organizationId, e164), c);
    if (document) byDocument.set(tenantKey(c.organizationId, document), c);
    if (phonetic) byPhonetic.set(tenantKey(c.organizationId, phonetic), c);
    if (normalizedName.length >= 4) {
      for (const key of fuzzyBucketKeys(c.organizationId, normalizedName)) {
        const bucket = fuzzyBuckets.get(key);
        if (bucket) bucket.push(c);
        else fuzzyBuckets.set(key, [c]);
      }
    }
  }

  return matches;
}

/* ------------------------------------------------------------------------- */
/* Planejador de merge (dry-run) — função pura, sem I/O, sem delete físico.   */
/* ------------------------------------------------------------------------- */

export interface MergeableContactSnapshot {
  id: string;
  organizationId: string;
  /** Campos escalares candidatos a mesclagem (name, email, phone, document, ...). */
  fields: Record<string, string | null | undefined>;
}

export interface PlannedMergedField {
  field: string;
  /** Valor resultante no registro sobrevivente após o merge. */
  value: string | null;
  /** Origem do valor: campo do sobrevivente, resgatado do duplicado, ou ambos vazios. */
  source: 'primary' | 'duplicate' | 'empty';
  /** true quando ambos tinham valores diferentes — o do sobrevivente vence e o conflito é auditado. */
  conflict: boolean;
  /** Valor do duplicado descartado em conflito (null fora de conflito) — nunca perda silenciosa. */
  discardedValue: string | null;
}

export interface ContactMergePlan {
  survivorId: string;
  duplicateId: string;
  organizationId: string;
  /** Campos mesclados em ordem alfabética determinística. */
  fields: PlannedMergedField[];
  /** Nomes dos campos que entraram em conflito (ambos preenchidos, valores divergentes). */
  conflicts: string[];
  /** Payload pronto para trilha de auditoria — o executor real deve persistir isto. */
  audit: {
    action: 'CRM_CONTACT_MERGE_PLAN';
    organizationId: string;
    survivorId: string;
    duplicateId: string;
    conflictCount: number;
    filledFromDuplicate: string[];
    /** Detalhe de cada conflito com os dois valores, para revisão/unmerge manual. */
    conflictDetails: Array<{
      field: string;
      survivorValue: string;
      discardedValue: string;
    }>;
  };
}

// FIX-DEDUP-32: valor só-invisível de cópia (zero-width/BOM/hífen suave) não é
// valor — o trim não o apaga, então o sobrevivente "preenchido" de invisível
// bloqueava o resgate do dado real e o duplicado só-invisível virava conflito.
const isBlank = (v: string | null | undefined): v is null | undefined | '' =>
  v === null || v === undefined || v.replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '').trim() === '';

/**
 * Igualdade semântica por campo: e-mail ignora caixa, telefone compara em E.164 e
 * documento só dígitos — sem isso, o mesmo valor em máscara/caixa diferente virava
 * "conflito" falso e o valor do duplicado era descartado como divergente.
 */
function fieldValuesEqual(field: string, a: string, b: string): boolean {
  if (a === b) return true;
  // FIX-DEDUP-52: o nome do campo em PT-BR escapava da igualdade semântica —
  // 'e-mail' não contém 'email', 'celular'/'whats' não contêm phone/telefone/
  // whatsapp: a MESMA caixa/número em caixa/máscara diferente virava conflito
  // falso e o valor do duplicado era descartado como divergente. Separador
  // sai da chave ('e-mail'/'e_mail' casam 'email') e os sinônimos PT-BR
  // entram. E placeholder de e-mail distinto ('sememail@…' ×
  // 'contato@sememail.com') normaliza para null dos dois lados — null ===
  // null tratava como igual e o descarte era silencioso, contra a regra do
  // planejador; sem chave, só o texto idêntico (acima) é igual.
  const key = field.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (key.includes('email') || key.includes('correio')) {
    const ea = normalizeEmailKey(a);
    const eb = normalizeEmailKey(b);
    return ea !== null && ea === eb;
  }
  if (
    key.includes('phone') ||
    key.includes('telefone') ||
    key.includes('celular') ||
    key.includes('whats') ||
    key.includes('mobile') ||
    key.includes('fone')
  ) {
  const key = field.toLowerCase();
  if (key.includes('email')) return normalizeEmailKey(a) === normalizeEmailKey(b);
  if (key.includes('phone') || key.includes('telefone') || key.includes('whatsapp')) {
    const ea = normalizePhoneToE164(a);
    const eb = normalizePhoneToE164(b);
    return ea !== null && ea === eb;
  }
  if (key.includes('document') || key.includes('cpf') || key.includes('cnpj')) {
    // FIX-DEDUP-15: compara pela forma normalizada — documento sem o zero
    // à esquerda (planilha) é o mesmo do cadastro completo, sem conflito falso.
    const da = normalizeDocument(a);
    const db = normalizeDocument(b);
    if (da !== null && db !== null) return da === db;
    // FIX-DEDUP-19: fallback alfanumérico — comparar só dígitos igualava
    // CNPJs alfanuméricos distintos com os mesmos dígitos.
    const strip = (v: string) =>
      v
        .normalize('NFKC')
        .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
        .replace(/[^0-9A-Za-z]+/g, '')
        .toUpperCase();
    return strip(a) === strip(b);
  }
  return false;
}

/**
 * Planeja a fusão segura de um par de contatos duplicados — SOMENTE dry-run: nenhum dado é
 * escrito e nenhum registro é apagado. Regras de resolução de campo (nunca perda silenciosa):
 *
 * 1. Ambos vazios → resultado vazio (`source: 'empty'`).
 * 2. Só o duplicado tem valor → valor resgatado (`source: 'duplicate'`) — dado nunca se perde.
 * 3. Ambos têm valor igual (após trim) → mantém o do sobrevivente, sem conflito.
 * 4. Ambos têm valor divergente → CONFLITO: o valor do sobrevivente vence
 *    (`source: 'primary'`, `conflict: true`) e o campo entra em `conflicts`/`audit` para
 *    revisão humana — a decisão de sobrescrever nunca é silenciosa.
 *
 * Guarda de tenancy: `primary` e `duplicate` precisam pertencer ao mesmo `organizationId`;
 * caso contrário lança erro — fusão cross-tenant é proibida.
 */
export function planContactMerge(
  primary: MergeableContactSnapshot,
  duplicate: MergeableContactSnapshot,
): ContactMergePlan {
  // FIX-DEDUP-37: tenant/id/chave/valor eram comparados e copiados crus —
  // mesmo tenant em variante ('ｏｒｇ-１' × 'org-1\uFEFF') era bloqueado como
  // cross-tenant falso, chave fullwidth ('ｎａｍｅ\u200B') virava campo distinto
  // do limpo (conflito real escondido, resgate perdido), chave só-invisível
  // persistia como campo fantasma e valor fullwidth do doador entrava
  // incasável ('Ｓão\u200B Ｐａｕｌｏ'). Tudo é limpo na entrada (NFKC dobra
  // fullwidth/NBSP, zero-width/BOM/hífen suave fora, trim; acento/caixa
  // preservados); só-invisível é vazio (FIX-DEDUP-32) e sai, tenant
  // só-invisível rejeita e a guarda cross-tenant/self segue sobre a forma
  // limpa — tenant real distinto continua bloqueado.
  const primaryOrg = cleanDedupOrganizationId(primary.organizationId);
  const duplicateOrg = cleanDedupOrganizationId(duplicate.organizationId);
  if (primaryOrg !== duplicateOrg) {
    throw new Error(
      `planContactMerge: cross-tenant merge blocked (primary org ${primaryOrg}, duplicate org ${duplicateOrg})`,
    );
  }
  const primaryId = cleanDedupCopyText(primary.id);
  const duplicateId = cleanDedupCopyText(duplicate.id);
  if (!primaryId || !duplicateId) {
    throw new Error('planContactMerge: id é obrigatório para deduplicação');
  }
  if (primaryId === duplicateId) {
    throw new Error('planContactMerge: cannot merge a contact into itself');
  }
  const cleanFields = (
    fields: Record<string, string | null | undefined>,
  ): Record<string, string | null | undefined> => {
    const cleaned: Record<string, string | null | undefined> = {};
    for (const [rawKey, rawValue] of Object.entries(fields)) {
      const key = cleanDedupCopyText(rawKey);
      if (key === '') continue;
      const value =
        rawValue === null || rawValue === undefined ? rawValue : cleanDedupCopyText(rawValue);
      // Mesma chave em duas grafias no mesmo registro: primeira não-vazia vence.
      if (!(key in cleaned) || (isBlank(cleaned[key]) && !isBlank(value))) {
        cleaned[key] = value;
      }
    }
    return cleaned;
  };
  const primaryFields = cleanFields(primary.fields);
  const duplicateFields = cleanFields(duplicate.fields);

  const fieldNames = Array.from(
    new Set([...Object.keys(primaryFields), ...Object.keys(duplicateFields)]),
  ).sort();

  const fields: PlannedMergedField[] = [];
  const conflicts: string[] = [];
  const conflictDetails: ContactMergePlan['audit']['conflictDetails'] = [];
  const filledFromDuplicate: string[] = [];

  for (const field of fieldNames) {
    const primaryValue = primaryFields[field];
    const duplicateValue = duplicateFields[field];
    // Trim único por campo: blank (null/undefined/vazio/espaços) vira null aqui.
    const pTrim = isBlank(primaryValue) ? null : primaryValue.trim();
    const dTrim = isBlank(duplicateValue) ? null : duplicateValue.trim();

    if (pTrim === null && dTrim === null) {
      fields.push({ field, value: null, source: 'empty', conflict: false, discardedValue: null });
    } else if (pTrim === null) {
      fields.push({
        field,
        value: dTrim,
        source: 'duplicate',
        conflict: false,
        discardedValue: null,
      });
      filledFromDuplicate.push(field);
    } else if (dTrim === null || fieldValuesEqual(field, pTrim, dTrim)) {
      fields.push({
        field,
        value: pTrim,
        source: 'primary',
        conflict: false,
        discardedValue: null,
      });
    } else {
      fields.push({
        field,
        value: pTrim,
        source: 'primary',
        conflict: true,
        discardedValue: dTrim,
      });
      conflicts.push(field);
      conflictDetails.push({ field, survivorValue: pTrim, discardedValue: dTrim });
    }
  }

  return {
    survivorId: primaryId,
    duplicateId,
    organizationId: primaryOrg,
    fields,
    conflicts,
    audit: {
      action: 'CRM_CONTACT_MERGE_PLAN',
      organizationId: primaryOrg,
      survivorId: primaryId,
      duplicateId,
      conflictCount: conflicts.length,
      filledFromDuplicate,
      conflictDetails,
    },
  };
}
