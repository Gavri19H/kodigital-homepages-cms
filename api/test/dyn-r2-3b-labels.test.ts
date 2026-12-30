import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Release 2, lane 3b, "checklist labels in a file of their own": the side panel's checklist, imported alone, ended in
// "Cannot access 'LEADGEN_ELIGIBILITY_REASON_LABELS' before initialization", because it read its labels from the whole offer editor.
// Each module is loaded first in a Node process of its own, as native modules: a test file's own imports, or one bundle, hide the cycle.
const API = fileURLToPath(new URL("../", import.meta.url));
const LEADGEN = "src/admin/leadgen/";
const CHECKLIST = "inspector/widgets/build-checklist", OFFERS = "ui-offers", BOARD = "quotes-tabs/funnel";

const CHILD = String.raw`
import { createRequire, registerHooks } from "node:module";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
const [api, leadgen, entry] = process.argv.slice(1);
const { transformSync } = createRequire(api + "package.json")("esbuild");
const isFile = path => statSync(path, { throwIfNoEntry: false })?.isFile();
const importer = new Map([[api + leadgen + entry + ".ts", undefined]]);
registerHooks({
  resolve(name, context, next) {
    if (!name.startsWith(".") || !context.parentURL?.startsWith("file:")) return next(name, context);
    const base = fileURLToPath(new URL(name, context.parentURL));
    const path = [base, base + ".ts", base + ".tsx", base + "/index.ts", base.replace(/\.js$/, ".ts")].find(isFile);
    if (!path) return next(name, context);
    if (!importer.has(path)) importer.set(path, fileURLToPath(context.parentURL));
    return { url: pathToFileURL(path).href, shortCircuit: true };
  },
  load(url, context, next) {
    const path = url.startsWith("file:") ? fileURLToPath(url) : "";
    if (path.endsWith(".json")) return { format: "module", source: "export default " + readFileSync(path, "utf8"), shortCircuit: true };
    if (!/\.tsx?$/.test(path)) return next(url, context);
    const source = transformSync(readFileSync(path, "utf8"), { loader: path.endsWith("x") ? "tsx" : "ts", format: "esm", target: "node22", sourcefile: path }).code;
    return { format: "module", source, shortCircuit: true };
  },
});
const load = name => import(pathToFileURL(api + leadgen + name + ".ts").href);
const out = { error: null };
try { await load(entry); } catch (error) { out.error = error.name + ": " + error.message; }
// Who imported whom, from the module asked for down to the offer editor; empty when it is not among the imports.
out.wayToOffers = [];
const offers = api + leadgen + "ui-offers.ts";
for (let at = importer.has(offers) ? offers : undefined; at; at = importer.get(at)) out.wayToOffers.unshift(at.slice(api.length + leadgen.length));
if (!out.error && entry === "quotes-tabs/funnel") {
  const { buildChecklistHost } = await load("inspector/widgets/build-checklist");
  const { eligibilityReasonLabel, renderEligibilityReasons } = await load("ui-offers");
  const { QUOTE_EDITOR_SCRIPT_V2 } = await load("quotes-tabs/funnel");
  const table = (script, name) => JSON.parse(script.match(new RegExp("^\\s*var " + name + " = (\\{.*\\});$", "m"))?.[1] ?? "null");
  const codes = JSON.parse(process.env.LABEL_CODES);
  const each = label => Object.fromEntries(codes.map(code => [code, label(code)]));
  const checklist = builder => { const { script } = buildChecklistHost("qt_labels", null, builder); return { reasons: table(script, "eligibilityLabels"), blocks: table(script, "blockLabels") }; };
  out.board = table(QUOTE_EDITOR_SCRIPT_V2, "ELIGIBILITY_REASON_LABELS");
  out.checklist = { builder: checklist(true), classic: checklist(false) };
  out.offers = {
    builder: each(code => eligibilityReasonLabel(code)), classic: each(code => eligibilityReasonLabel(code, false)),
    lines: renderEligibilityReasons(codes, { last_test_at: null, last_test_source: null }),
    unknown: [eligibilityReasonLabel("new_reason"), eligibilityReasonLabel("new_reason", false)],
  };
}
process.stdout.write(JSON.stringify(out));
`;

type Labels = Record<string, string>;
type ChecklistLabels = { reasons: Labels; blocks: Labels };
interface Loaded {
  error: string | null; wayToOffers: string[]; board: Labels;
  checklist: { builder: ChecklistLabels; classic: ChecklistLabels };
  offers: { builder: Labels; classic: Labels; lines: string; unknown: string[] };
}

// Release 1 (84deeef36), ui-offers.ts:249-258 and the checklist's own copy: the older editor keeps them letter for letter.
const RELEASE_1: Labels = {
  no_active_schema: "No active payload schema",
  schema_validation_errors: "Active payload schema has validation errors",
  test_untested: "Provider test has not been run yet",
  test_failed: "Last provider test failed",
  endpoint_missing: "No endpoint configured for the live (production) environment",
  invalid_headers: "A request header cannot resolve (empty name or missing macro/secret reference)",
  carrier_parse_missing: "Response parsing (carrier parse) is not configured",
  carrier_parse_invalid: "Response parsing (carrier parse) configuration is invalid",
};
// The CMS's short set came with release 2 (T456); release 1 had no second set. As on d2e62ad12.
const SHORT: Labels = {
  no_active_schema: "No active fields",
  schema_validation_errors: "Check fields",
  test_untested: "Not tested",
  test_failed: "Test failed",
  endpoint_missing: "Missing live address",
  invalid_headers: "Check request headers",
  carrier_parse_missing: "Missing response rules",
  carrier_parse_invalid: "Check response rules",
};
// Release 1, quotes-tabs/shared.ts PREFLIGHT_BLOCK_CODE_LABELS: the checklist's other table.
const BLOCKS: Labels = {
  missing_required_provider_fields: "Missing required provider fields",
  orphaned_provider_fields: "Mapped provider fields no longer exist in the active payload schema",
  type_conversion_invalid: "Answer type conversion is invalid for provider fields",
  payload_schema_version_missing: "The selected offer has no active payload schema version",
  dependency_missing_field: "A visibility condition references a missing field",
  mapping_incomplete: "Offer mapping is incomplete",
  auction_config_invalid: "Auction configuration is invalid",
  offer_ineligible: "Participating offer is not eligible for live auction",
};

const seen = new Map<string, Loaded>();
function loadFirst(entry: string): Loaded {
  let loaded = seen.get(entry);
  if (!loaded) {
    const child = spawnSync(process.execPath, ["--input-type=module", "--eval", CHILD, API, LEADGEN, entry],
      { cwd: API, encoding: "utf8", maxBuffer: 1 << 26, timeout: 110_000, env: { ...process.env, NODE_OPTIONS: "", LABEL_CODES: JSON.stringify(Object.keys(RELEASE_1)) } });
    if (child.status !== 0) throw new Error(`${entry}: the loading process ended with ${child.status}: ${child.error?.message ?? child.stderr}`);
    loaded = JSON.parse(child.stdout) as Loaded;
    seen.set(entry, loaded);
  }
  return loaded;
}

describe("Release 2, 3b: the checklist's labels in a file of their own", () => {
  for (const entry of [CHECKLIST, OFFERS, BOARD, "ui-payload-builder"]) {
    it(`${entry} loads when it is the first import`, () => {
      expect(loadFirst(entry).error).toBe(null);
    }, 120_000);
  }

  it("the checklist does not reach the offer editor through its imports", () => {
    expect(loadFirst(CHECKLIST).wayToOffers).toEqual([]);
  }, 120_000);

  // With the board first every module loaded before the correction too, so these two hold the words on both sides of it.
  it("the checklist shows release 1's labels in the older editor and the short ones in the CMS", () => {
    const { checklist } = loadFirst(BOARD);
    expect(checklist.classic).toEqual({ reasons: RELEASE_1, blocks: BLOCKS });
    expect(checklist.builder).toEqual({ reasons: SHORT, blocks: BLOCKS });
  }, 120_000);

  it("the offer editor and the board show the same labels, and name a reason they do not know as release 1 did", () => {
    const { offers, board } = loadFirst(BOARD);
    expect(offers.classic).toEqual(RELEASE_1);
    expect(offers.builder).toEqual(SHORT);
    expect(board).toEqual(SHORT);
    expect(offers.lines).toBe(`<ul class="lg-eligibility-reasons">${Object.entries(SHORT)
      .map(([code, label]) => `<li data-eligibility-reason="${code}">${label}</li>`).join("")}</ul>`);
    expect(offers.unknown).toEqual(["Blocked (new reason)", "Blocked (new reason)"]);
  }, 120_000);
});
