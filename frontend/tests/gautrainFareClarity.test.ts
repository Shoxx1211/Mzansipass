import { describe, expect, it } from "vitest";
import { getCommuterFare } from "../src/features/planner/SimpleTransportOptions";
import { RecommendationEngine } from "../src/services/recommendationEngine";
import { JourneyDiscoveryEngine } from "../src/services/journeyDiscoveryEngine";
import rail from "../src/data/transit/gauteng/gautrain/rail-lines.json";
import fares from "../src/data/transit/gauteng/gautrain/fares.json";
import type { TransportRecommendation } from "../src/types";

const from = rail.services[0]!.stations[0]!;
const to = rail.services[0]!.stations[2]!;
const sample = {
  id: "test-published", mode: "Gautrain", score: 96,
  estimatedFare: null, estimatedTime: null, estimatedTravelTime: null,
  walkingDistance: 0, badges: ["DIRECT"], color:"#0af",
  confidence: 0.9, reason: "Test-only station-pair fare",
  gautrainPayAsYouGo: {peak: 110,offPeak: 80},
  journeyLegs:[{id:"rail",mode:"rail",operator:"Gautrain",label:"Park to Sandton",
    from:"Park",to:"Sandton",fare:110,fareStatus:"verified"}],
} satisfies TransportRecommendation;

describe("Gautrain fare clarity", () => {
  it("displays two time-based fares as ONE train ticket price band", () => {
    const result=getCommuterFare(sample);
    expect(result.value).toBe("Rail R80–R110");
    expect(result.note).toContain("Off-peak R80");
    expect(result.note).toContain("Peak R110");
    expect(result.note).toContain("train ticket only");
  });
  it("never presents the rail ticket as the entire taxi+rail journey", () => {
    const result=getCommuterFare({
      ...sample,
      badges:["ACCESS_REQUIRED"],
      journeyLegs:[{id:"taxi",mode:"taxi",label:"Taxi access",fare:null,fareStatus:"unverified"},...sample.journeyLegs],
    });
    expect(result.note).toContain("taxi/bus access costs extra");
  });
  it("does not fabricate a second price if peak and off peak are identical", () => {
    expect(getCommuterFare({...sample,gautrainPayAsYouGo:{peak:258,offPeak:258}}).value)
      .toBe("Rail R258");
  });
  it("suppresses legacy distance-zone Gautrain candidates", () => {
    const result=RecommendationEngine.getRecommendations(from.location, {
      destinationLocation:to.location,maxRecommendations:20,
    });
    expect(result.find(rec=>rec.mode==="Gautrain")).toBeUndefined();
  });
  it("discovery uses both published station-pair fares, not a distance tariff", async () => {
    const result=await JourneyDiscoveryEngine.discover(from.location,to.location,new Date(2026,8,7,9,0));
    const direct=result.find(rec=>rec.id.startsWith("discovery:gautrain:") &&
      rec.nearestStop===from.name && rec.destinationStop===to.name);
    expect(direct).toBeDefined();
    const start=fares.payAsYouGo.peakFares.stationOrder.indexOf("park");
    const end=fares.payAsYouGo.peakFares.stationOrder.indexOf("sandton");
    const peak=fares.payAsYouGo.peakFares.values[start]?.[end];
    const off=fares.payAsYouGo.offPeakFares.values[start]?.[end];
    expect(direct?.gautrainPayAsYouGo).toEqual({peak,offPeak:off});
    const duplicate=result.filter(rec=>rec.id.startsWith("discovery:gautrain:") &&
      rec.nearestStop===from.name && rec.destinationStop===to.name);
    expect(duplicate).toHaveLength(1);
  });
});
