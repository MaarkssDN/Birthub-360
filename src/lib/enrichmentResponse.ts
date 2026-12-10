/**
 * Os endpoints `POST /{companies,contacts,leads}/:id/enrich` respondem 202
 * `{ success: true, data: { status: 'processing' } }` quando a cadeia de enriquecimento passa do
 * orçamento síncrono (8 s): o trabalho continua no servidor e os dados AINDA NÃO mudaram. A UI
 * não pode anunciar "enriquecido com sucesso" nesse caso. (`apiFetch` já desembrulha `data`.)
 */
export const ENRICHMENT_PROCESSING_MESSAGE =
  'Enriquecimento em andamento. Os dados serão atualizados em instantes — recarregue em alguns segundos.';

export function isEnrichmentProcessing(result: unknown): boolean {
  if (!result || typeof result !== 'object') return false;
  const r = result as { status?: unknown; id?: unknown };
  return r.status === 'processing' && r.id === undefined;
}
