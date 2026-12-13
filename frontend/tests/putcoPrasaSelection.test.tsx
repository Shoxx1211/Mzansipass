// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { JourneyDiscoveryEngine } from "../src/services/journeyDiscoveryEngine";
import { getBoardingHint, getCommuterFare, SimpleTransportOptions } from "../src/features/planner/SimpleTransportOptions";
import type { Location, TransportRecommendation } from "../src/types";

const loc = (lat: number, lng: number): Location => ({
  lat, lng, accuracy: 30, timestamp: Date.now(),
});

const areaOnly = (mode: "Putco" | "Metrorail"): TransportRecommendation => ({
  id: "test-area:" + mode, mode, score: 45,
  estimatedFare: null, estimatedTime: null, estimatedTravelTime: null,
  walkingDistance: 0, badges: ["OFFICIAL_SERVICE", "FARE_VERIFY", "OPERATOR_CONFIRMATION_REQUIRED"],
  color: "#22C55E", confidence: 0.55, dataQuality: "limited", direct: false,
  routeName: mode === "Putco" ? "PUTCO · Soweto ↔ Johannesburg" : "PRASA Metrorail · Tshwane corridors",
  reason: "Published operator area only. No confirmed boarding stop or current timetable.",
  fareStatus: "unverified", timeStatus: "unverified",
  evidenceStatus: "published-service-area", selectable: true,
});

afterEach(() => cleanup());

describe("PRASA / PUTCO commuter selection using published evidence", () => {
  it("shows a 'Choose operator' option without inventing a boarding stop or specific ticket", () => {
    for (const mode of ["Putco","Metrorail"] as const) {
      const rec = areaOnly(mode);
      const onSelect = vi.fn();
      const {unmount} = render(<SimpleTransportOptions destination="Pretoria" recommendations={[rec]}
        origin={null} isLoading={false} onSelect={onSelect}/>);
      expect(getBoardingHint(rec)).toBe("Boarding point to confirm");
      expect(getCommuterFare(rec).note).toContain("NOT a fare for this exact trip");
      expect(screen.getByText(/NOT confirmed a specific bus\/train/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /Choose operator/ }));
      expect(onSelect).toHaveBeenCalledWith(rec);
      unmount();
    }
  });

  it("finds a selectable PUTCO service area near Soshanguve-Pretoria without making up a bus route", async () => {
    const choices = await JourneyDiscoveryEngine.discover(
      loc(-25.53, 28.10), loc(-25.75, 28.19),
    );
    const putco = choices.find(rec => rec.mode === "Putco" &&
      rec.evidenceStatus === "published-service-area");
    expect(putco).toBeDefined();
    expect(putco?.selectable).toBe(true);
    expect(putco?.journeyLegs).toBeUndefined();
    expect(putco?.estimatedFare).toBeNull();
    expect(putco?.routeName).toContain("PUTCO");
    expect(putco?.badges).toContain("OPERATOR_CONFIRMATION_REQUIRED");
  });

  it("does not infer a PUTCO trip for out-of-area Johannesburg to Boksburg", async () => {
    const choices = await JourneyDiscoveryEngine.discover(
      loc(-26.20, 28.04), loc(-26.22, 28.26),
    );
    expect(choices.some(rec => rec.id.startsWith("discovery:putco-service-area:"))).toBe(false);
  });

  it("keeps broader PRASA Tshwane service evidence distinct from a verified mapped rail leg", async () => {
    const choices = await JourneyDiscoveryEngine.discover(
      loc(-25.53, 28.10), loc(-25.75, 28.19),
    );
    const prasa = choices.find(rec => rec.id === "discovery:prasa-service-area:tshwane");
    expect(prasa).toBeDefined();
    expect(prasa?.selectable).toBe(true);
    expect(prasa?.journeyLegs).toBeUndefined();
    expect(prasa?.badges).toContain("OPERATOR_CONFIRMATION_REQUIRED");
    expect(prasa?.fareStatus).toBe("unverified");
  });
});
