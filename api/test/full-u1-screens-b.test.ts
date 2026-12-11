// FULL-U1 (sweep screens B).
// SB-1: Lead offer › Who can get it › "Day ends at" saves with the lead offer row (owner "lead-offer", the same PATCH
// as Daily cap / Cap / Count): the moved time-zone picker's own value is cap_timezone, and it is never counted as an
// edit of the page's old form (whose save sent cap_timezone null).
// SB-2: Theme · Progress › Step names: the first named step is saved — the PUT body carries the steps group's
// required yes/no and screen list (as their defaults), checked with the real progress gate.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { progressWriteBody, studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const bindings = Object.assign(Object.create(null), ...SPEC_FILES.map(file => file.bindings)) as Record<string, any>;
const dayEndsAt = "scr-lead-offer/who-can-get-it/day-ends-at";

describe("FULL-U1 SB-1 — Day ends at is the lead offer row's cap_timezone", () => {
  it("binds the picker to the lead-offer record with Daily cap, Cap and Count", () => {
    for (const label of ["daily-cap", "cap", "count"]) {
      expect(bindings["scr-lead-offer/who-can-get-it/" + label].owner, label).toBe("lead-offer");
    }
    expect(bindings[dayEndsAt]).toEqual({ kind: "widget", widget: "offers-legacy", owner: "lead-offer",
      config: { selector: "#lg-edit-cap-timezone", value: "cap_timezone" }, owns: ["cap_timezone"], covers: [dayEndsAt] });
  });

  it("the moved picker reads and writes the record's column and leaves the page form's edit count alone", () => {
    const widget = readFileSync(new URL("../src/admin/leadgen/inspector/widgets/offers-legacy.ts", import.meta.url), "utf8");
    const host = readFileSync(new URL("../src/admin/leadgen/inspector/native-host.ts", import.meta.url), "utf8");
    expect(widget).toContain("if (picker) record[valuePath] = picker.value === '' ? null : picker.value;");
    expect(widget).toContain("if (config.value) slot.setAttribute('data-offers-legacy-record', '');");
    expect(host).toContain("if (slot.hasAttribute('data-offers-legacy-record')) return;");
  });
});

describe("FULL-U1 SB-2 — the first named progress step saves", () => {
  // Quote 16 has no stored progress settings in the committed snapshot (leadgen_dyn_quote_settings holds none), so
  // GET /dyn/l6/progress answers {} and the first "+ Add step" is the whole steps group (the sweep's request).
  const firstStep = { sections: { segments: [{ label: "SWB STEP 0", screens: [] }] } };

  it("before: the step alone is refused by the progress gate (the sweep's 400)", () => {
    expect(progressArea.validate(firstStep).map(issue => issue.path).sort()).toEqual(["sections.hide_on", "sections.hide_unmapped"]);
  });

  it("after: the PUT body adds the two defaults and passes the gate; stored values are kept; no steps → unchanged", () => {
    const body = progressWriteBody(firstStep);
    expect(body).toEqual({ sections: { segments: firstStep.sections.segments, hide_unmapped: false, hide_on: [] } });
    expect(progressArea.validate(body)).toEqual([]);
    expect(firstStep).toEqual({ sections: { segments: [{ label: "SWB STEP 0", screens: [] }] } });
    const stored = { sections: { segments: [{ label: "A", screens: [] }], hide_unmapped: true, hide_on: [], count_current: true } };
    expect(progressWriteBody(stored)).toBe(stored);
    const counterOnly = { counter: { hide_on: [], place: "header", format: "step_words" } };
    expect(progressWriteBody(counterOnly)).toBe(counterOnly);
  });

  it("is the body the progress record sends (embedded in the Studio records script)", () => {
    expect(studioRecordsScript()).toContain("register('quote-area:progress', {");
    const script = studioRecordsScript();
    const provider = script.slice(script.indexOf("register('quote-area:progress', {"), script.indexOf("register('quote-area:flow', {"));
    expect(provider).toContain("function progressWriteBody(record)");
  });
});

// SB-3 / SB-4: page-script wiring; the driven product proof is the Chromium run (FULL-U1 evidence sb3.mjs, sb4.mjs).
describe("FULL-U1 SB-3 — Fill from offer offers this split's offers and shows its stored value", () => {
  it("the binding is the split's number column with All remaining as its absent choice", () => {
    expect(bindings["scr-traffic-split/settings/fill-from-offer"]).toMatchObject({
      kind: "scalar", path: "backfill_source_offer_id", absentOption: "All remaining", number: { min: 1, step: 1 } });
  });
  it("a stored null number column shows its absent choice (engine), the split's offers are its choices (native host)", () => {
    const engine = readFileSync(new URL("../src/admin/leadgen/inspector/engine.ts", import.meta.url), "utf8");
    const host = readFileSync(new URL("../src/admin/leadgen/inspector/native-host.ts", import.meta.url), "utf8");
    expect(engine).toContain("(stored === null && binding.number && binding.absentOption !== undefined && !binding.valueMap)");
    expect(host).toContain("request(api + '/auctions/' + encodeURIComponent(ids.auction) + '/offers')");
  });
});

describe("FULL-U1 SB-4 — the logos strip settings are read again when their tab opens", () => {
  it("re-reads the strip (no logo row) on a tab click of its screen", () => {
    const source = readFileSync(new URL("../src/admin/leadgen/inspector/spec/screens-theme.ts", import.meta.url), "utf8");
    expect(source).toContain("if (view && view.contains(tab)) setTimeout(decorateRows, 0);");
  });
});

describe("FULL-U1 SB-5 — a moved offer block replaces the inert drawings of the rows it covers", () => {
  it("Prices › Codes covers its two toggles, the settings block covers currency, Show prices in and Exchange rates", () => {
    expect(bindings["scr-product-offer/prices/codes"]).toMatchObject({ kind: "widget", widget: "offers-legacy",
      covers: ["scr-product-offer/prices/codes", "scr-product-offer/prices/codes-from-the-link",
        "scr-product-offer/prices/accept-any-promotion-code-from-the-link"] });
    const widget = readFileSync(new URL("../src/admin/leadgen/inspector/widgets/offers-legacy.ts", import.meta.url), "utf8");
    expect(widget).toContain("if (ctx.covered[id] && ctx.covered[id] !== ownRow) ctx.covered[id].hidden = true;");
  });
});
