/**
 * Score de prontidão comercial a partir dos sinais públicos do site
 * (Base A). Puro e determinístico: mesmos sinais, mesmo score, com os
 * motivos listados para auditoria — nunca caixa-preta.
 *
 * Mede PRESENÇA de canais de contato publicados pela própria empresa,
 * não qualidade do lead nem propensão de compra. Peso maior para canal
 * direto acionável (e-mail/telefone), depois identidade verificável
 * (CNPJ), presença social e página de contato. Robots bloqueado zera:
 * sem coleta autorizada, sem sinal.
 */

export interface SiteSignalsForScore {
  emails: string[];
  phones: string[];
  cnpjs?: string[];
  socialLinks: {
    linkedin?: string;
    instagram?: string;
    facebook?: string;
    twitter?: string;
  };
  blockedByRobots?: boolean;
}

export interface SiteSignalScore {
  /** 0–100. */
  score: number;
  reasons: string[];
}

const WEIGHTS = {
  email: 30,
  phone: 25,
  cnpj: 15,
  socialEach: 5,
  socialMax: 15,
  multipleEmails: 5,
  multiplePhones: 5,
} as const;

export function scoreSiteSignals(signals: SiteSignalsForScore): SiteSignalScore {
  if (signals.blockedByRobots) {
    return { score: 0, reasons: ['robots.txt proibiu a coleta: sem sinal'] };
  }
  const reasons: string[] = [];
  let score = 0;

  if (signals.emails.length > 0) {
    score += WEIGHTS.email;
    reasons.push(`e-mail publicado (+${WEIGHTS.email})`);
  }
  if (signals.emails.length > 1) {
    score += WEIGHTS.multipleEmails;
    reasons.push(`mais de um e-mail (+${WEIGHTS.multipleEmails})`);
  }
  if (signals.phones.length > 0) {
    score += WEIGHTS.phone;
    reasons.push(`telefone publicado (+${WEIGHTS.phone})`);
  }
  if (signals.phones.length > 1) {
    score += WEIGHTS.multiplePhones;
    reasons.push(`mais de um telefone (+${WEIGHTS.multiplePhones})`);
  }
  if ((signals.cnpjs?.length ?? 0) > 0) {
    score += WEIGHTS.cnpj;
    reasons.push(`CNPJ válido publicado (+${WEIGHTS.cnpj})`);
  }
  const socialCount = Object.values(signals.socialLinks).filter(Boolean).length;
  if (socialCount > 0) {
    const points = Math.min(socialCount * WEIGHTS.socialEach, WEIGHTS.socialMax);
    score += points;
    reasons.push(`${socialCount} rede(s) social(is) (+${points})`);
  }

  return { score: Math.min(score, 100), reasons };
}

/**
 * Ordena candidatos pelo score de sinais, maior primeiro, estável para
 * empate (ordem de entrada preservada). Não filtra: quem decide o corte
 * é o operador, com os motivos à vista.
 */
export function rankBySiteSignals<T extends { signals: SiteSignalsForScore }>(
  candidates: T[],
): Array<T & { siteScore: SiteSignalScore }> {
  return candidates
    .map((candidate, index) => ({
      ...candidate,
      siteScore: scoreSiteSignals(candidate.signals),
      index,
    }))
    .sort((a, b) => b.siteScore.score - a.siteScore.score || a.index - b.index)
    .map(({ index: _index, ...rest }) => rest as T & { siteScore: SiteSignalScore });
}
