// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => false },
}));

vi.mock("../src/services/gautengSearch", () => ({
  searchGautengDestinations: vi.fn().mockResolvedValue([{
    id: "mapbox:mapetla-high", name: "Mapetla High School",
    label: "Mapetla High School, Manotshe Street, Soweto",
    lat: -26.26, lng: 27.89, category: "poi", source: "mapbox",
  }]),
}));

import { StartingPointPicker, coordinatePair } from "../src/features/planner/StartingPointPicker";
import { useGoogleClientId } from "../src/hooks/useGoogleClientId";
import { searchGautengDestinations } from "../src/services/gautengSearch";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Manual trip origin when browser GPS is very broad", () => {
  it("accepts exact typed coordinates without requiring GPS", () => {
    expect(coordinatePair("-26.2600, 27.8900")).toMatchObject({
      lat: -26.26, lng: 27.89, accuracy: 0,
    });
    expect(coordinatePair("Johannesburg")).toBeNull();
  });
  it("uses the precise Gauteng destination geocoder for starting points", async () => {
    const choose = vi.fn();
    render(<StartingPointPicker onChoose={choose} onCancel={vi.fn()} onRetryGps={vi.fn()}/>);
    fireEvent.change(screen.getByPlaceholderText("Street, business or landmark"), {
      target: { value: "Mapetla High School" },
    });
    const result = await screen.findByRole("option", {name:/Mapetla High School/});
    fireEvent.click(result);
    expect(searchGautengDestinations).toHaveBeenCalledWith("Mapetla High School",
      expect.objectContaining({useTomTomProxy: expect.any(Boolean)}));
    expect(choose).toHaveBeenCalledWith(
      expect.objectContaining({lat:-26.26,lng:27.89}),
      "Mapetla High School, Manotshe Street, Soweto",
    );
  });
  it("lets commuters retry GPS without having to choose an invented location", () => {
    const retry=vi.fn(),choose=vi.fn();
    render(<StartingPointPicker onChoose={choose} onCancel={vi.fn()} onRetryGps={retry}/>);
    fireEvent.click(screen.getByRole("button",{name:"Try GPS again"}));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(choose).not.toHaveBeenCalled();
  });
});

describe("Google runtime configuration", () => {
  it("loads the public Google ID from Flask even if it was missing in Vite", async () => {
    const fetcher=vi.fn().mockResolvedValue({
      ok:true,
      json:async()=>({enabled:true,clientId:"123456.apps.googleusercontent.com"}),
    });
    vi.stubGlobal("fetch",fetcher);
    const {result}=renderHook(()=>useGoogleClientId());
    await waitFor(()=>expect(result.current.clientId).toBe("123456.apps.googleusercontent.com"));
    expect(fetcher).toHaveBeenCalledWith(
      "/api/auth/google/config",
      expect.objectContaining({method:"GET",cache:"no-store"}),
    );
  });
});
