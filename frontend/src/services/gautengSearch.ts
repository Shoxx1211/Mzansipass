/**
 * Gauteng-first destination search. Mapbox v6 handles formal addresses and
 * administrative areas; TomTom (optional) adds ZA-supported POIs and another
 * address index. Neither provider guarantees every informal landmark.
 *
 * Never silently replace a specific destination with a broad suburb centre.
 * Do not store provider search responses as a permanent local gazetteer.
 */
import { searchMapboxPlaces, townshipBlockQuery, matchesTownshipBlock } from "./mapboxSearch";
import { Capacitor, CapacitorHttp } from "@capacitor/core";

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
  useTomTomProxy?: boolean;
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

/** Search through the first-party Flask backend: API keys never enter the APK. */
export async function searchTomTomPlaces(
  query: string,
  config: Pick<SearchConfig, "proximity" | "signal">,
): Promise<SearchPlace[]> {
  if (query.trim().length < 3) return [];
  if (config.signal?.aborted) throw new DOMException("Aborted", "AbortError");

  const body = {
    q: query,
    ...(config.proximity && Number.isFinite(config.proximity.lat) &&
      Number.isFinite(config.proximity.lng)
      ? { lat: config.proximity.lat, lng: config.proximity.lng }
      : {}),
  };
  let responseData: unknown;
  if (Capacitor.isNativePlatform()) {
    // Native WebViews cannot reach Render using a relative /api address.
    // The native HTTP bridge also avoids depending on WebView CORS support.
    const root = import.meta.env["VITE_NATIVE_AUTH_API_BASE_URL"] ||
      "https://pulse-commuter-beta.onrender.com/api";
    const result = await CapacitorHttp.request({
      method: "POST",
      url: root.replace(/\\/$/, "") + "/places/search",
      headers: { "Content-Type": "application/json" },
      data: body,
      connectTimeout: 6000,
      readTimeout: 7500,
    });
    if (result.status < 200 || result.status >= 300) {
      throw new Error(result.status === 429
        ? "Search is busy. Please try again." : "Additional place search is unavailable.");
    }
    responseData = typeof result.data === "string" ? JSON.parse(result.data) as unknown : result.data;
  } else {
    const response = await fetch("/api/places/search", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: config.signal,
    });
    if (!response.ok) {
      throw new Error(response.status === 429
        ? "Search is busy. Please try again." : "Additional place search is unavailable.");
    }
    responseData = await response.json() as unknown;
  }
  if (config.signal?.aborted) throw new DOMException("Aborted", "AbortError");

  const raw = responseData && typeof responseData === "object"
    ? (responseData as { places?: unknown }).places : undefined;
  if (!Array.isArray(raw)) return [];
  return raw.filter((place): place is SearchPlace =>
    !!place && typeof place === "object" &&
    place.source === "tomtom" && typeof place.name === "string" &&
    typeof place.label === "string" &&
    typeof place.lat === "number" && Number.isFinite(place.lat) &&
    typeof place.lng === "number" && Number.isFinite(place.lng) &&
    place.lat >= -35 && place.lat <= -22 && place.lng >= 16 && place.lng <= 33,
  ).slice(0, 10);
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
  if (needsSecondProvider && config.useTomTomProxy) {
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
