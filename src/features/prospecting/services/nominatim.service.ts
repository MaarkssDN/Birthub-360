import { fetchWithTimeout } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';
import type { PlaceCandidate, PlaceSearchResult } from './places.service.js';

const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org/search';

/**
 * Artefato de cópia (planilha/PDF/página): URL/query coladas em largura total ou com
 * caractere invisível ("ｈｔｔｐｓ://www.youtube.com/...", "São\u200b Paulo") não casam
 * o host real nem a busca, e só-invisível passava no `trim()` gastando rede numa
 * consulta fantasma. NFKC dobra fullwidth/NBSP e zero-width/BOM/hífen suave saem —
 * nenhum faz parte de URL, nome ou telefone reais; caixa e acento são preservados.
 * Só-invisível vale ausente.
 */
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .trim();
}

function cleanCopyTextOrUndefined(value: unknown): string | undefined {
  return cleanCopyText(value) || undefined;
}

const NOMINATIM_HEADERS = {
  'User-Agent': 'Birthub360/1.0 (commercial-prospecting; contact=local-app)',
  Accept: 'application/json',
};

interface NominatimAddress {
  city?: string;
  town?: string;
  village?: string;
  state?: string;
}

interface NominatimPlace {
  address?: NominatimAddress;
  extratags?: Record<string, string>;
  namedetails?: { name?: string };
  name?: string;
  display_name?: string;
  osm_type?: string;
  osm_id?: number;
  place_id?: number;
}

async function fetchNominatim(query: string, count: number): Promise<NominatimPlace[]> {
  const params = new URLSearchParams({
    q: query,
    format: 'json',
    addressdetails: '1',
    extratags: '1',
    namedetails: '1',
    limit: String(Math.min(Math.max(count, 1), 20)),
  });
  const res = await fetchWithTimeout(
    `${NOMINATIM_BASE_URL}?${params.toString()}`,
    {
      method: 'GET',
      headers: NOMINATIM_HEADERS,
    },
    10_000,
    ['nominatim.openstreetmap.org'],
  );

  if (!res.ok) {
    logger.error({ status: res.status }, 'Nominatim error');
    throw new Error(`Nominatim HTTP ${res.status}`);
  }

  const data: unknown = await res.json().catch(() => null);
  // Corpo fora do contrato (objeto de erro, HTML convertido) não derruba o chamador.
  return Array.isArray(data)
    ? data.filter((item): item is NominatimPlace => !!item && typeof item === 'object')
    : [];
}

/** Busca candidatos reais de empresas por categoria+região via OpenStreetMap Nominatim. */
export async function searchNominatimCandidates(
  query: string,
  count: number,
): Promise<PlaceCandidate[]> {
  const cleanedQuery = cleanCopyText(query);
  if (!cleanedQuery) return [];

  try {
    const data = await fetchNominatim(cleanedQuery, count);

    const seen = new Set<string>();
    const candidates: PlaceCandidate[] = [];
    for (const p of data) {
      const addr = p.address || {};
      const city = cleanCopyTextOrUndefined(addr.city || addr.town || addr.village);
      const state = cleanCopyTextOrUndefined(addr.state);
      const tags = p.extratags || {};
      const address = cleanCopyTextOrUndefined(p.display_name);
      const tradeName =
        cleanCopyText(p.namedetails?.name) ||
        cleanCopyText(p.name) ||
        cleanCopyText(address?.split(',')[0]);
      if (!tradeName) continue;
      const key = `${tradeName.toLowerCase()}|${(address || '').toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({
        tradeName,
        address,
        city,
        state,
        rating: undefined,
        userRatingCount: undefined,
        phone: cleanCopyTextOrUndefined(tags.phone || tags['contact:phone']),
        website: cleanCopyTextOrUndefined(tags.website || tags['contact:website']),
      } satisfies PlaceCandidate);
    }
    return candidates;
  } catch {
    logger.error({ provider: 'nominatim' }, 'Nominatim discovery failed');
    throw new Error('Nominatim indisponível durante a consulta');
  }
}

/** Busca um estabelecimento específico usando somente dados abertos do OpenStreetMap. */
export async function searchNominatimPlace(
  companyName: string,
  locationStr: string,
): Promise<PlaceSearchResult | null> {
  const cleanedCompany = cleanCopyText(companyName);
  const query = `${cleanedCompany} ${cleanCopyText(locationStr)}`.trim();
  if (!query) return null;

  try {
    const [place] = await fetchNominatim(query, 1);
    if (!place) return null;

    const tags = place.extratags || {};
    const formattedAddress = cleanCopyTextOrUndefined(place.display_name);
    return {
      id: `osm:${cleanCopyText(place.osm_type) || 'place'}:${place.osm_id || place.place_id}`,
      displayName:
        cleanCopyText(place.namedetails?.name) ||
        cleanCopyText(place.name) ||
        cleanCopyText(formattedAddress?.split(',')[0]) ||
        cleanedCompany,
      formattedAddress,
      nationalPhoneNumber: cleanCopyTextOrUndefined(tags.phone || tags['contact:phone']),
      websiteUri: cleanCopyTextOrUndefined(tags.website || tags['contact:website']),
    };
  } catch (error: any) {
    logger.error({ err: error, companyName, locationStr }, 'Error searching Nominatim place');
    return null;
  }
}
