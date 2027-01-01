const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
// TLD público: só letras (2+) ou punycode — rejeita IP literal e TLD inválido.
const PUBLIC_TLD_PATTERN = /^(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/i;
// Sufixos reservados/não públicos (RFC 6761/6762 e uso interno comum).
const NON_PUBLIC_TLDS = new Set([
  'corp',
  'example',
  'home',
  'internal',
  'intranet',
  'invalid',
  'lan',
  'local',
  'localhost',
  'onion',
  'test',
]);

// Cópia de PDF/planilha/página traz o site em largura total ou com
// caractere invisível ("ｈｔｔｐｓ：／／ｗｗｗ．empresa.com.br",
// "empresa\u200B.com.br"): o parser de URL até dobra o host fullwidth,
// mas o esquema fullwidth quebra o parse e o fallback do rationale não
// casava — exclusão/enriquecimento perdiam o domínio. NFKC dobra
// fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave são removidos
// antes de validar; nenhum faz parte de URL/domínio real, e credencial
// fullwidth vira credencial limpa e segue rejeitada abaixo.
function cleanCopyText(value?: string | null): string {
  if (!value) return '';
  return value
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .trim();
}

export function normalizeCompanyDomain(value?: string | null): string {
  const input = cleanCopyText(value);
  if (!input || input.length > 2_048) return '';

  try {
    const parsed = new URL(input.includes('://') ? input : `https://${input}`);
    if (parsed.username || parsed.password) return '';

    const hostname = parsed.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/\.$/, '');
    const labels = hostname.split('.');

    if (hostname.length > 253 || labels.length < 2) return '';
    if (!labels.every((label) => DOMAIN_LABEL_PATTERN.test(label))) return '';

    const tld = labels[labels.length - 1];
    if (!PUBLIC_TLD_PATTERN.test(tld) || NON_PUBLIC_TLDS.has(tld)) return '';

    return hostname;
  } catch {
    return '';
  }
}

export function findCompanyDomain(website?: string | null, rationale?: string | null): string {
  const websiteDomain = normalizeCompanyDomain(website);
  if (websiteDomain) return websiteDomain;

  const rationaleMatch = cleanCopyText(rationale).match(
    /dom(?:í|i)nio:\s*([a-z0-9.-]+\.[a-z]{2,})/i,
  );
  return normalizeCompanyDomain(rationaleMatch?.[1]);
}
