/**
 * Pulse boarding evidence: untrusted AI research is never a live instruction.
 * Only reviewed, route-specific and field-checked stops can be published.
 */
const HTTPS = /^https:\/\//i;
const dateOK = (value, asOf) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === value &&
    day <= asOf + 86_400_000;
};
const isText = value => typeof value === "string" && value.trim().length > 0;
const within = (n, min, max) => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;

export function validateCandidate(entry, asOf = Date.now()) {
  const errors = [];
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return ["Must be an object"];
  for (const key of ["id", "operator", "routeId", "direction", "stopName", "area"]) {
    if (!isText(entry[key])) errors.push(key + " is required");
  }
  if (!["taxi", "bus", "rail"].includes(entry.mode)) errors.push("mode must be taxi, bus or rail");
  if (entry.status !== "research-candidate" && entry.status !== "field-verified")
    errors.push("invalid status");
  if (entry.lat !== null && entry.lat !== undefined && !within(entry.lat, -35, -22)) errors.push("invalid SA latitude");
  if (entry.lng !== null && entry.lng !== undefined && !within(entry.lng, 16, 33)) errors.push("invalid SA longitude");
  if ((entry.lat === null || entry.lat === undefined) !== (entry.lng === null || entry.lng === undefined))
    errors.push("lat/lng must both be present or absent");
  if (!Array.isArray(entry.sources) || entry.sources.length < 1) errors.push("at least one source required");
  else for (const [i, s] of entry.sources.entries()) {
    if (!s || !isText(s.publisher) || !isText(s.url) || !HTTPS.test(s.url) ||
        !["operator", "municipal-gis", "openstreetmap", "field-observation", "other"].includes(s.type) ||
        !dateOK(s.checkedAt, asOf)) errors.push("invalid source at index " + i);
  }
  return errors;
}

export function validateApproved(entry, asOf = Date.now()) {
  const errors = validateCandidate(entry, asOf);
  if (entry?.status !== "field-verified") errors.push("requires field-verified status");
  if (entry?.approvedForPilot !== true) errors.push("human approval is required");
  if (!entry?.serviceCallConfirmed) errors.push("specific service call not confirmed");
  if (!entry?.directionConfirmed) errors.push("boarding direction not confirmed");
  if (!isText(entry?.stopId)) errors.push("stopId required");
  if (!within(entry?.lat, -35, -22) || !within(entry?.lng, 16, 33))
    errors.push("exact coordinates required");
  if (!isText(entry?.boardingInstructions) || entry.boardingInstructions.trim().length < 12)
    errors.push("actionable boarding instructions required");
  const review = entry?.review;
  if (!isText(review?.approvedBy) || !isText(review?.fieldObserver))
    errors.push("named human approver and field observer required");
  if (!dateOK(review?.approvedAt, asOf) || !dateOK(review?.fieldObservedAt, asOf))
    errors.push("valid approval and observation dates required");
  if (review?.usageRightsCleared !== true)
    errors.push("data reuse rights must be reviewed before publishing");
  if (!entry?.sources?.some(s => s?.type === "field-observation"))
    errors.push("documented on-site observation is required");
  const observation = Date.parse((review?.fieldObservedAt ?? "") + "T00:00:00Z");
  if (!Number.isFinite(observation) || asOf - observation > 90 * 86_400_000)
    errors.push("field check must be within the last 90 days");
  return errors;
}

export function validateCollection(items, mode = "candidate", asOf = Date.now()) {
  if (!Array.isArray(items)) return ["Expected a JSON array"];
  const seen = new Set();
  const errors = [];
  for (const [index, item] of items.entries()) {
    const id = typeof item?.id === "string" ? item.id.trim().toLowerCase() : "";
    if (seen.has(id)) errors.push("duplicate id: " + id);
    seen.add(id);
    const checks = mode === "approved" ? validateApproved(item, asOf) : validateCandidate(item, asOf);
    errors.push(...checks.map(message => "row " + (index + 1) + ": " + message));
  }
  return errors;
}
