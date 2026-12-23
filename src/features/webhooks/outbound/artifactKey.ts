/**
 * Chave do artefato de exportação e nome de download (Lia 29, lote 40).
 *
 * Relatório assíncrono vive em storage por chave: se a chave não carrega o
 * tenant de forma verificável, um jobId adivinhado/rocado lê o arquivo de
 * outro tenant; e nome de arquivo vindo do usuário sem sanitização é path
 * traversal (../) e header injection (CRLF no Content-Disposition). Aqui a
 * chave é construída e conferida no mesmo formato fechado.
 */

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function requireSegment(value: unknown, field: string): string {
  if (typeof value !== 'string' || !SEGMENT.test(value) || value.includes('..')) {
    throw new Error(`Export artifact ${field} is invalid`);
  }
  return value;
}

/** exports/<organizationId>/<jobId>/<filename> — tenant é o primeiro segmento, sempre. */
export function buildExportArtifactKey(input: {
  organizationId: string;
  jobId: string;
  filename: string;
}): string {
  const organizationId = requireSegment(input.organizationId, 'organizationId');
  const jobId = requireSegment(input.jobId, 'jobId');
  const filename = requireSegment(input.filename, 'filename');
  return `exports/${organizationId}/${jobId}/${filename}`;
}

/** Confere que a chave pertence ao tenant esperado; qualquer desvio falha fechado. */
export function assertExportArtifactKeyBelongsToTenant(
  key: string,
  organizationId: string,
): { jobId: string; filename: string } {
  const tenant = requireSegment(organizationId, 'organizationId');
  const parts = typeof key === 'string' ? key.split('/') : [];
  if (
    parts.length !== 4 ||
    parts[0] !== 'exports' ||
    parts[1] !== tenant ||
    !SEGMENT.test(parts[2]) ||
    !SEGMENT.test(parts[3]) ||
    parts[2].includes('..') ||
    parts[3].includes('..')
  ) {
    throw new Error('Export artifact key does not belong to tenant');
  }
  return { jobId: parts[2], filename: parts[3] };
}

/**
 * Content-Disposition seguro: nome exibido sem CRLF/aspas/barras, com fallback
 * ASCII — nome de relatório montado com dado do tenant não injeta header.
 */
export function exportContentDisposition(filename: string): string {
  const raw = typeof filename === 'string' ? filename : '';
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 128);
  const safe = cleaned.length > 0 && cleaned !== '.' && cleaned !== '..' ? cleaned : 'export.csv';
  return `attachment; filename="${safe}"`;
}
