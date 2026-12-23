interface DecisionMakerLinkedInInput {
  name: string;
  title?: string | null;
  companyName: string;
  linkedinUrl?: string | null;
}

export interface DecisionMakerLinkedInLink {
  href: string;
  isDirectProfile: boolean;
}

// Cópia de PDF/página/planilha traz caractere invisível ou de largura
// total (ｌｉｎｋｅｄｉｎ．ｃｏｍ／ｉｎ／ana, slug com zero-width): NFKC dobra
// fullwidth/NBSP para ASCII e zero-width/BOM/hífen suave são removidos —
// nenhum faz parte de URL ou nome real.
function cleanCopyArtifacts(value: string): string {
  return value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
}

function normalizeLinkedInProfileUrl(value?: string | null): string {
  const input = value ? cleanCopyArtifacts(value).trim() : '';
  if (!input) return '';

  try {
    const url = new URL(input.includes('://') ? input : `https://${input}`);
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    const isLinkedIn = hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com');

    const profileMatch = url.pathname.match(/^\/in\/([^/]+)\/?$/i);
    if (!isLinkedIn || !profileMatch) return '';

    url.protocol = 'https:';
    url.username = '';
    url.password = '';
    url.port = '';
    url.pathname = `/in/${profileMatch[1]}`;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

export function getDecisionMakerLinkedInLink({
  name,
  title,
  companyName,
  linkedinUrl,
}: DecisionMakerLinkedInInput): DecisionMakerLinkedInLink {
  const directProfile = normalizeLinkedInProfileUrl(linkedinUrl);
  if (directProfile) {
    return { href: directProfile, isDirectProfile: true };
  }

  const keywords = [name, title, companyName]
    .map((part) => (part ? cleanCopyArtifacts(part).trim() : part))
    .filter(Boolean)
    .join(' ');

  return {
    href: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keywords)}`,
    isDirectProfile: false,
  };
}
