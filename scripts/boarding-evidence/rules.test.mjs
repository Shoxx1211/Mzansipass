import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateApproved, validateCollection } from "./rules.mjs";
const asOf = Date.parse("2026-12-11T12:00:00Z");
const candidate = {
  id: "fixture-only", mode: "bus", area: "Tshwane", operator: "Fictional fixture",
  routeId: "TEST-1", direction: "Outbound", stopId: "TEST-STOP",
  stopName: "Fixture stop", lat: -25.7, lng: 28.2,
  status: "research-candidate",
  sources: [{ type: "operator", publisher: "Fixture", url: "https://example.org/fixture", checkedAt: "2026-12-10" }]
};
const approved = {
  ...candidate, status: "field-verified", approvedForPilot: true,
  boardingInstructions: "Board at the signed test bay, confirm route before boarding.",
  serviceCallConfirmed: true, directionConfirmed: true,
  sources: [...candidate.sources, {type: "field-observation", publisher: "Pilot tester", url: "https://example.org/field-log",
    checkedAt: "2026-12-10"}],
  review: { approvedBy: "Human reviewer", approvedAt: "2026-12-11",
    fieldObserver: "Pilot tester", fieldObservedAt: "2026-12-10", usageRightsCleared: true }
};
describe("Pulse boarding source promotion", () => {
  it("cannot publish an AI-sourced candidate", () => {
    assert.ok(validateApproved(candidate, asOf).length > 0);
  });
  it("permits a fully signed-off test fixture", () => {
    assert.deepEqual(validateApproved(approved, asOf), []);
  });
  it("rejects a missing on-site observation", () => {
    assert.ok(validateApproved({ ...approved, sources: candidate.sources }, asOf)
      .some(msg => msg.includes("on-site observation")));
  });
  it("rejects old field evidence", () => {
    assert.ok(validateApproved({...approved, review:{...approved.review,fieldObservedAt:"2025-12-10"}},asOf)
      .some(msg => msg.includes("90 days")));
  });
  it("rejects coordinates outside South Africa and invented HTTP sources", () => {
    assert.ok(validateCollection([{...candidate, lat: 52, sources:[
      {...candidate.sources[0], url:"http://example.org"}]}], "candidate",asOf).length >= 2);
  });
  it("rejects duplicate records and no source", () => {
    assert.ok(validateCollection([candidate, candidate], "candidate",asOf).some(msg=>msg.includes("duplicate")));
    assert.ok(validateCollection([{...candidate,sources:[]}], "candidate",asOf).length > 0);
  });
  it("cannot automatically publish a record without usage rights", () => {
    assert.ok(validateApproved({...approved,review:{...approved.review,usageRightsCleared:false}},asOf)
      .some(msg=>msg.includes("reuse rights")));
  });
});
