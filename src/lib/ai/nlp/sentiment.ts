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
    'negacao_insatisfacao',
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
];

export function analyzeCalibratedPtBrSentiment(text: string): PtBrSentimentResult {
  const matchedColloquialisms: string[] = [];
  let score = 0;

  for (const [regex, tag] of PT_BR_POSITIVE_SLANGS) {
    if (regex.test(text)) {
      score += 1;
      matchedColloquialisms.push(tag);
    }
  }

  for (const [regex, tag] of PT_BR_NEGATIVE_SLANGS) {
    if (regex.test(text)) {
      score -= 2; // Slangs negativos ou sarcasmo como "só que não" sobrepõem elogios aparentes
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
