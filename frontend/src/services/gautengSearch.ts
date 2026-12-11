/**
 * Gauteng-first destination search. Mapbox v6 handles formal addresses and
 * administrative areas; TomTom (optional) adds ZA-supported POIs and another
 * address index. Neither provider guarantees every informal landmark.
 *
 * Never silently replace a specific destination with a broad suburb centre.
 * Do not store provider search responses as a permanent local gazetteer.
 */
import { searchMapboxPlaces, townshipBlockQuery, matchesTownshipBlock } from "./mapboxSearch";

export interface SearchPlace {
  id: string;
  name: string;
  label: string;
  lat: number;
  lng: number;
  category?: string;
  source: "mapbox" | "tomtom";
}

interface SearchConfig {
  mapboxToken?: string;
  tomtomKey?: string;
  proximity?: { lat: number; lng: number } | null;
  signal?: AbortSignal;
}

interface TomTomResult {
  id?: string;
  type?: string;
  position?: { lat?: number; lon?: number };
  poi?: { name?: string };
  address?: {
    freeformAddress?: string;
    countryCode?: string;
    municipality?: string;
    municipalitySubdivision?: string;
  };
}

export const normalizedPlaceWords = (value: string): string[] =>
  value.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(street|str)\b/g, "st")
    .replace(/\b(road)\b/g, "rd")
    .replace(/\b(avenue)\b/g, "ave")
    .replace(/\b(extension)\b/g, "ext")
    .replace(/[^a-z0-9]+/g, " ")
    .trim().split(/\s+/).filter(Boolean);

/**
 * Require all meaningful input words to occur in the returned place.
 * Specifically prevents "Stefanos Amandasig" from becoming "Amandasig".
 */
export function matchesPlaceIntent(query: string, place: Pick<SearchPlace, "name" | "label" | "category">): boolean {
  const queryWords = normalizedPlaceWords(query)
    .filter(word => !["south", "africa", "gauteng", "za"].includes(word));
  if (!queryWords.length) return false;
  // A street centreline is not an individual house-number destination.
  if (/^\d+\b/.test(query.trim()) &&
      ["street", "place", "locality", "neighborhood", "district"].includes(place.category ?? "")) return false;
  const nameWords = normalizedPlaceWords(place.name);
  const resultWords = normalizedPlaceWords(place.name + " " + place.label);
  const everyWord = (words: string[]) => queryWords.every((word, index) =>
    words.some(candidate => candidate === word || (
      index === queryWords.length - 1 && word.length >= 2 && candidate.startsWith(word)
    )),
  );
  // Don't let a broad 'Sandton' neighborhood with 'City of Johannesburg'
  // in its context satisfy a request for the specific 'Sandton City' POI.
  if (queryWords.length > 1 &&
      ["district", "place", "locality", "neighborhood", "region"].includes(place.category ?? "")) {
    return everyWord(nameWords);
  }
  return everyWord(resultWords);
}

const canUseLocation = (p: { lat?: number; lon?: number } | undefined): p is {lat: number; lon: number} =>
  !!p && typeof p.lat === "number" && typeof p.lon === "number" &&
  Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
  Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

export function decodeTomTomResults(results: TomTomResult[]): SearchPlace[] {
  return results.flatMap((item): SearchPlace[] => {
    if (!canUseLocation(item.position) || item.address?.countryCode &&
        !["ZA", "ZAF"].includes(item.address.countryCode.toUpperCase())) return [];
    const name = item.poi?.name || item.address?.freeformAddress ||
      item.address?.municipalitySubdivision || item.address?.municipality;
    if (!name) return [];
    const label = [item.poi?.name, item.address?.freeformAddress].filter(Boolean).join(", ") || name;
    return [{
      id: "tomtom:" + (item.id || `${item.position.lat.toFixed(6)},${item.position.lon.toFixed(6)}`),
      name, label, lat: item.position.lat, lng: item.position.lon,
      category: item.type?.toLowerCase() === "poi" ? "poi" : item.type?.toLowerCase() || "place",
      source: "tomtom",
    }];
  });
}

export async function searchTomTomPlaces(
  query: string,
  config: Pick<SearchConfig, "tomtomKey" | "proximity" | "signal">,
): Promise<SearchPlace[]> {
  if (!config.tomtomKey?.trim() || query.length < 2) return [];
  const params = new URLSearchParams({
    key: config.tomtomKey.trim(),
    countrySet: "ZA",
    limit: "10",
    language: "en-ZA",
    typeahead: "true",
  });
  if (config.proximity &&
      Number.isFinite(config.proximity.lat) && Number.isFinite(config.proximity.lng) &&
      Math.abs(config.proximity.lat) <= 90 && Math.abs(config.proximity.lng) <= 180) {
    // Bias without a hard radius: a commuter in Pretoria may search Johannesburg.
    params.set("geobias", `point:${config.proximity.lat},${config.proximity.lng}`);
  }
  const response = await fetch(
    `https://api.tomtom.com/search/2/search/${encodeURIComponent(query)}.json?${params.toString()}`,
    { signal: config.signal },
  );
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error("Additional place-search key was rejected.");
    if (response.status === 429) throw new Error("Additional place search is busy.");
    throw new Error(`Additional place search failed (${response.status}).`);
  }
  const result = await response.json() as { results?: TomTomResult[] };
  return decodeTomTomResults(Array.isArray(result.results) ? result.results : []);
}

export async function searchGautengDestinations(
  input: string,
  config: SearchConfig,
): Promise<SearchPlace[]> {
  const query = input.trim().replace(/\s+/g, " ");
  if (query.length < 2) return [];
  if (query.length > 256 || query.split(/\s+/).length > 20 || query.includes(";")) {
    throw new Error("Use a shorter place name or street address.");
  }

  let mapbox: SearchPlace[] = [];
  let primaryError: unknown;
  if (config.mapboxToken) {
    try {
      mapbox = await searchMapboxPlaces(query, {
        token: config.mapboxToken,
        proximity: config.proximity,
        signal: config.signal,
      });
    } catch (error) {
      if (config.signal?.aborted) throw error;
      primaryError = error;
    }
  }

  const exactBlock = townshipBlockQuery(query);
  const filtered = (places: SearchPlace[]) => places.filter(place =>
    exactBlock ? matchesTownshipBlock(place, exactBlock) : matchesPlaceIntent(query, place),
  );
  const matched = filtered(mapbox);

  // Search a second ZA-supported index when Mapbox could not resolve the
  // actual named destination, or when its results are just broad geography.
  const strongAddress = matched.some(place => place.category === "address");
  const needsSecondProvider = !matched.length || (
    !strongAddress && normalizedPlaceWords(query).length > 1 &&
    matched.every(place => ["district","place","locality","neighborhood","street"].includes(place.category ?? ""))
  );

  let secondary: SearchPlace[] = [];
  if (needsSecondProvider && config.tomtomKey) {
    try {
      secondary = filtered(await searchTomTomPlaces(query, config));
    } catch (error) {
      if (config.signal?.aborted) throw error;
      if (!matched.length && primaryError) throw primaryError;
      if (!matched.length) throw error;
    }
  } else if (!matched.length && primaryError) {
    throw primaryError;
  }

  const combined = [...secondary, ...matched];
  const dedupe = new Set<string>();
  return combined.filter(place => {
    const key = [place.lat.toFixed(5), place.lng.toFixed(5), normalizedPlaceWords(place.name).join(" ")].join("|");
    if (dedupe.has(key)) return false;
    dedupe.add(key);
    return true;
  }).slice(0, 10);
}
