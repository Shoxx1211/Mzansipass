import { describe, expect, it } from "vitest";
import { isApprovedBoardingStop, nearbyVerifiedBoarding } from "../src/services/verifiedBoarding";
const nowMs = Date.parse("2026-12-11T12:00:00Z");
const stop = {
  id: "TEST-only", mode: "bus", area: "Tshwane", operator: "Test transport",
  routeId: "TEST-1", direction: "Towards test CBD", stopId: "TEST-STOP",
  stopName: "Test boarding bay", lat: -25.7, lng: 28.2,
  status: "field-verified", approvedForPilot: true,
  serviceCallConfirmed: true, directionConfirmed: true,
  boardingInstructions: "Use the signed test bay near the test station.",
  sources: [{ type: "field-observation", publisher: "Test observer",
    url: "https://example.org/test", checkedAt: "2026-12-10" }],
  review: {approvedBy: "Pilot reviewer",approvedAt:"2026-12-11",
    fieldObserver:"Pilot tester",fieldObservedAt:"2026-12-10",usageRightsCleared:true},
};
describe("human-approved stop publication gate", () => {
  it("does not publish any unreviewed pilot research by default", () => {
    expect(nearbyVerifiedBoarding({lat:-25.7,lng:28.2},undefined,1.5,nowMs)).toEqual([]);
  });
  it("shows a specifically verified and nearby stop", () => {
    const result=nearbyVerifiedBoarding({lat:-25.7,lng:28.2},[stop],1.5,nowMs);
    expect(result).toHaveLength(1);
    expect(result[0].stop.stopName).toBe("Test boarding bay");
  });
  it("rejects an AI candidate even with mapped coordinates", () => {
    expect(isApprovedBoardingStop({...stop,status:"research-candidate"},nowMs)).toBe(false);
    expect(isApprovedBoardingStop({...stop,approvedForPilot:false},nowMs)).toBe(false);
    expect(isApprovedBoardingStop({...stop,serviceCallConfirmed:false},nowMs)).toBe(false);
  });
  it("hides stale field checks and faraway stops", () => {
    expect(nearbyVerifiedBoarding({lat:-25.7,lng:28.2},
      [{...stop,review:{...stop.review,fieldObservedAt:"2025-06-01"}}],1.5,nowMs)).toEqual([]);
    expect(nearbyVerifiedBoarding({lat:-26.2,lng:28.2},[stop],1.5,nowMs)).toEqual([]);
  });
  it("rejects incorrectly positioned and nonspecific stops", () => {
    expect(isApprovedBoardingStop({...stop,lat:51},nowMs)).toBe(false);
    expect(isApprovedBoardingStop({...stop,direction:""},nowMs)).toBe(false);
    expect(isApprovedBoardingStop({...stop,sources:[]},nowMs)).toBe(false);
  });
});
