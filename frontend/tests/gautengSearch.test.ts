import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeTomTomResults, matchesPlaceIntent, searchGautengDestinations,
  searchTomTomPlaces,
} from "../src/services/gautengSearch";

const feature = (name: string, kind = "place", lat = -25.7, lng = 28.2) => ({
  geometry: { type: "Point", coordinates: [lng, lat] },
  properties: { mapbox_id: "mapbox:" + name, name, place_formatted: "Gauteng, South Africa", feature_type: kind },
});
const providerResult = (name: string, area = "Amandasig", lat = -25.6, lon = 28.1) => ({
  id: "tomtom-fixture",
  type: "POI", poi: { name }, position: { lat, lon },
  address: { freeformAddress: area + ", Gauteng, South Africa", countryCode: "ZA" },
});
const proxyPlace = (name: string, area = "Amandasig", lat = -25.6, lng = 28.1) => ({
  id: "tomtom:fixture", source: "tomtom", name,
  label: name + ", " + area + ", Gauteng, South Africa",
  lat, lng, category: "poi",
});
const mapboxResponse = (features: unknown[]) => ({ ok: true, json: async () => ({ features }) });
const proxyResponse = (places: unknown[]) => ({ ok: true, json: async () => ({ places }) });
afterEach(() => vi.unstubAllGlobals());

describe("Gauteng precise destination matching", () => {
  it("does not mistake Amandasig suburb for a Stefanos venue", () => {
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
  it("keeps township extensions and numbered addresses distinct", () => {
    expect(matchesPlaceIntent("Soshanguve Ext 4", {
      name: "Soshanguve Extension 4", label: "Soshanguve, Gauteng", category: "neighborhood",
    })).toBe(true);
    expect(matchesPlaceIntent("14 Main St Brakpan", {
      name: "Main St", label: "14 Main St Brakpan, Gauteng", category: "street",
    })).toBe(false);
    expect(matchesPlaceIntent("14 Main St Brakpan", {
      name: "14 Main Street, Brakpan", label: "Gauteng, South Africa", category: "address",
    })).toBe(true);
  });
});

describe("server-side South African search fallback", () => {
  it("sends only the text and location to the Pulse proxy, never an API key", async () => {
    const fetcher = vi.fn().mockResolvedValue(proxyResponse([proxyPlace("Stefanos")]));
    vi.stubGlobal("fetch", fetcher);
    const results = await searchTomTomPlaces("Stefanos Amandasig", {
      proximity: { lat: -25.6, lng: 28.1 },
    });
    const [uri, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(uri).toBe("/api/places/search");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      q: "Stefanos Amandasig", lat: -25.6, lng: 28.1,
    });
    expect(JSON.stringify(init)).not.toContain("tomtomKey");
    expect(results[0]).toMatchObject({source:"tomtom", name:"Stefanos"});
  });
  it("finds POIs using the secondary backend when Mapbox returns only a suburb", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(mapboxResponse([feature("Amandasig", "neighborhood")]))
      .mockResolvedValueOnce(proxyResponse([proxyPlace("Stefanos")]));
    vi.stubGlobal("fetch", fetcher);
    const result = await searchGautengDestinations("Stefanos Amandasig", {
      mapboxToken: "pk.mapbox-test", useTomTomProxy: true,
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("Stefanos");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("does not call secondary service when proxy flag is disabled", async () => {
    const fetcher = vi.fn().mockResolvedValue(mapboxResponse([feature("Amandasig", "neighborhood")]));
    vi.stubGlobal("fetch", fetcher);
    const result = await searchGautengDestinations("Stefanos Amandasig", {
      mapboxToken: "pk.test", useTomTomProxy: false,
    });
    expect(result).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("avoids proxy requests for an exact matching formal address", async () => {
    const fetcher = vi.fn().mockResolvedValue(mapboxResponse([
      feature("14 Main Street, Brakpan", "address", -26.23, 28.36),
    ]));
    vi.stubGlobal("fetch", fetcher);
    const result = await searchGautengDestinations("14 Main Street Brakpan", {
      mapboxToken: "pk.test", useTomTomProxy: true,
    });
    expect(result[0]?.name).toContain("14 Main Street");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects out-of-country responses from the decoding layer", () => {
    expect(decodeTomTomResults([
      {...providerResult("Stefanos"),address:{countryCode:"US",freeformAddress:"Outside SA"}},
      {...providerResult("Stefanos"),position:{lat:99,lon:28.2}},
    ])).toEqual([]);
  });
  it("never invents a township centre when both providers find nothing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(mapboxResponse([]))
      .mockResolvedValueOnce(proxyResponse([])));
    expect(await searchGautengDestinations("Unknown Place Soshanguve", {
      mapboxToken: "pk.test", useTomTomProxy:true,
    })).toEqual([]);
  });
  it("works without Mapbox when the proxy is enabled", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(proxyResponse([proxyPlace("Stefanos")])));
    expect((await searchGautengDestinations("Stefanos Amandasig", {
      useTomTomProxy: true,
    }))[0]?.source).toBe("tomtom");
  });
  it("preserves exact township blocks across both providers", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(mapboxResponse([feature("Block Street", "street")]))
      .mockResolvedValueOnce(mapboxResponse([]))
      .mockResolvedValueOnce(mapboxResponse([]))
      .mockResolvedValueOnce(proxyResponse([proxyPlace("Mabopane Block U", "Mabopane")])));
    const result = await searchGautengDestinations("Mabopane Block U", {
      mapboxToken: "pk.test", useTomTomProxy: true,
    });
    expect(result[0]?.name).toBe("Mabopane Block U");
  });
});

describe("Gauteng geography — mocked sources, not proof of live provider coverage", () => {
  it.each([
    ["Johannesburg", "Diepsloot"],
    ["Tshwane", "Mabopane"],
    ["Ekurhuleni", "Tembisa"],
    ["West Rand", "Randfontein"],
    ["Sedibeng", "Vereeniging"],
  ])("%s fixture can return a precise search result", async (_region, term) => {
    const fetcher = vi.fn().mockResolvedValue(mapboxResponse([feature(term)]));
    vi.stubGlobal("fetch", fetcher);
    const results = await searchGautengDestinations(term, { mapboxToken: "pk.test" });
    expect(results[0]?.name).toBe(term);
    expect(new URL(fetcher.mock.calls[0]![0] as string).searchParams.get("country")).toBe("za");
  });
});
