export interface ParsedCitationId {
  documentId: string;
  documentVersion: number;
  chunkIndex: number;
  contentHash: string;
}

/** Formato emitido pela busca: `${documentId}:v${versão}:${chunkIndex}:${hash}`. */
export function parseCitationId(citationId: string): ParsedCitationId | null {
  const parts = citationId.trim().split(':');
  if (parts.length !== 4) return null;
  const [documentId, rawVersion, rawChunkIndex, contentHash] = parts;
  if (!documentId || !/^v\d+$/.test(rawVersion) || !/^\d+$/.test(rawChunkIndex)) return null;
  if (!/^[a-f0-9]{32,64}$/i.test(contentHash)) return null;
  const documentVersion = Number(rawVersion.slice(1));
  const chunkIndex = Number(rawChunkIndex);
  if (!Number.isSafeInteger(documentVersion) || documentVersion < 1) return null;
  if (!Number.isSafeInteger(chunkIndex) || chunkIndex < 0) return null;
  return { documentId, documentVersion, chunkIndex, contentHash: contentHash.toLowerCase() };
}

export type CitationResolutionStatus = 'current' | 'superseded' | 'not_found' | 'invalid';

export function citationStatus(
  parsed: ParsedCitationId,
  current: { documentVersion: number; contentHash: string } | null,
): CitationResolutionStatus {
  if (!current) return 'not_found';
  return current.documentVersion === parsed.documentVersion &&
    current.contentHash.toLowerCase() === parsed.contentHash
    ? 'current'
    : 'superseded';
}
