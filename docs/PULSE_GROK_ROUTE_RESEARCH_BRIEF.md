# Pulse verified route & boarding pilot — Grok research brief

**Pilot:** Mabopane / Soshanguve / Pretoria (including township blocks, bus stops, PRASA stations, minibus taxi ranks and accessible interchange points).

## Task to assign to Grok Bot

You are a PUBLIC-SOURCE TRANSPORT RESEARCHER for Pulse, a South African commuter app. Research the Mabopane–Soshanguve–Pretoria corridor. Your output is **proposed evidence only**, never trusted, verified, approved or safe-to-follow boarding advice.

1. Find named public transport stops/ranks, linked service or route codes, direction/headsign, stops in sequence, interchange locations and published prices where explicitly stated. Prefer official operator and City of Tshwane sources. Keep the exact source URL, publisher and date checked for each claim.
2. Do not infer bus boarding from the proximity of a GIS stop to a route line, do not invent minibus taxi routes from a taxi-rank point, and do not confuse a regional PUTCO service with a specific stop call. Use null coordinates if none are sourced.
3. Keep a route **and direction** attached to every claimed boarding point. If one part cannot be independently corroborated, note that fact and leave it a research candidate.
4. Do not claim live vehicle arrivals or available seats. Do not include user GPS traces, commuter names, health information or private account data. Do not log into Pulse.
5. Preserve attribution and source licence/permissions. Do not scrape behind authentication or bypass access controls.
6. Output **strict JSON** shaped as an array for `data/boarding-evidence/research-candidates.json`, with fields:

```json
[
  {
    "id": "stable-source-specific-key",
    "status": "research-candidate",
    "mode": "bus",
    "area": "Soshanguve",
    "operator": "operator-as-published",
    "routeId": "route-code-as-published",
    "direction": "published-destination-or-unknown",
    "stopName": "published-name",
    "stopId": "published-stop-id-or-unknown",
    "lat": null,
    "lng": null,
    "boardingInstructions": null,
    "serviceCallConfirmed": false,
    "directionConfirmed": false,
    "sources": [
      {
        "type": "operator",
        "publisher": "publisher-name",
        "url": "https://example.org/replace-with-real-official-source",
        "checkedAt": "2026-12-11"
      }
    ],
    "researchNotes": "Explain what remains unverified and any route conflicts."
  }
]
```

**The example above is schema guidance, NOT actual route data. Replace it with sourced records only.** If a route ID, stop name, or stop direction is missing, describe the gap separately; do not manufacture fields to satisfy the format. Classify sources as `operator`, `municipal-gis`, `openstreetmap`, `field-observation` or `other`. Grok must never use `field-observation` unless an actual signed field record has been supplied by a person.

Also provide a short human-readable findings report listing: confirmed published facts, unclear or conflicting information, suggested site visits, data-reuse restrictions, and evidence URLs. **Do not edit `approved-pilot.json` or `verifiedBoardingStops.json`. Do not open a production pull request or publish records.**

## Credible starting points (research references, not automatic service-call proof)

- [A Re Yeng official website](https://www.areyeng.co.za/)
- [City of Tshwane GIS services](https://e-gis003.tshwane.gov.za/server/rest/services/Viewer/Services/MapServer)
- [City of Tshwane open data announcement](https://www.tshwane.gov.za/?p=82573)
- [GTFS Schedule specification](https://gtfs.org/documentation/schedule/reference/)
- Individual official operators (including PUTCO and PRASA); cite their actual documents and current service notices.

## Human review and technical promotion

1. Place Grok's JSON into `data/boarding-evidence/research-candidates.json`, resolve missing required fields, and run:
   `node scripts/boarding-evidence/check.mjs --check`
2. A local tester visits the site, confirms the boarding bay, operator, destination signage, correct direction and whether that route really calls at the stop. Collect source evidence without publishing passenger identity. Check any source's data reuse rights.
3. A **human reviewer** approves each verified entry and manually adds it to `data/boarding-evidence/approved-pilot.json`, with `status: "field-verified"`, `approvedForPilot: true`, exact coordinates, route-specific boarding instructions, recent observation, named observer and approver, `serviceCallConfirmed: true`, `directionConfirmed: true`, `review.usageRightsCleared: true`, and an actual documented `field-observation` source. Never have Grok self-certify this.
4. After the review, run `node scripts/boarding-evidence/check.mjs --write` to regenerate `frontend/src/data/verifiedBoardingStops.json`. The CI `--check` mode fails if the generated app data diverges.
5. The UI displays only field-verified records within a short distance, labelled **pilot field-verified**, with a freshness date and a live-service caveat. All other data remains research-only.
6. Route *connections* must still be separately verified for each direction, service pattern and transfer walk. A verified boarding point by itself never makes an end-to-end route reliable.

## Pilot launch gates — proposed, not achieved

- A small, geographically coherent route sample: 10–20 exact boarding points, route codes, directions and field observations.
- At least two independent human testers; test boarding and alighting for each pilot route/direction.
- 20–50 consenting pilot commuters, with their feedback reviewed without uploading raw GPS trips to Grok.
- Target >=95% correctness for exact destinations and on-site stop instructions in the tested sample, **zero** unreviewed entries presented as verified, and no unsafe instructions presented as guaranteed.
- Run Android tests for the GPS initial jump, app background tracking, transfers and missing-vs-estimated fares. User consent and privacy controls must be reviewed before wider release.
- Get written data reuse permission where needed and verify current passenger-information and privacy obligations, including POPIA. No official operator affiliation should be claimed without an agreement.

## What this milestone does *not* mean

It does **not** mean Grok has been connected to the repo, real-world routes have been verified, an operator has approved publication, or Pulse is ready for nationwide deployment. The initial candidate and approved datasets are deliberately empty, so no false verified stop can appear in the beta.
