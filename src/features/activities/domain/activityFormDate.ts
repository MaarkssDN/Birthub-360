const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `YYYY-MM-DD` → instante ISO da meia-noite NO FUSO LOCAL do navegador (frontend).
 * É o que o `<input type="date">` significa para o usuário: o dia que ele vê no próprio
 * calendário, não "meia-noite UTC" nem "meia-noite em America/Sao_Paulo" fixo.
 */
export function localDateOnlyToIso(dateStr: string): string {
  const match = DATE_ONLY_PATTERN.exec(dateStr.trim());
  if (!match) {
    throw new RangeError(`Data de atividade inválida: "${dateStr}".`);
  }
  const y = Number(match[1]);
  const mo = Number(match[2]);
  const d = Number(match[3]);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    throw new RangeError(`Data civil inexistente no calendário: "${dateStr}".`);
  }
  // new Date(y, m-1, d) constrói meia-noite no fuso local — sem a armadilha UTC do date-only ISO.
  return new Date(y, mo - 1, d).toISOString();
}

/**
 * `Date` → `YYYY-MM-DD` no fuso LOCAL (para alimentar `<input type="date">` e `?date=`).
 * NÃO usar `date.toISOString().split('T')[0]` aqui: em fusos negativos, à noite, o ISO em UTC já
 * virou o dia seguinte e o formulário abria preenchido com amanhã.
 */
export function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
