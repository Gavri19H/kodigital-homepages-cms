import { describe, expect, it } from "vitest";

import {
  applyVisitorConsent,
  applyVisitorLookup,
  visitorLookupBlocker,
  visitorLookupFillProblem,
} from "../src/admin/conversions/app/flow-draft-helpers";
import {
  applyClickIdFills,
  applyDestinationClickId,
  chosenClickIds,
  CLICK_ID_FILLS,
  clickIdFieldWarning,
  destinationClickIdOptions,
  keepClickIdFills,
  recommendedClickIdField,
} from "../src/admin/conversions/app/visitor-click-ids";

type Item = Record<string, unknown>;

const CONSENT = { canonical_field: "personal_data_consent", source_field: null, fixed_value: "true", required: false, transforms: [] };

function draft(extra: Item[] = [], lookup: Item | null = null): Item {
  return {
    name: "Flow",
    mapping: { fields: [
      { canonical_field: "source_record_id", source_field: "id", fixed_value: null, required: true, transforms: [] },
      { canonical_field: "click_id", source_field: "clickid", fixed_value: null, required: false, transforms: [] },
      CONSENT,
      ...extra,
    ] },
    visitor_lookup: lookup,
  };
}

const LOOKUP = { key_source_field: "clickid", key_kind: "click_id", event_types: ["offer_click"], fill: ["fbc"] };
const FBC_ENTRY = { canonical_field: "fbc", source_field: "kd_visitor_fbc", fixed_value: null, required: false, transforms: [] };

function fields(value: Item): Item[] {
  return (value.mapping as Item).fields as Item[];
}

describe("Find our visitor click IDs", () => {
  it("lists exactly the click IDs the engine accepts", () => {
    expect(CLICK_ID_FILLS.map(({ value }) => value)).toEqual(["gclid", "wbraid", "gbraid", "tblci", "ob_click_id", "newsbreak_callback"]);
  });

  it("does nothing while the lookup is off", () => {
    const off = draft();
    expect(applyClickIdFills(off, ["tblci"])).toBe(off);
  });

  it("adds the chosen click IDs to the fill list and mapping, keeping the other details", () => {
    const next = applyClickIdFills(draft([FBC_ENTRY], LOOKUP), ["tblci", "gclid"]);
    expect((next.visitor_lookup as Item).fill).toEqual(["fbc", "gclid", "tblci"]);
    expect(chosenClickIds(next)).toEqual(["gclid", "tblci"]);
    expect(fields(next).filter((field) => String(field.source_field).startsWith("kd_visitor_")).map((field) => field.canonical_field))
      .toEqual(["fbc", "gclid", "tblci"]);
    const fewer = applyClickIdFills(next, ["gclid"]);
    expect((fewer.visitor_lookup as Item).fill).toEqual(["fbc", "gclid"]);
    expect(fields(fewer).some((field) => field.canonical_field === "tblci")).toBe(false);
  });

  it("never replaces a click ID column the user mapped by hand", () => {
    const own = { canonical_field: "tblci", source_field: "partner_tblci", fixed_value: null, required: false, transforms: [] };
    const next = applyClickIdFills(draft([own], LOOKUP), ["tblci"]);
    expect(fields(next).filter((field) => field.canonical_field === "tblci")).toEqual([own]);
    expect(fields(applyClickIdFills(next, [])).filter((field) => field.canonical_field === "tblci")).toEqual([own]);
  });

  it("keeps the click IDs when the Find our visitor box changes its own choices", () => {
    const before = applyClickIdFills(draft([FBC_ENTRY], LOOKUP), ["tblci"]);
    const boxChange = applyVisitorLookup(before, { ...LOOKUP, fill: ["fbc", "client_user_agent"] } as never);
    expect((boxChange.visitor_lookup as Item).fill).toEqual(["fbc", "client_user_agent"]);
    const kept = keepClickIdFills(before, boxChange);
    expect((kept.visitor_lookup as Item).fill).toEqual(["fbc", "client_user_agent", "tblci"]);
    expect(fields(kept).filter((field) => field.canonical_field === "tblci")).toHaveLength(1);
  });

  it("removes the added click ID columns when the lookup is turned off", () => {
    const before = applyClickIdFills(draft([FBC_ENTRY], LOOKUP), ["tblci"]);
    for (const off of [applyVisitorLookup(before, null), applyVisitorConsent(before, false)]) {
      const kept = keepClickIdFills(before, off);
      expect(kept.visitor_lookup).toBeNull();
      expect(fields(kept).some((field) => field.canonical_field === "tblci")).toBe(false);
    }
  });
});

describe("click-ID-only Find our visitor (Taboola-only Flow)", () => {
  const spec = { key_source_field: "clickid", key_kind: "click_id" as const, event_types: ["offer_click"], fill: [] };

  it("turns on without Facebook click ID, IP or browser, then fills only the click ID", () => {
    const base = draft();
    expect(visitorLookupBlocker(base, spec)).toBeNull();
    const on = applyVisitorLookup(base, spec);
    expect(visitorLookupFillProblem(on)).toMatch(/at least one detail or ad click ID/);
    const taboola = applyClickIdFills(on, ["tblci"]);
    expect((taboola.visitor_lookup as Item).fill).toEqual(["tblci"]);
    expect(visitorLookupFillProblem(taboola)).toBeNull();
    expect(fields(taboola).map((field) => field.canonical_field)).not.toContain("fbc");
    expect(fields(taboola).map((field) => field.canonical_field)).not.toContain("client_ip_address");
  });

  it("still needs the consent box, even for click IDs only", () => {
    const withoutConsent = { ...draft(), mapping: { fields: fields(draft()).filter((field) => field.canonical_field !== "personal_data_consent") } };
    expect(visitorLookupBlocker(withoutConsent, spec)).toBe("Tick the agreement box first.");
  });
});

describe("destination click ID choice", () => {
  it("recommends each platform's own click ID", () => {
    expect(recommendedClickIdField("taboola")).toBe("tblci");
    expect(recommendedClickIdField("outbrain")).toBe("ob_click_id");
    expect(recommendedClickIdField("newsbreak")).toBe("newsbreak_callback");
    expect(recommendedClickIdField("google_data_manager")).toBe("gclid");
    expect(recommendedClickIdField("meta")).toBeNull();
  });

  it("offers the partner field, the platform's click ID and other mapped click IDs; none for Facebook", () => {
    const withIds = applyClickIdFills(draft([FBC_ENTRY], LOOKUP), ["gclid", "tblci"]);
    expect(destinationClickIdOptions(withIds, "taboola").map(({ value }) => value)).toEqual(["click_id", "tblci", "gclid"]);
    expect(destinationClickIdOptions(withIds, "taboola")[1]?.label).toBe("Taboola click ID (tblci) (recommended)");
    expect(destinationClickIdOptions(draft(), "generic_https").map(({ value }) => value)).toEqual(["click_id"]);
    expect(destinationClickIdOptions(withIds, "meta")).toEqual([]);
  });

  it("warns when nothing fills the chosen click ID, and sets the field", () => {
    expect(clickIdFieldWarning(draft(), "tblci")).toMatch(/Find our visitor/);
    expect(clickIdFieldWarning(applyClickIdFills(draft([], LOOKUP), ["tblci"]), "tblci")).toBeNull();
    expect(clickIdFieldWarning(draft(), "click_id")).toBeNull();
    expect(applyDestinationClickId({ click_id_field: "click_id", event_name: "x" }, "tblci"))
      .toEqual({ click_id_field: "tblci", event_name: "x" });
  });
});
