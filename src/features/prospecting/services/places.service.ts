import { getPaidProspectingKey } from '../../../config/prospecting-integrations.js';
import { fetchWithProviderRetry } from '../../../lib/enrichment/providerFetch.js';
import { logger } from '../../../lib/logger.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

/**
 * Artefato de cópia (planilha/PDF/página): query/nome colados em largura total ou com
 * caractere invisível consultavam fantasma no Google Places gastando chamada billable,
 * e só-invisível passava no `trim()` gastando igual. NFKC dobra fullwidth/NBSP e
 * zero-width/BOM/hífen suave saem — nenhum faz parte de nome, endereço, telefone ou
 * URL reais; caixa e acento são preservados. Só-invisível vale ausente. Mesmo padrão
 * de GitHub (64)/YouTube+Nominatim (65)/Hunter (66).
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

export interface PlaceCandidate {
  tradeName: string;
  address?: string;
  city?: string;
  state?: string;
  rating?: number;
  userRatingCount?: number;
  phone?: string;
  website?: string;
}

interface GooglePlaceAddressComponent {
  types?: string[];
  longText?: string;
  shortText?: string;
}

interface GooglePlaceResult {
  displayName?: { text?: string };
  formattedAddress?: string;
  addressComponents?: GooglePlaceAddressComponent[];
  rating?: number;
  userRatingCount?: number;
  nationalPhoneNumber?: string;
  websiteUri?: string;
}

interface GooglePlacesTextSearchResponse {
  places?: GooglePlaceResult[];
}

/** Busca candidatos reais de empresas por categoria+região (ex: "Transportadora em Rio de Janeiro") via Google Places (New) Text Search. */
export async function searchGooglePlacesCandidates(
  query: string,
  count: number,
): Promise<PlaceCandidate[]> {
  const cleanQuery = cleanCopyText(query);
  if (!cleanQuery) return [];
  const apiKey = getPaidProspectingKey('GOOGLE_MAPS_API_KEY');
  // 409 (não 500): chave do provedor ausente é configuração do ambiente, não falha do servidor.
  if (!apiKey) throw new AppError('Google Places não configurado', 409);

  try {
    const res = await fetchWithProviderRetry(
      'https://places.googleapis.com/v1/places:searchText',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.websiteUri,places.addressComponents',
        },
        body: JSON.stringify({
          textQuery: cleanQuery,
          languageCode: 'pt-BR',
          maxResultCount: Math.min(Math.max(count, 1), 20),
        }),
      },
      {
        timeoutMs: 12_000,
        providerName: 'GooglePlaces-TextSearch',
        billable: true,
        allowedHosts: ['places.googleapis.com'],
      },
    );

    if (!res.ok) {
      logger.error({ status: res.status }, 'Google Places discovery failed');
      throw new Error(`Google Places HTTP ${res.status}`);
    }

    const data = (await res.json()) as GooglePlacesTextSearchResponse;
    const places = (Array.isArray(data?.places) ? data.places : []).filter(
      (p) => !!p && typeof p === 'object',
    );
    const asString = (value: unknown): string | undefined =>
      typeof value === 'string' && value ? value : undefined;
    const asNumber = (value: unknown): number | undefined =>
      typeof value === 'number' && Number.isFinite(value) ? value : undefined;

    return places.map((p) => {
      const components = (Array.isArray(p.addressComponents) ? p.addressComponents : []).filter(
        (c) => !!c && typeof c === 'object' && Array.isArray(c.types),
      );
      const city = asString(
        components.find((c) => c.types?.includes('administrative_area_level_2'))?.longText,
      );
      const state = asString(
        components.find((c) => c.types?.includes('administrative_area_level_1'))?.shortText,
      );
      return {
        tradeName: asString(p.displayName?.text) || 'Empresa sem nome',
        address: asString(p.formattedAddress),
        city,
        state,
        rating: asNumber(p.rating),
        userRatingCount: asNumber(p.userRatingCount),
        phone: asString(p.nationalPhoneNumber),
        website: asString(p.websiteUri),
    const seen = new Set<string>();
    const candidates: PlaceCandidate[] = [];
    for (const p of places) {
      const tradeName = cleanCopyText(p.displayName?.text);
      // Nome só-invisível é candidato fantasma — não vira "Empresa sem nome".
      if (!tradeName) continue;
      const components = p.addressComponents || [];
      const candidate = {
        tradeName,
        address: cleanCopyTextOrUndefined(p.formattedAddress),
        city: cleanCopyTextOrUndefined(
          components.find((c) => c.types?.includes('administrative_area_level_2'))?.longText,
        ),
        state: cleanCopyTextOrUndefined(
          components.find((c) => c.types?.includes('administrative_area_level_1'))?.shortText,
        ),
        rating: p.rating,
        userRatingCount: p.userRatingCount,
        phone: cleanCopyTextOrUndefined(p.nationalPhoneNumber),
        website: cleanCopyTextOrUndefined(p.websiteUri),
      } satisfies PlaceCandidate;
      // Mesma empresa nas duas grafias conta uma vez.
      const key = `${tradeName.toLowerCase()}|${(candidate.address || candidate.phone || candidate.city || '').toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(candidate);
    }
    return candidates;
  } catch {
    logger.error({ provider: 'googlePlaces' }, 'Google Places discovery failed');
    throw new Error('Google Places indisponível durante a consulta');
  }
}

export interface PlaceSearchResult {
  id: string;
  displayName: string;
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  businessHours?: unknown;
  error?: string;
}

export interface PlaceSearchOutcome {
  place: PlaceSearchResult | null;
  /** Preenchido só quando a chamada de fato falhou (HTTP não-ok após retry, timeout, rede) —
   * distingue "provider respondeu que não existe esse lugar" de "provider quebrou/não respondeu",
   * que `searchGooglePlace` (mantido por compatibilidade com os chamadores existentes) não
   * consegue expressar porque devolve `null` nos dois casos. */
  error?: string;
}

/**
 * Mesma busca de `searchGooglePlace`, mas nunca faz o chamador confundir "não achamos esse lugar"
 * com "a Google Places quebrou" — usado por `enrichmentCascade.service.ts`, que precisa registrar
 * essa diferença no `EnrichmentLog` em vez de tratar as duas como sucesso silencioso.
 */
export async function searchGooglePlaceDetailed(
  companyName: string,
  locationStr: string,
): Promise<PlaceSearchOutcome> {
  const apiKey = getPaidProspectingKey('GOOGLE_MAPS_API_KEY');
  if (!apiKey) return { place: null };

  const cleanCompanyName = cleanCopyText(companyName);
  const query = [cleanCompanyName, cleanCopyText(locationStr)].filter(Boolean).join(' ');
  if (!query) return { place: null };

  try {
    const res = await fetchWithProviderRetry(
      'https://places.googleapis.com/v1/places:searchText',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.websiteUri,places.regularOpeningHours',
        },
        body: JSON.stringify({
          textQuery: query,
          languageCode: 'pt-BR',
        }),
      },
      {
        timeoutMs: 12_000,
        providerName: 'GooglePlaces-Search',
        billable: true,
        allowedHosts: ['places.googleapis.com'],
      },
    );

    if (!res.ok) {
      logger.error({ status: res.status }, 'Google Places API error');
      return { place: null, error: `Google Places HTTP ${res.status}` };
    }

    const data = await res.json();
    const places = (Array.isArray(data?.places) ? data.places : []).filter(
      (p: unknown) => !!p && typeof p === 'object',
    );

    if (places.length === 0) {
      return { place: null };
    }

    // Retorna o primeiro resultado válido (maior relevância)
    const p = places[0];
    const asString = (value: unknown): string | undefined =>
      typeof value === 'string' && value ? value : undefined;
    const asNumber = (value: unknown): number | undefined =>
      typeof value === 'number' && Number.isFinite(value) ? value : undefined;

    return {
      place: {
        id: asString(p.id) || '',
        displayName: asString(p.displayName?.text) || companyName,
        formattedAddress: asString(p.formattedAddress),
        rating: asNumber(p.rating),
        userRatingCount: asNumber(p.userRatingCount),
        nationalPhoneNumber: asString(p.nationalPhoneNumber),
        websiteUri: asString(p.websiteUri),
        id: cleanCopyText(p.id),
        displayName: cleanCopyText(p.displayName?.text) || cleanCompanyName,
        formattedAddress: cleanCopyTextOrUndefined(p.formattedAddress),
        rating: p.rating,
        userRatingCount: p.userRatingCount,
        nationalPhoneNumber: cleanCopyTextOrUndefined(p.nationalPhoneNumber),
        websiteUri: cleanCopyTextOrUndefined(p.websiteUri),
        businessHours: p.regularOpeningHours,
      },
    };
  } catch {
    logger.error({ provider: 'googlePlaces' }, 'Error fetching Google Place');
    return {
      place: null,
      error: 'Falha ao consultar Google Places',
    };
  }
}

/** Mantido para os chamadores existentes (`enrichment.service.ts`) que só precisam do resultado
 * (não distinguem "não achou" de "provider falhou") — ver `searchGooglePlaceDetailed` acima para
 * quem precisa dessa distinção. */
export async function searchGooglePlace(
  companyName: string,
  locationStr: string,
): Promise<PlaceSearchResult | null> {
  const { place } = await searchGooglePlaceDetailed(companyName, locationStr);
  return place;
}
