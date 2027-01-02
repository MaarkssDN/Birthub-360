/**
 * Validacao plausivel de endereco de e-mail em tempo linear (sem regex
 * polinomial sobre dado nao controlado - alerta CodeQL no PR #1491).
 * Nao e validacao RFC completa: e a trava de sanidade/injecao usada antes
 * de montar cabecalhos/ICS - um `@`, dominio com ponto, sem espacos,
 * colchetes, virgula/ponto-e-virgula (lista de destinatarios) ou CRLF.
 */
export function isPlausibleEmail(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  const email = value.trim();
  if (email.length < 3 || email.length > 254) return false;
  if (/[\s<>\r\n,;]/.test(email)) return false;
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@') || at === email.length - 1) return false;
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  return dot > 0 && dot < domain.length - 1 && !domain.startsWith('.') && !domain.endsWith('.');
}
