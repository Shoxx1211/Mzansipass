/** CLI: npm-free, review-gated publication of the pilot boarding dataset.
 * --check: used in CI and fails if generated live data is stale.
 * --write: run ONLY after human-approved records are committed.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateCollection } from "./rules.mjs";

const at = path => fileURLToPath(new URL(path, import.meta.url));
const read = path => JSON.parse(readFileSync(at(path), "utf8"));
const candidates = read("../../data/boarding-evidence/research-candidates.json");
const approved = read("../../data/boarding-evidence/approved-pilot.json");
const errors = [
  ...validateCollection(candidates).map(e => "candidates: " + e),
  ...validateCollection(approved, "approved").map(e => "approved: " + e),
];
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  const expected = JSON.stringify(approved, null, 2) + "\n";
  const livePath = at("../../frontend/src/data/verifiedBoardingStops.json");
  if (process.argv.includes("--write")) {
    writeFileSync(livePath, expected);
    console.log("Published human-reviewed pilot records:", approved.length);
  } else if (readFileSync(livePath, "utf8") !== expected) {
    console.error("Live dataset differs from approved-pilot.json. Run node scripts/boarding-evidence/check.mjs --write after review.");
    process.exitCode = 1;
  } else {
    console.log("Route evidence validated; human-approved live stops:", approved.length);
  }
}
