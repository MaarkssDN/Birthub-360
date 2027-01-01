import dns from 'node:dns/promises';
import disposableDomains from 'disposable-email-domains';
import { withTimeout } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';

// `dns.resolveMx`/`resolveTxt` (API de Promise do Node) não aceitam AbortSignal nem têm timeout
// próprio exposto — em DNS lento/sem resposta, a chamada podia ficar pendurada por bem mais tempo
// que qualquer chamada HTTP deste domínio (todas via fetchWithTimeout/fetchWithProviderRetry).
// `withTimeout` (lib/http.ts) existe exatamente para isso: SDKs/APIs que não expõem cancelamento.
// Esta checagem roda no caminho síncrono de criação de contato (enrichmentCascade.service.ts,
// enrichment.service.ts) — um DNS lento atrasaria a criação do lead inteiro sem isto.
const MX_LOOKUP_TIMEOUT_MS = 5_000;
const TXT_LOOKUP_TIMEOUT_MS = 3_000;

// CodeQL (achado real, PR #454): "polynomial regular expression used on uncontrolled data"
// (ReDoS) — mesmo problema e mesma correção de src/config/access-policy.ts (ver o comentário
// completo lá): o `[^\s@]+` do meio aceita `.`, então uma entrada maliciosa sem `@`/sem `.` final
// válido força o motor de regex a testar todas as formas de dividir o trecho entre o segmento do
// meio e o `\.[^\s@]+$` final — custo exponencial, e esta função roda sobre e-mail vindo direto
// do usuário (fluxo de enriquecimento de contato). isValidEmailFormat abaixo faz a mesma checagem
// sem regex ambíguo.
const NO_WHITESPACE_OR_AT = /^[^\s@]+$/;

function isValidEmailFormat(value: string): boolean {
  // Tetos RFC 5321: endereço > 254 ou local > 64 nunca é entregável.
  if (value.length > 254) return false;
  const atIndex = value.indexOf('@');
  if (atIndex > 64) return false;
  if (atIndex <= 0 || value.indexOf('@', atIndex + 1) !== -1) return false;

  const local = value.slice(0, atIndex);
  const domain = value.slice(atIndex + 1);
  if (!NO_WHITESPACE_OR_AT.test(local) || !NO_WHITESPACE_OR_AT.test(domain)) return false;

  const dotIndex = domain.lastIndexOf('.');
  return dotIndex > 0 && dotIndex < domain.length - 1;
}
const DISPOSABLE_DOMAIN_SET = new Set(disposableDomains);

// FIX-PROSPECCAO-48: cópia de PDF/planilha/página traz o endereço em largura total
// (`Ｃｏｍｅｒｃｉａｌ＠Ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ`) ou com zero-width — sem limpar, o `@`/`.` fullwidth
// reprova no formato (titular real vira "invalid") e o domínio descartável na variante
// escapa do conjunto e cai numa consulta MX fantasma. NFKC dobra fullwidth/NBSP para
// ASCII; zero-width/BOM/hífen suave saem. Só-invisível vira vazio e reprova no formato.
function cleanCopyEmail(value: string): string {
  return (value || '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim()
    .toLowerCase();
}

export type EmailDeliverabilityStatus = 'verified' | 'invalid' | 'unknown';

export interface EmailDeliverabilityResult {
  email: string;
  status: EmailDeliverabilityStatus;
  reason?: 'invalid_format' | 'disposable_domain' | 'no_mail_server' | 'check_failed';
  hasMx?: boolean;
  hasSpf?: boolean;
  hasDmarc?: boolean;
  mxExchange?: string;
}

/**
 * Checagem de entregabilidade open-source avançada: formato + domínio descartável + registro MX real
 * + verificação de registros SPF e DMARC via DNS nativo — triagem de grau profissional sem depender de APIs pagas.
 */
export async function checkEmailDeliverability(email: string): Promise<EmailDeliverabilityResult> {
  const trimmed = cleanCopyEmail(email);
  if (!isValidEmailFormat(trimmed)) {
    return { email: trimmed, status: 'invalid', reason: 'invalid_format' };
  }

  const domain = trimmed.split('@')[1];
  if (DISPOSABLE_DOMAIN_SET.has(domain)) {
    return { email: trimmed, status: 'invalid', reason: 'disposable_domain' };
  }

  try {
    const records = await withTimeout(dns.resolveMx(domain), MX_LOOKUP_TIMEOUT_MS);
    if (!records.length) {
      return { email: trimmed, status: 'invalid', reason: 'no_mail_server' };
    }

    const sortedMx = [...records].sort((a, b) => a.priority - b.priority);
    const primaryMx = sortedMx[0]?.exchange || '';
    // Null MX (RFC 7505): exchange "." declara que o domínio NÃO aceita e-mail —
    // nunca pode virar "verified".
    if (!primaryMx || primaryMx === '.') {
      return { email: trimmed, status: 'invalid', reason: 'no_mail_server', hasMx: false };
    }

    // Inspeção complementar de segurança de domínio (SPF e DMARC) sem quebrar testes unitários existentes
    let hasSpf: boolean | undefined;
    let hasDmarc: boolean | undefined;
    try {
      const txt = await withTimeout(dns.resolveTxt(domain), TXT_LOOKUP_TIMEOUT_MS);
      hasSpf = txt.some((row) => row.join('').includes('v=spf1'));
    } catch {
      /* ignore */
    }
    try {
      const dmarc = await withTimeout(dns.resolveTxt(`_dmarc.${domain}`), TXT_LOOKUP_TIMEOUT_MS);
      hasDmarc = dmarc.some((row) => row.join('').includes('v=DMARC1'));
    } catch {
      /* ignore */
    }

    if (primaryMx) {
      logger.debug({ domain, primaryMx, hasSpf, hasDmarc }, 'MX server verified');
    }

    return {
      email: trimmed,
      status: 'verified',
      hasMx: true,
      hasSpf,
      hasDmarc,
      mxExchange: primaryMx,
    };
  } catch (error: any) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOTFOUND' || code === 'ENODATA') {
      return { email: trimmed, status: 'invalid', reason: 'no_mail_server' };
    }
    logger.warn({ err: error, domain }, 'Email verification engine error');
    return { email: trimmed, status: 'unknown', reason: 'check_failed' };
  }
}
