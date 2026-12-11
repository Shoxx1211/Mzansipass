# Pulse Gauteng destination coverage — search implementation and release checklist

## Product guarantee (truthful)

**Findability is not transit coverage.** An address may be found without any verified taxi, bus or train link. Pulse must keep the **destination coordinate** separate from **operator-specific boarding, alighting and transfer evidence**.

The current search tries Mapbox Geocoding v6 for formal addresses and administrative places; if the named destination is missing or only a broad place is found, it can search a second index using TomTom Fuzzy Search **through the first-party Flask proxy** when `VITE_TOMTOM_PROXY_ENABLED=true` is compiled into the app and `TOMTOM_API_KEY` is configured privately on Render. The client never receives the TomTom credential; a successful build does not prove the real provider accepts it. An exact user-supplied `latitude, longitude` remains the alternative for places not indexed online.

**Source documentation (verified December 2026):**
- Mapbox v6 https://docs.mapbox.com/api/search/geocoding/
- Mapbox Search Box https://docs.mapbox.com/api/search/search-box/ — currently documents Search Box availability in US/Canada/Europe, not South Africa.
- TomTom fuzzy search https://docs.tomtom.com/search-api/documentation/search-service/fuzzy-search
- TomTom market coverage https://docs.tomtom.com/search-api/documentation/product-information/market-coverage — lists South Africa (ZA).

## Existing features changed

- **No broad-centre substitution:** Specific text such as `Stefanos Amandasig`, `Sandton City`, or a numbered address cannot be silently resolved to Amandasig/Sandton/city centre.
- **Prefix autocomplete:** Partial typed place names are allowed, without abandoning specificity.
- **Optional national POI fallback:** TomTom South Africa search on the last resort path, with ZA country restriction, and location bias without a local-radius restriction.
- **Precise journey gate:** Destination must resolve to coordinates before a journey can be planned. A hardcoded suburb-centre lookup and a remembered text label are not accurate coordinates.
- **Privacy/data terms:** Do not persist third-party geocoder coordinates as a local address index. Recent searches keep the text the commuter typed and must re-resolve. A future licensed saved-places implementation needs a rights review.
- **Richer township coverage:** Explicit Mabopane/Soshanguve blocks remain protected from generic road-name matches; the alternate index is also filtered for the requested block.

## Provider activation checklist

1. Set `VITE_MAPBOX_TOKEN` (existing key, Geocoding v6). Confirm live address requests function in the installed APK.
2. For improved South African POI search, create a TomTom developer account and verify the plan's allowed usage, pricing, query quotas, CORS and SDK/mobile requirements. Configure only `TOMTOM_API_KEY` in the Render backend environment. Never set `VITE_TOMTOM_KEY`: browser/Vite variables are client-visible, including inside Android APKs. The Flask backend proxy at `/api/places/search` uses the credential server-side. Pilot quotas are enforced per worker/IP in memory; public launch requires shared rate limits, an abuse gateway, server monitoring and an explicit billing cap.
3. Check Mapbox and TomTom terms for attribution, display on third-party maps, caching, storage and licensing. Do not bulk-import commercial provider response datasets into the verified boarding database.
4. In Android/PWA builds, `VITE_TOMTOM_PROXY_ENABLED=true` enables only calls to the Pulse backend. It never exposes a provider key. A green CI build proves code behaviour, **not** that live TomTom queries succeed. The Render deployment must contain both the Flask endpoint and the server-side key before enabling this feature.
5. Review telemetry and POPIA: measure aggregate success/failure rates without automatically uploading identifying journey histories, raw GPS traces, or free-text searches to another AI product.

## Five-region real-device test matrix

These are **sample test queries**, not claims that the provider indexes or routes are correct. Test actual street numbers and establishments supplied by local testers, not invented addresses.

| Region | Test localities | Findable types |
| --- | --- | --- |
| Johannesburg | Soweto, Diepsloot, Alexandra, Orange Farm, Randburg, Braamfontein | exact home/shop addresses, hospitals, clinics, township streets |
| Tshwane | Mabopane, Soshanguve, Mamelodi, Atteridgeville, Pretoria CBD, Centurion | named blocks/extensions, schools, rank entrances, addresses |
| Ekurhuleni | Tembisa, Benoni, Boksburg, Germiston, Kempton Park, Brakpan | business POIs, malls, industrial addresses, stations |
| West Rand | Krugersdorp, Randfontein, Carletonville, Kagiso | home addresses, informal-area landmarks, taxi ranks |
| Sedibeng | Vereeniging, Vanderbijlpark, Heidelberg, Meyerton, Sebokeng | addresses, schools, community facilities, transport stops |

**Pilot scoring sheet fields:** query (supplied by tester), provider, source result text, chosen exact match yes/no, correct mapped pin yes/no, error distance to trusted on-site pin (metres), suburb mismatch yes/no, search response duration, fallback chosen (coordinate or landmark), commuter feedback. Do not save private home locations in public GitHub test fixtures.

## Pilot acceptance targets (to verify, not achieved)

- At least **30 distinct destination queries per region**, diverse formal/informal addresses and POIs; minimum 150 queries across Gauteng.
- >= **95% correct destination selection** in the human-labelled sample; record unmatched places honestly instead of treating nearby suburbs as success.
- **Zero** cases where a specific house number, township block or named POI silently resolves to an unrelated broad area.
- Responsive search on real entry-level Android devices, including no-network messaging and a coordinate fallback.
- Operator route boarding data verified **separately**, per route, direction and stop; never infer a public-transport service from the destination pin alone.
- Cross-device Android regression including background GPS, map search, leg transfer warnings and actual-vs-estimated fares.

## CI

```bash
node --test scripts/boarding-evidence/*.test.mjs
node scripts/boarding-evidence/check.mjs --check
PYTHONPATH=MzansiPass-fullstack/backend python -m unittest discover -s MzansiPass-fullstack/backend/tests -p 'test_tomtom_places.py'
cd frontend && npm ci && npm test -- --run && npm run build
```

Synthetic unit-test fixtures cover the five municipal regions, but **do not prove real provider data completeness**. Live-provider tests must be done after credentials and cost controls are ready.
