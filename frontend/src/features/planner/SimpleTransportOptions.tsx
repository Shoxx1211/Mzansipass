// Pulse's commuter-first comparison screen. Route evidence comes from the existing
// discovery engines; provisional fare guides remain separate from route evidence.
import { getOperatorFareGuide } from "../../services/fareService";
import { useMemo, useState } from "react";
import { ArrowRight, BusFront, ChevronDown, ChevronUp, Footprints, MapPin, TrainFront, TramFront } from "lucide-react";
import type { TransportRecommendation as Recommendation, Location } from "../../types";
import { PublishedFaresPanel } from "./PublishedFaresPanel";
import { getNearbyModeHints } from "../../services/nearbyNetwork";
import { completeOneWayFare, recurringTravelCost } from "../../services/commuterCost";

type FareDisplay = { value: string; note: string };
const money = (value: number): string =>
  "R" + (Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2));

const isValidFare = (fare: number | null | undefined): fare is number =>
  typeof fare === "number" && Number.isFinite(fare) && fare >= 0;

/** Don't display a train-leg fare as the full price of an unfinished commute. */
export function getCommuterFare(rec: Recommendation): FareDisplay {
  if (rec.evidenceStatus === "published-service-area") {
    const guide = getOperatorFareGuide(rec.mode, null);
    return {
      value: guide ? "Guide " + money(guide.minimum) + "–" + money(guide.maximum) : "Fare to check",
      note: "General operator guide, NOT a fare for this exact trip. Confirm the route, zone and ticket with the operator.",
    };
  }
  if (rec.mode === "Gautrain" && rec.gautrainPayAsYouGo) {
    const { peak, offPeak } = rec.gautrainPayAsYouGo;
    // The only published quote here is the one-way station-pair TRAIN fare.
    const prices = peak === offPeak ? money(peak)
      : money(Math.min(peak, offPeak)) + "–" + money(Math.max(peak, offPeak));
    const extra = rec.badges.includes("ACCESS_REQUIRED") ||
      (rec.journeyLegs ?? []).some(leg => leg.mode === "taxi" || leg.mode === "bus");
    return {
      value: "Rail " + prices,
      note: `Off-peak ${money(offPeak)} · Peak ${money(peak)} · train ticket only` +
        (extra ? " · taxi/bus access costs extra" : ""),
    };
  }
  const legs = rec.journeyLegs ?? [];
  const paidLegs = legs.filter((leg) => leg.mode !== "walk");
  const hasUnpricedLeg = paidLegs.some(
    (leg) => !isValidFare(leg.fare) || leg.fareStatus === "unverified",
  );
  const accessUnresolved = rec.badges?.includes("ACCESS_REQUIRED") ?? false;
  const partial = hasUnpricedLeg || accessUnresolved;

  // Never show a known rail/bus leg as though it were the full price of a
  // multimodal journey with an unresolved paid connection.
  if (
    rec.fareStatus !== "unverified" &&
    isValidFare(rec.estimatedFare) &&
    !hasUnpricedLeg
  ) {
    return {
      value:
        rec.fareStatus === "verified"
          ? money(rec.estimatedFare)
          : "About " + money(rec.estimatedFare),
      note: accessUnresolved
        ? "Rail/bus leg only · getting there costs extra"
        : rec.mode === "Taxi" && rec.evidenceStatus === "road-baseline"
          ? "Road-based taxi guide · rank fare may differ"
          : rec.fareStatus === "verified"
            ? "Published fare · check before travel"
            : "Estimated fare · check before travel",
    };
  }

  // Recommendation-level ranges can represent the full journey only when
  // there is no unresolved access leg. Rea Vaya is the exception where a
  // published network fare band may cover connected legs as one paid journey.
  const sameOperatorPaidLegs =
    paidLegs.length > 0 &&
    paidLegs.every(
      (leg) =>
        leg.operator === rec.mode ||
        (rec.mode === "Rea Vaya" && leg.operator === "Rea Vaya"),
    );

  const rangeCanRepresentWholeTrip =
    !partial ||
    (
      rec.fareEstimateRange?.basis === "published-range" &&
      !accessUnresolved &&
      sameOperatorPaidLegs
    );

  if (
    rec.fareEstimateRange &&
    isValidFare(rec.fareEstimateRange.minimum) &&
    isValidFare(rec.fareEstimateRange.maximum) &&
    rangeCanRepresentWholeTrip
  ) {
    return {
      value:
        money(rec.fareEstimateRange.minimum) +
        "–" +
        money(rec.fareEstimateRange.maximum),
      note:
        rec.fareEstimateRange.basis === "provisional-taxi"
          ? "Taxi guide only · rank fare may differ"
          : rec.fareEstimateRange.basis === "published-range"
            ? "Published operator range · exact trip may differ"
            : "Pulse fare estimate · check before travel",
    };
  }

  if (
    rec.publishedFareRange &&
    isValidFare(rec.publishedFareRange.minimum) &&
    isValidFare(rec.publishedFareRange.maximum) &&
    !hasUnpricedLeg
  ) {
    return {
      value:
        money(rec.publishedFareRange.minimum) +
        "–" +
        money(rec.publishedFareRange.maximum),
      note: "Published fare bands · not your total",
    };
  }

  // Last-resort numeric guidance also covers stale/unverified recommendations.
  // Price each paid leg so a known rail fare is never presented as the total.
  const estimates = paidLegs.length ? paidLegs.map(leg => {
    if (isValidFare(leg.fare) && leg.fareStatus !== "unverified") {
      return { minimum: leg.fare, maximum: leg.fare };
    }
    return getOperatorFareGuide(
      leg.mode === "taxi" ? "Taxi" : leg.operator ?? rec.mode,
      leg.distanceKm ?? (paidLegs.length === 1 ? rec.serviceDistanceKm : null),
    )!;
  }) : [getOperatorFareGuide(rec.mode, rec.serviceDistanceKm)!];
  const minimum = estimates.reduce((sum, fare) => sum + fare.minimum, 0);
  const maximum = estimates.reduce((sum, fare) => sum + fare.maximum, 0);
  return {
    value: "Est. " + money(minimum) + "–" + money(maximum),
    note: accessUnresolved
      ? "Estimated listed legs · getting there costs extra"
      : "Provisional fare estimate · actual fare may vary",
  };
}

export function getBoardingHint(rec: Recommendation): string {
  if (rec.evidenceStatus === "published-service-area" || !rec.nearestStop?.trim()) {
    return "Boarding point to confirm";
  }
  if (rec.mode === "Metrorail") {
    return "Closest mapped rail stop: " + rec.nearestStop;
  }
  return "Board near " + rec.nearestStop;
}

const humanMode = (mode: string): string =>
  mode === "Taxi" ? "Minibus taxi" :
  mode === "Metrorail" ? "Metrorail" :
  mode === "Putco" ? "PUTCO bus" : mode;

const modeType = (mode: string): "rail" | "taxi" | "bus" =>
  mode === "Gautrain" || mode === "Metrorail" ? "rail" :
  mode === "Taxi" ? "taxi" : "bus";

interface Props {
  destination: string;
  recommendations: Recommendation[];
  isLoading: boolean;
  origin?: Location | null;
  onSelect: (recommendation: Recommendation) => void;
}

export function SimpleTransportOptions({
  destination, recommendations, isLoading, origin = null, onSelect,
}: Props) {
  const [showAll, setShowAll] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showNearby, setShowNearby] = useState<boolean | null>(null);
  const nearby = useMemo(() => getNearbyModeHints(origin), [origin]);
  const ordered = useMemo(
    () => [...recommendations].sort((a, b) => {
      // A verified startable journey is more useful than an area-only hint.
      const actionable = Number(b.selectable !== false) - Number(a.selectable !== false);
      return actionable || b.score - a.score;
    }),
    [recommendations],
  );
  const displayed = showAll ? ordered : ordered.slice(0, 5);
  // If few destination-matching services exist, reveal nearby alternatives
  // automatically while letting the commuter hide them.
  const nearbyOpen = showNearby ?? ordered.length <= 1;

  if (isLoading) {
    return <div role="status" className="rounded-3xl border border-white/10 bg-white/[0.04] p-8 text-center text-sm text-white/70">
      Finding transport connections…
    </div>;
  }

  // Even with no matching journey, allow users to inspect nearby evidence.
  // Nearby service coverage must not be treated as a priced journey.
  const noMatchedJourney = ordered.length === 0;

  return <section aria-label="Transport options" className="space-y-3">
    <p className="px-1 text-sm text-white/60">
      Connections towards <span className="font-semibold text-white">{destination}</span>
    </p>
    {noMatchedJourney && <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
      <h3 className="text-lg font-bold text-white">No matching journey found</h3>
      <p className="mt-2 text-sm text-white/55">
        Try another starting point or destination. Services near you may be shown below.
      </p>
    </div>}
    {displayed.map(rec => {
      const fare = getCommuterFare(rec);
      const completeFare = completeOneWayFare(rec);
      const monthly = recurringTravelCost(completeFare, 22, 2);
      const active = expandedId === rec.id;
      const canStart = rec.selectable !== false;
      const type = modeType(rec.mode);
      const Icon = type === "rail" ? TrainFront : type === "taxi" ? TramFront : BusFront;
      const legs = rec.journeyLegs ?? [];
      return <article key={rec.id} className="overflow-hidden rounded-[22px] border border-white/10 bg-[#111f2d] shadow-lg shadow-black/10">
        <div className="flex items-start gap-3 p-4 sm:p-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cyan-400/10 text-cyan-200">
            <Icon size={24} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white sm:text-lg">{humanMode(rec.mode)}</h3>
              <span className="text-lg font-black text-emerald-300">{fare.value}</span>
            </div>
            <p className="mt-1 text-xs text-white/50">{fare.note}</p>
            {rec.mode === "Gautrain" && rec.gautrainPayAsYouGo && (
              <p className="mt-1 text-[11px] leading-4 text-emerald-100/75">
                Gautrain pay-as-you-go, September 2026 tariff · price depends on travel period.
              </p>
            )}
            <p className="mt-3 flex items-start gap-2 text-sm text-white/80">
              <MapPin size={15} className="mt-0.5 shrink-0 text-cyan-300" aria-hidden="true"/>
              <span>{getBoardingHint(rec)}</span>
            </p>
            {rec.routeName && <p className="mt-1 pl-[23px] text-xs text-white/55">{rec.routeName}</p>}
            {rec.direct === false && rec.evidenceStatus !== "published-service-area" &&
              <p className="mt-2 text-xs font-semibold text-cyan-200">Includes a change of transport</p>}
            {rec.evidenceStatus === "published-service-area" && (
              <p className="mt-2 rounded-lg border border-amber-300/20 bg-amber-300/[0.06] px-2.5 py-2 text-xs leading-5 text-amber-100">
                Operator serves this area; Pulse has NOT confirmed a specific bus/train, boarding stop, departure or ticket price.
              </p>
            )}
            {rec.walkingDistance > 0 && Number.isFinite(rec.walkingDistance) &&
              <p className="mt-1 flex items-center gap-1 text-xs text-white/50">
                <Footprints size={14} aria-hidden="true"/> About {rec.walkingDistance.toFixed(1)} km direct access distance*
              </p>}
          </div>
        </div>
        <div className="flex gap-2 px-4 pb-4 sm:px-5">
          {canStart &&
            <button type="button" onClick={() => onSelect(rec)}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#66e7d2] px-3 text-sm font-bold text-[#071a20] hover:bg-[#8cf3e2]">
              {rec.evidenceStatus === "published-service-area" ? "Choose operator" : "Choose"} <ArrowRight size={17} aria-hidden="true"/>
            </button>}
          <button type="button"
            aria-expanded={active}
            aria-label={(active ? "Hide" : "View") + " journey information for " + humanMode(rec.mode)}
            onClick={() => setExpandedId(active ? null : rec.id)}
            className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-sm font-semibold text-white">
            {rec.evidenceStatus === "published-service-area" ? "See operator info" : canStart ? "See steps" : "See connection"}
            {active ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
          </button>
        </div>
        {active && <div className="space-y-3 border-t border-white/10 bg-black/10 p-4 sm:p-5">
          {legs.length > 0 ? legs.map((leg, index) =>
            <div key={leg.id} className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cyan-400/15 text-xs font-bold text-cyan-200">{index + 1}</span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white">{leg.label}</p>
                <p className="mt-0.5 text-xs text-white/55">{leg.from ?? "Starting point"} → {leg.to ?? "Destination"}</p>
                <p className="mt-1 text-xs text-emerald-200/80">
                  {leg.mode === "walk" ? "Walk" :
                    isValidFare(leg.fare) && leg.fareStatus !== "unverified" ?
                      (leg.fareStatus === "verified" ? "" : "About ") + money(leg.fare) :
                      "Est. " + money(getOperatorFareGuide(leg.mode === "taxi" ? "Taxi" : leg.operator ?? rec.mode, leg.distanceKm)?.midpoint ?? 0)}
                </p>
              </div>
            </div>
          ) : <p className="text-sm text-white/70">Exact boarding and transfer steps have not been confirmed.</p>}
          {rec.mode === "Gautrain" && rec.gautrainPayAsYouGo && (
            <div className="rounded-xl border border-cyan-200/15 bg-cyan-300/[0.04] px-3 py-3 text-xs text-white/75">
              <p className="font-bold text-white">Gautrain train fare by time of travel</p>
              <p className="mt-1">Off-peak: {money(rec.gautrainPayAsYouGo.offPeak)} · Peak: {money(rec.gautrainPayAsYouGo.peak)}</p>
              <p className="mt-1">Per person, one-way train leg. Station access or bus/taxi transfers are not included.</p>
              <a href="https://www.gautrain.co.za/commuter/farecalc" target="_blank" rel="noopener noreferrer"
                className="mt-2 inline-block py-1 font-semibold text-cyan-200 underline underline-offset-4">Check Gautrain's official fare calculator ↗</a>
            </div>
          )}
          <p className="text-xs leading-relaxed text-white/60">{rec.reason}</p>
          {monthly !== null && <div className="rounded-xl bg-cyan-300/[0.07] px-3 py-3 text-xs leading-5 text-white/75">
            <span className="font-bold text-white">Plan your monthly travel:</span>{" "}
            About {money(monthly)} for 22 days × 2 trips, assuming the same
            one-way fare in both directions. Changeable fares may affect the total.
          </div>}
          {(rec.mode === "Rea Vaya" || rec.mode === "Putco" || rec.mode === "Metrorail") && (
            <PublishedFaresPanel operator={rec.mode} />
          )}
          {rec.evidenceStatus === "published-service-area" && (
            <p className="rounded-xl bg-amber-300/10 px-3 py-2 text-xs leading-5 text-amber-100">
              Selecting records your preferred operator only. Before GPS tracking begins, you must confirm your actual bus/train service and boarding place independently.
            </p>
          )}
          {!canStart && <p className="rounded-xl bg-amber-300/10 px-3 py-2 text-xs text-amber-100">
            Connection information only. Pulse cannot start this journey until the missing details are checked.
          </p>}
        </div>}
      </article>;
    })}
    {nearby.length > 0 && (
      <div className="rounded-[22px] border border-white/10 bg-[#111f2d]">
        <button type="button" aria-expanded={nearbyOpen} onClick={() => setShowNearby(!nearbyOpen)}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-sm font-semibold text-white/85">
          Other services around your starting point
          {nearbyOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </button>
        {nearbyOpen && <div className="space-y-3 border-t border-white/10 px-4 py-4">
          {nearby.map(hint => <div key={hint.id} className="space-y-1 rounded-xl bg-white/[0.035] p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-white">{hint.name}</span>
              {hint.kilometres !== undefined && <span className="whitespace-nowrap text-xs text-cyan-200">
                {hint.kilometres.toFixed(1)} km away*
              </span>}
            </div>
            <p className="text-xs leading-5 text-white/60">{hint.detail}</p>
            <a href={hint.sourceUrl} target="_blank" rel="noopener noreferrer"
              className="inline-block py-1 text-xs text-cyan-200 underline underline-offset-4">
              Official information ↗
            </a>
          </div>)}
          <p className="text-[11px] text-white/45">
            *Straight-line distance to a mapped point, not walking distance.
            These are nearby networks, not proof that a direct service reaches your destination.
          </p>
        </div>}
      </div>
    )}
    {ordered.length > 5 && <button type="button" onClick={() => setShowAll(v => !v)}
      className="min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.05] text-sm font-semibold text-cyan-100">
      {showAll ? "Show fewer options" : "See all " + ordered.length + " options"}
    </button>}
    <p className="px-1 pt-1 text-xs leading-5 text-white/40">
      Options are based on mapped routes and operator information, not live vehicle availability. Check stops, schedules and fares before you travel.
    </p>
  </section>;
}
