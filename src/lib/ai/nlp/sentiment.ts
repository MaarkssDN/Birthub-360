export interface PtBrSentimentResult {
  sentiment: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';
  score: number;
  matchedColloquialisms: string[];
}

const PT_BR_NEGATIVE_SLANGS: readonly [RegExp, string][] = [
  [
    /\b(?:furada|cilada|enrolação|enrolacao|descaso|absurdo|péssimo|pessimo|lixo|horrível|horrivel)\b/i,
    'insatisfacao_direta',
  ],
  [
    /\b(?:só\s+que\s+não|so\s+que\s+nao|sqn|tá\s+de\s+brincadeira|ta\s+de\s+brincadeira|palhaçada|palhacada)\b/i,
    'sarcasmo_ou_ironia',
  ],
  [
    /\b(?:não\s+resolve\s+nada|nao\s+resolve\s+nada|cansei\s+de\s+esperar|vou\s+cancelar)\b/i,
    'risco_churn',
  ],
  [
    // Negação de satisfação: peso negativo sobrepõe o marcador positivo
    // embutido (ex.: "não gostei" casa "gostei" +1 e este padrão -2).
    /\b(?:não\s+gostei|nao\s+gostei|não\s+adorei|nao\s+adorei|não\s+estou\s+satisfeit[oa]|nao\s+estou\s+satisfeit[oa]|não\s+foi\s+ótimo|nao\s+foi\s+otimo|insatisfeito|insatisfeita|decepcionado|decepcionada|frustrado|frustrada)\b/i,
    /\b(?:não\s+gostei|nao\s+gostei|não\s+foi\s+ótimo|nao\s+foi\s+otimo|não\s+(?:foi|é|achei|está|esta)\s+(?:bom|boa)|nao\s+(?:foi|e|achei|esta)\s+(?:bom|boa)|insatisfeito|insatisfeita|decepcionado|decepcionada|frustrado|frustrada)\b/i,
    'negacao_insatisfacao',
  ],
  [
    // Marcadores básicos do léxico voice, como palavra inteira (sem
    // substring: "assim"/"bombom" não pontuam) e sem concordância
    // isolada ("sim/claro/ok" não é sentimento). Negação genérica
    // acima já filtra "não é ruim"/"não está caro".
    /(?<![\p{L}])(?:ruim|ruins|caro|caros|difícil|dificil|difíceis|dificeis|demora|demorou|demorando)(?![\p{L}])/iu,
    'insatisfacao_basica',
  ],
];

const PT_BR_POSITIVE_SLANGS: readonly [RegExp, string][] = [
  [
    /\b(?:show\s+de\s+bola|excelente|perfeito|maravilha|muito\s+bom|top\s+demais|resolvido)\b/i,
    'elogio_comercial',
  ],
  [
    // Lookarounds Unicode: \b é ASCII e não casa antes de "ó" em "ótimo".
    /(?<![\p{L}])(?:ótimo|otimo|ótima|otima|gostei|adorei|satisfeito|satisfeita)(?![\p{L}])/iu,
    'satisfacao_direta',
  ],
  [
    // "bom/boa" como palavra inteira, fora de saudação ("bom dia") e
    // sem dupla contagem com "muito bom" (elogio_comercial acima).
    /(?<![\p{L}])(?<!muito )(?:bom|boa)(?!\s+(?:dia|tarde|noite)\b)(?![\p{L}])/iu,
    'satisfacao_basica',
  ],
];

export function analyzeCalibratedPtBrSentiment(text: string): PtBrSentimentResult {
  const matchedColloquialisms: string[] = [];
  let score = 0;

  // Intensidade: repetição do marcador pesa, com teto por categoria para
  // um texto repetitivo não dominar o score agregado da conversa.
  // Marcador precedido de negação na mesma oração não pontua no sentido
  // literal: "não achei excelente" não é elogio e "não vou cancelar" não
  // é risco de churn. Padrões que já embutem a negação ("não gostei",
  // "só que não", "não resolve nada") seguem valendo.
  const countMatches = (regex: RegExp) =>
    [...text.matchAll(new RegExp(regex.source, `${regex.flags}g`))].filter((match) => {
      if (/^n[aã]o\b/i.test(match[0])) return true;
      const before = text.slice(Math.max(0, (match.index ?? 0) - 32), match.index ?? 0);
      const clause = before.split(/[.!?;\n]/).pop() ?? '';
      return !/\b(?:não|nao|nunca|jamais|nem)\b[^.!?;]*$/i.test(clause);
    }).length;

  for (const [regex, tag] of PT_BR_POSITIVE_SLANGS) {
    const count = countMatches(regex);
    if (count > 0) {
      score += Math.min(count, 3);
      matchedColloquialisms.push(tag);
    }
  }

  for (const [regex, tag] of PT_BR_NEGATIVE_SLANGS) {
    const count = countMatches(regex);
    if (count > 0) {
      score -= 2 * Math.min(count, 3); // sarcasmo como "só que não" sobrepõe elogios aparentes
      matchedColloquialisms.push(tag);
    }
  }

  const sentiment = score < 0 ? 'NEGATIVE' : score > 0 ? 'POSITIVE' : 'NEUTRAL';
  return {
    sentiment,
    score,
    matchedColloquialisms,
  };
}
