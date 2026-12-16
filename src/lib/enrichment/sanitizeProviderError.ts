/**
 * Texto de erro de provider é ecoado em log/resposta/EnrichmentLog: mascarar
 * credenciais e PII que ele possa conter e limitar o tamanho.
 */
export function sanitizeProviderError(text: string, maxLength = 150): string {
  return text
    .replace(/(api[_-]?key|app[_-]?secret|authorization)[=:]\s*[^\s&"']+/gi, '$1=[redacted]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g, '[cnpj]')
    .replace(/\b\d{10,14}\b/g, '[numero]')
    .slice(0, maxLength);
}
