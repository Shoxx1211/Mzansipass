import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeTomTomResults,
  matchesPlaceIntent,
  searchGautengDestinations,
  searchTomTomPlaces,
} from "../src/services/gautengSearch";

const feature = (name: string, kind = "place", lat = -25.7, lng = 28.2) => ({
  geometry: { type: "Point", coordinates: [lng, lat] },
  properties: { mapbox_id: "mapbox:" + name, name, place_formatted: "Gauteng, South Africa", feature_type: kind },
});
const tomtom = (name: string, area = "Amandasig", lat = -25.6, lon = 28.1) => ({
  id: "tomtom-fixture",
  type: "POI",
  poi: { name },
  position: { lat, lon },
  address: { freeformAddress: area + ", Gauteng, South Africa", countryCode: "ZA" },
});
const mapboxResponse = (features: unknown[]) => ({ ok: true, json: async () => ({ features }) });
const tomtomResponse = (results: unknown[]) => ({ ok: true, json: async () => ({ results }) });
afterEach(() => vi.unstubAllGlobals());

describe("Gauteng precise destination matching", () => {
  it("does not mistake Amandasig suburb for a specific Stefanos venue", () => {
    expect(matchesPlaceIntent("Stefanos Amandasig", {
      name: "Amandasig", label: "Amandasig, City of Tshwane", category: "neighborhood",
    })).toBe(false);
    expect(matchesPlaceIntent("Stefanos Amandasig", {
      name: "Stefanos", label: "Stefanos, Amandasig", category: "poi",
    })).toBe(true);
  });
  it("does not convert Sandton City into a broad Sandton suburb", () => {
    expect(matchesPlaceIntent("Sandton City", {
      name: "Sandton", label: "Sandton, City of Johannesburg, Gauteng", category: "place",
    })).toBe(false);
    expect(matchesPlaceIntent("Sandton City", {
      name: "Sandton City", label: "Sandton City, Johannesburg", category: "poi",
    })).toBe(true);
  });
  it("supports incomplete typed prefixes without accepting unrelated names", () => {
    expect(matchesPlaceIntent("Stef", {
      name: "Stefanos", label: "Stefanos, Amandasig", category: "poi",
    })).toBe(true);
    expect(matchesPlaceIntent("Stefanos Aman", {
      name: "Stefanos", label: "Stefanos, Amandasig", category: "poi",
    })).toBe(true);
    expect(matchesPlaceIntent("Stefanos Aman", {
      name: "Amandasig", label: "City of Tshwane", category: "neighborhood",
    })).toBe(false);
  });
  it("keeps township extensions and addresses distinct", () => {
    expect(matchesPlaceIntent("Soshanguve Ext 4", {
      name: "Soshanguve Extension 4", label: "Soshanguve, Gauteng", category: "neighborhood",
    })).toBe(true);
    expect(matchesPlaceIntent("14 Main St Brakpan", {
      name: "Main Street", label: "Main Street, Brakpan", category: "street",
    })).toBe(false);
    expect(matchesPlaceIntent("14 Main St Brakpan", {
      name: "Main St", label: "14 Main St Brakpan, Gauteng", category: "street",
    })).toBe(false);
    expect(matchesPlaceIntent("14 Main St Brakpan", {
      name: "14 Main Street, Brakpan", label: "Gauteng, South Africa", category: "address",
    })).toBe(true);
  });
});

describe("South African POI fallback", () => {
  it("uses ZA-restricted TomTom search and adds a proximity bias without narrowing radius", async () => {
    const fetcher = vi.fn().mockResolvedValue(tomtomResponse([tomtom("Stefanos")]));
    vi.stubGlobal("fetch", fetcher);
    const results = await searchTomTomPlaces("Stefanos Amandasig", {
      tomtomKey: "test-key", proximity: { lat: -25.6, lng: 28.1 },
    });
    const url = new URL(fetcher.mock.calls[0]![0] as string);
    expect(url.pathname).toContain("/search/2/search/Stefanos");
    expect(url.searchParams.get("countrySet")).toBe("ZA");
    expect(url.searchParams.get("geobias")).toBe("point:-25.6,28.1");
    expect(url.searchParams.has("radius")).toBe(false);
    expect(results[0]).toMatchObject({ source: "tomtom", name: "Stefanos", category: "poi" });
  });
  it("checks POIs from a second ZA-supported provider when Mapbox returns only a suburb", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(mapboxResponse([feature("Amandasig", "neighborhood")]))
      .mockResolvedValueOnce(tomtomResponse([tomtom("Stefanos")]));
    vi.stubGlobal("fetch", fetcher);
    const result = await searchGautengDestinations("Stefanos Amandasig", {
      mapboxToken: "pk.mapbox-test", tomtomKey: "tomtom-test",
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("Stefanos");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("avoids second-provider requests for a clearly matching house number", async () => {
    const fetcher = vi.fn().mockResolvedValue(mapboxResponse([
      feature("14 Main Street, Brakpan", "address", -26.23, 28.36),
    ]));
    vi.stubGlobal("fetch", fetcher);
    const result = await searchGautengDestinations("14 Main Street Brakpan", {
      mapboxToken: "pk.test", tomtomKey: "optional",
    });
    expect(result[0]?.name).toBe("14 Main Street, Brakpan, Gauteng, South Africa");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects points outside South Africa when provider country code differs", () => {
    const result = decodeTomTomResults([
      {...tomtom("Stefanos"), address: { countryCode: "US", freeformAddress: "Outside SA" }},
      {...tomtom("Stefanos"), position: { lat: 99, lon: 28.2 }},
    ]);
    expect(result).toEqual([]);
  });
  it("never inserts an unsourced township centre when both indexes are empty", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(mapboxResponse([]))
      .mockResolvedValueOnce(tomtomResponse([])));
    expect(await searchGautengDestinations("Specific Unknown Place Soshanguve", {
      mapboxToken: "pk.test", tomtomKey: "test-key",
    })).toEqual([]);
  });
  it("can search the alternate ZA provider when Mapbox has not been configured", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(tomtomResponse([tomtom("Stefanos")])));
    expect((await searchGautengDestinations("Stefanos Amandasig", {
      tomtomKey: "test-key",
    }))[0]?.source).toBe("tomtom");
  });
  it("never bypasses exact Mabopane block intent with an unrelated town pin", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(mapboxResponse([
      feature("Block Street", "street", -25.5, 28.1),
    ])).mockResolvedValueOnce(mapboxResponse([])).mockResolvedValueOnce(mapboxResponse([]))
      .mockResolvedValueOnce(tomtomResponse([tomtom("Mabopane Block U", "Mabopane")])));
    const result = await searchGautengDestinations("Mabopane Block U", {
      mapboxToken: "pk.test", tomtomKey: "test-key",
    });
    expect(result[0]?.name).toBe("Mabopane Block U");
    expect(result.some(item => item.name === "Block Street")).toBe(false);
  });
});

describe("five Gauteng municipal search zones — mock fixtures, NOT real-data coverage", () => {
  it.each([
    ["Johannesburg", "Diepsloot"],
    ["Tshwane", "Mabopane"],
    ["Ekurhuleni", "Tembisa"],
    ["West Rand", "Randfontein"],
    ["Sedibeng", "Vereeniging"],
  ])("%s candidate is searchable when provider returns the specific name", async (_region, term) => {
    const fetcher = vi.fn().mockResolvedValue(mapboxResponse([feature(term)]));
    vi.stubGlobal("fetch", fetcher);
    const result = await searchGautengDestinations(term, { mapboxToken: "pk.test" });
    expect(result[0]?.name).toBe(term);
    expect(new URL(fetcher.mock.calls[0]![0] as string).searchParams.get("country")).toBe("za");
    vi.unstubAllGlobals();
  });
});
