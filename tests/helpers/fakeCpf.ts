// CPF sintético para fixtures de teste (LGPD §27 / AGENTS.md §24): dígitos verificadores
// calculados sobre uma base fixa que NÃO identifica pessoa real. Valor marcado FAKE — nunca
// usar para dado real. Existe para testar detecção/mascaramento de CPF sem versionar CPF de verdade.

function checkDigit(digits: number[]): number {
  const weight = digits.length + 1;
  const sum = digits.reduce((acc, d, i) => acc + d * (weight - i), 0);
  const rest = (sum * 10) % 11;
  return rest === 10 ? 0 : rest;
}

/** FAKE: CPF sintético com DV válido derivado de `base` (9 dígitos; padrão 000000001 → 000.000.001-91). */
export function fakeCpf(base = '000000001', options: { formatted?: boolean } = {}): string {
  if (!/^\d{9}$/.test(base)) throw new Error('fakeCpf: base deve ter 9 dígitos');
  const digits = base.split('').map(Number);
  digits.push(checkDigit(digits));
  digits.push(checkDigit(digits));
  const raw = digits.join('');
  const formatted = options.formatted ?? true;
  return formatted ? `${raw.slice(0, 3)}.${raw.slice(3, 6)}.${raw.slice(6, 9)}-${raw.slice(9)}` : raw;
}
