import approvedRaw from "../data/verifiedBoardingStops.json";
import type { Location } from "../types";

/** Human-approved pilot boarding records only. AI candidates never reach this bundle. */
export interface VerifiedBoardingStop {
  id: string;
  mode: "taxi" | "bus" | "rail";
  area: string;
  operator: string;
  routeId: string;
  direction: string;
  stopId: string;
  stopName: string;
  lat: number;
  lng: number;
  status: "field-verified";
  approvedForPilot: true;
  serviceCallConfirmed: true;
  directionConfirmed: true;
  boardingInstructions: string;
  sources: Array<{
    type: string;
    publisher: string;
    url: string;
    checkedAt: string;
  }>;
  review: {
    approvedBy: string;
    approvedAt: string;
    fieldObserver: string;
    fieldObservedAt: string;
    usageRightsCleared: true;
  };
}

export type NearbyVerifiedBoarding = { stop: VerifiedBoardingStop; kilometres: number };
const hasText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const isCoordinate = (n: unknown, min: number, max: number) =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
const fieldDate = (value: unknown): number | null => {
  if (!hasText(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const stamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value
    ? stamp : null;
};

/** Defense in depth; the GitHub validation workflow remains the release gate. */
export function isApprovedBoardingStop(raw: unknown, nowMs = Date.now()): raw is VerifiedBoardingStop {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Partial<VerifiedBoardingStop>;
  const fieldChecked = fieldDate(r.review?.fieldObservedAt);
  return r.status === "field-verified" &&
    r.approvedForPilot === true && r.serviceCallConfirmed === true &&
    r.directionConfirmed === true && r.review?.usageRightsCleared === true &&
    hasText(r.review?.approvedBy) && hasText(r.review?.fieldObserver) &&
    fieldChecked !== null && fieldChecked <= nowMs + 86_400_000 &&
    nowMs - fieldChecked <= 90 * 86_400_000 &&
    hasText(r.id) && hasText(r.stopId) && hasText(r.stopName) &&
    hasText(r.routeId) && hasText(r.operator) && hasText(r.direction) &&
    hasText(r.boardingInstructions) && r.boardingInstructions.length >= 12 &&
    isCoordinate(r.lat, -35, -22) && isCoordinate(r.lng, 16, 33) &&
    Array.isArray(r.sources) && r.sources.some(s => s.type === "field-observation");
}

const greatCircleKm = (a: Pick<Location, "lat" | "lng">, b: {lat: number; lng: number}) => {
  const rad = (n: number) => n * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
};

export function nearbyVerifiedBoarding(
  origin: Location | null,
  records: unknown = approvedRaw,
  radiusKm = 1.5,
  nowMs = Date.now(),
): NearbyVerifiedBoarding[] {
  if (!origin || !isCoordinate(origin.lat, -90, 90) ||
      !isCoordinate(origin.lng, -180, 180) || !Array.isArray(records) ||
      !Number.isFinite(radiusKm) || radiusKm <= 0) return [];
  return records
    .filter((record): record is VerifiedBoardingStop => isApprovedBoardingStop(record, nowMs))
    .map(stop => ({ stop, kilometres: greatCircleKm(origin, stop) }))
    .filter(result => result.kilometres <= radiusKm)
    .sort((a, b) => a.kilometres - b.kilometres);
}
