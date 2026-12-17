// LeadGen Phase 5 — the pure Section domain logic (src/leadgen/sections.ts).
// No DB: every referential check takes injected Offer/schema info. Covers
// validateSection (§12.1), the §12.4 mapping-reference block, the §12.11
// per-edge mappingCompleteness (all four states), the §12.1 derived-index
// rebuild, and the §12.11/§35.1 publish gate.

import { describe, expect, it } from "vitest";
import {
  edgeValidationStatus,
  mappingCompleteness,
  rebuildDerivedIndexes,
  requiredFieldGaps,
  sectionValidationStatus,
  toMappingStatusColumn,
  validateMappingReferences,
  validateSection,
  type LeadgenAnswerMapEdge,
  type OfferSchemaInfo,
} from "../src/leadgen/sections";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import type { LeadgenPayloadNodeType } from "../src/leadgen/payload";

const CONTENT: LeadgenSectionContent = {
  components: [
    { type: "TwoButtonYesNo", question_id: "q1", question_key: "insured_q", internal_field: "currently_insured", answer_type: "boolean" },
  ],
};

function offerSchema(overrides: Partial<OfferSchemaInfo> = {}): OfferSchemaInfo {
  return {
    status: "active",
    activity: "quote_funnel",
    vertical: "life",
    active_schema_id: 10,
    active_schema_public_id: "lgp_TEST",
    fieldTypes: new Map<string, LeadgenPayloadNodeType>([
      ["data.insured", "boolean"],
      ["data.name", "string"],
    ]),
    requiredFieldPaths: ["data.insured"],
    ...overrides,
  };
}

function edge(overrides: Partial<LeadgenAnswerMapEdge> = {}): LeadgenAnswerMapEdge {
  return {
    question_id: "q1",
    question_key: "insured_q",
    internal_field: "currently_insured",
    answer_type: "boolean",
    offer_id: 1,
    offer_payload_field_path: "data.insured",
    provider_expected_type: "boolean",
    output_value_map: null,
    value_transform: null,
    required_for_offer: true,
    default_value: null,
    fallback_value: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// validateSection (§12.1)
// ---------------------------------------------------------------------------

describe("validateSection — §12.1 fields + content", () => {
  function baseBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      section_name: "Insured?",
      activity: "quote_funnel",
      vertical: "life",
      headline_text: "Are you insured?",
      content_json: JSON.stringify(CONTENT),
      ...overrides,
    };
  }

  it("accepts a well-formed Section", () => {
    const { errors, value } = validateSection(baseBody());
    expect(errors).toEqual({});
    expect(value).not.toBeNull();
    expect(value?.continue_mode).toBe("button");
    expect(value?.status).toBe("active");
    expect(value?.content.components).toHaveLength(1);
  });

  it("rejects each missing required §12.1 field", () => {
    for (const field of ["section_name", "activity", "vertical", "headline_text"]) {
      const body = baseBody();
      delete body[field];
      const { value, errors } = validateSection(body);
      expect(value, `missing ${field}`).toBeNull();
      expect(errors[field]).toBeTruthy();
    }
  });

  it("surfaces Stage-A content errors under content.* paths", () => {
    const { value, errors } = validateSection(baseBody({ content_json: JSON.stringify({ components: [] }) }));
    expect(value).toBeNull();
    expect(Object.keys(errors).some((k) => k.startsWith("content."))).toBe(true);
  });

  it("rejects a malformed content_json", () => {
    const { value, errors } = validateSection(baseBody({ content_json: "{not json" }));
    expect(value).toBeNull();
    expect(errors["content_json"]).toContain("valid JSON");
  });

  it("rejects a non-curated design override key (§14.8)", () => {
    const { value, errors } = validateSection(baseBody({ design_overrides: { evilCss: "x" } }));
    expect(value).toBeNull();
    expect(errors["design_overrides.evilCss"]).toBeTruthy();
  });

  it("rejects arbitrary CSS in a curated override value (§14.10)", () => {
    const { value, errors } = validateSection(baseBody({ design_overrides: { iconColor: "red;}body{display:none" } }));
    expect(value).toBeNull();
    expect(errors["design_overrides.iconColor"]).toBeTruthy();
  });

  it("MAJOR-1: rejects HTML-attribute breakout quotes in a Section-level override (\" ' `)", () => {
    // The CSS_ESCAPE_RE here MUST stay byte-identical to content-schema.ts and
    // catch the proven stored-XSS payload + its `'`/backtick variants — pre-fix
    // this override validated clean and reached the funnel renderer.
    for (const value of ['red" autofocus onfocus="alert`1`', "x' onmouseover='y", "a`b`c"]) {
      const { value: v, errors } = validateSection(baseBody({ design_overrides: { buttonText: value } }));
      expect(v, value).toBeNull();
      expect(errors["design_overrides.buttonText"], value).toBeTruthy();
    }
  });

  it("rejects an invalid continue_mode", () => {
    const { value, errors } = validateSection(baseBody({ continue_mode: "teleport" }));
    expect(value).toBeNull();
    expect(errors["continue_mode"]).toBeTruthy();
  });

  // v3.1 §9.3 — the SAVE path (validateSection → problems[]) that sections-
  // handlers.ts returns to the client. Tests THROUGH the real producer, not the
  // content validator in isolation: maps.enabled + zero jobs must ride the save
  // as a non-blocking, path-precise, component-scoped `problems[]` warning (the
  // amber-banner signal); the save still succeeds (value !== null).
  const ZIP_MAPS_CONTENT = (jobs: { validate: boolean; auction: boolean; autocomplete: boolean }) =>
    JSON.stringify({
      components: [
        { type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "zip", props: { maps: { enabled: true, jobs } } },
      ],
    });

  it("§9.3 emits maps_no_job as a path-precise component-scoped problems[] warning on save (0 jobs)", () => {
    const { value, errors, problems } = validateSection(
      baseBody({ content_json: ZIP_MAPS_CONTENT({ validate: false, auction: false, autocomplete: false }) }),
    );
    expect(errors).toEqual({});
    expect(value).not.toBeNull(); // non-blocking — the save succeeds
    const mapsNoJob = problems.filter((p) => p.message.includes("does nothing at runtime"));
    expect(mapsNoJob).toHaveLength(1);
    const p0 = mapsNoJob[0];
    expect(p0).toBeDefined();
    expect(p0?.severity).toBe("warning");
    expect(p0?.scope).toBe("component");
    expect(p0?.path).toBe("components[0].props.maps");
  });

  it("§9.3 emits NO maps_no_job problem when at least one job is selected", () => {
    const { value, problems } = validateSection(
      baseBody({ content_json: ZIP_MAPS_CONTENT({ validate: true, auction: false, autocomplete: false }) }),
    );
    expect(value).not.toBeNull();
    expect(problems.some((p) => p.message.includes("does nothing at runtime"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// §12.4 mapping-reference guards
// ---------------------------------------------------------------------------

describe("validateMappingReferences — §12.4 archived / mismatched / schema-less", () => {
  const section = { activity: "quote_funnel", vertical: "life" };

  it("passes for an active, matching Offer with an active schema", () => {
    const errors = validateMappingReferences(section, [edge()], new Map([[1, offerSchema()]]));
    expect(errors).toEqual({});
  });

  it("blocks an unknown Offer", () => {
    const errors = validateMappingReferences(section, [edge()], new Map());
    expect(errors["answer_maps[0].offer_id"]).toContain("unknown offer");
  });

  it("blocks an archived Offer", () => {
    const errors = validateMappingReferences(section, [edge()], new Map([[1, offerSchema({ status: "archived" })]]));
    expect(errors["answer_maps[0].offer_id"]).toContain("archived");
  });

  it("blocks an activity/vertical mismatch", () => {
    const errors = validateMappingReferences(section, [edge()], new Map([[1, offerSchema({ vertical: "auto" })]]));
    expect(errors["answer_maps[0].offer_id"]).toContain("does not match");
  });

  it("blocks an Offer with no active payload schema", () => {
    const errors = validateMappingReferences(
      section,
      [edge()],
      new Map([[1, offerSchema({ active_schema_id: null })]]),
    );
    expect(errors["answer_maps[0].offer_id"]).toContain("no active payload schema");
  });
});

// ---------------------------------------------------------------------------
// §12.11 per-edge completeness — all four states
// ---------------------------------------------------------------------------

describe("mappingCompleteness — §12.11 four states", () => {
  it("complete: field exists, types line up, required field bound", () => {
    expect(mappingCompleteness(edge(), offerSchema(), null)).toBe("complete");
  });

  it("missing_required: a required edge with no bound internal_field", () => {
    expect(mappingCompleteness(edge({ internal_field: "" }), offerSchema(), null)).toBe("missing_required");
  });

  it("type_mismatch: the edge provider type disagrees with the schema node", () => {
    expect(mappingCompleteness(edge({ provider_expected_type: "string" }), offerSchema(), null)).toBe("type_mismatch");
  });

  it("orphaned: the field path no longer exists in the active schema (or no schema)", () => {
    expect(mappingCompleteness(edge({ offer_payload_field_path: "data.ghost" }), offerSchema(), null)).toBe("orphaned");
    expect(mappingCompleteness(edge(), null, null)).toBe("orphaned");
    expect(mappingCompleteness(edge(), offerSchema({ active_schema_id: null }), null)).toBe("orphaned");
  });

  it("a value_map makes any answer_type coercible (no type_mismatch)", () => {
    // answer boolean → provider number would mismatch, but a map bridges it.
    const withMap = edge({ provider_expected_type: "number", offer_payload_field_path: "data.name", output_value_map: { true: 1 } });
    // data.name is a string node → still a schema-type disagreement → mismatch.
    expect(mappingCompleteness(withMap, offerSchema(), null)).toBe("type_mismatch");
    // aligned to a number node → complete via the map.
    const numSchema = offerSchema({
      fieldTypes: new Map<string, LeadgenPayloadNodeType>([["data.score", "number"]]),
      requiredFieldPaths: [],
    });
    expect(mappingCompleteness(edge({ provider_expected_type: "number", offer_payload_field_path: "data.score", output_value_map: { true: 1 }, required_for_offer: false }), numSchema, null)).toBe("complete");
  });

  it("OWNER 2026-09-28 (review M3): a multi-select into a number / yes-no / fixed-options field is a type problem even WITH a value list; into text or a list it is complete", () => {
    const schema = offerSchema({
      fieldTypes: new Map<string, LeadgenPayloadNodeType>([
        ["data.count", "number"],
        ["data.flag", "boolean"],
        ["data.band", "enum"],
        ["data.name", "string"],
        ["data.list", "array"],
      ]),
      requiredFieldPaths: [],
    });
    const multi = (path: string, type: string, map: Record<string, string> | null) =>
      edge({ answer_type: "array", offer_payload_field_path: path, provider_expected_type: type as never, output_value_map: map, required_for_offer: false });
    // payload.ts maps the list value by value and then gets an ARRAY: a number,
    // yes-no or fixed-options field refuses it, so nothing is ever sent there
    expect(mappingCompleteness(multi("data.count", "number", { fire: "1", flood: "2" }), schema, ["fire", "flood"])).toBe("type_mismatch");
    expect(mappingCompleteness(multi("data.flag", "boolean", { fire: "true" }), schema, ["fire"])).toBe("type_mismatch");
    expect(mappingCompleteness(multi("data.band", "enum", { fire: "low" }), schema, ["fire"])).toBe("type_mismatch");
    expect(mappingCompleteness(multi("data.band", "enum", null), schema, ["fire"])).toBe("type_mismatch");
    // a text field takes the list comma-joined; a list field takes it as is
    expect(mappingCompleteness(multi("data.name", "string", { fire: "FIRE" }), schema, ["fire"])).toBe("complete");
    expect(mappingCompleteness(multi("data.list", "array", null), schema, ["fire"])).toBe("complete");
  });

  it("toMappingStatusColumn maps missing_required → the DDL-storable incomplete", () => {
    expect(toMappingStatusColumn("missing_required")).toBe("incomplete");
    expect(toMappingStatusColumn("complete")).toBe("complete");
    expect(toMappingStatusColumn("type_mismatch")).toBe("type_mismatch");
    expect(toMappingStatusColumn("orphaned")).toBe("orphaned");
    expect(edgeValidationStatus("complete")).toBe("ok");
    expect(edgeValidationStatus("orphaned")).toBe("error");
  });
});

// ---------------------------------------------------------------------------
// §12.1 derived-index rebuild
// ---------------------------------------------------------------------------

describe("rebuildDerivedIndexes — §12.1 server rebuild from content_json", () => {
  const offerSchemas = new Map([[1, offerSchema()]]);

  it("produces a complete answer-map row + available-offer row, schema pinned", () => {
    const result = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [edge()], offerSchemas });
    expect(result.answerMaps).toHaveLength(1);
    const row = result.answerMaps[0];
    expect(row?.mapping_completeness).toBe("complete");
    expect(row?.mapping_status).toBe("complete");
    expect(row?.validation_status).toBe("ok");
    expect(row?.payload_schema_id).toBe(10);
    expect(row?.payload_schema_public_id).toBe("lgp_TEST");

    expect(result.availableOffers).toHaveLength(1);
    const off = result.availableOffers[0];
    expect(off?.offer_id).toBe(1);
    expect(off?.mapping_state).toBe("complete");
    expect(off?.required_fields_total).toBe(1);
    expect(off?.required_fields_mapped).toBe(1);
    expect(off?.selected).toBe(true);
  });

  it("drops an edge whose question_id is not in content_json", () => {
    const result = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [edge({ question_id: "ghost" })], offerSchemas });
    expect(result.answerMaps).toHaveLength(0);
    expect(result.availableOffers).toHaveLength(0);
  });

  it("missing_required edge → mapping_status incomplete + offer mapping_state incomplete", () => {
    const result = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [edge({ internal_field: "" })], offerSchemas });
    expect(result.answerMaps[0]?.mapping_status).toBe("incomplete");
    expect(result.answerMaps[0]?.validation_status).toBe("error");
    expect(result.availableOffers[0]?.mapping_state).toBe("incomplete");
    expect(result.availableOffers[0]?.required_fields_mapped).toBe(0);
  });

  it("type_mismatch edge → offer mapping_state invalid", () => {
    const result = rebuildDerivedIndexes({
      content: CONTENT,
      answerMaps: [edge({ provider_expected_type: "string" })],
      offerSchemas,
    });
    expect(result.answerMaps[0]?.mapping_status).toBe("type_mismatch");
    expect(result.availableOffers[0]?.mapping_state).toBe("invalid");
  });

  it("a selected-but-unmapped Offer is 'selected' with 0 mapped", () => {
    const result = rebuildDerivedIndexes({
      content: CONTENT,
      answerMaps: [],
      offerSchemas,
      selectedOfferIds: new Set([1]),
    });
    expect(result.availableOffers).toHaveLength(1);
    expect(result.availableOffers[0]?.mapping_state).toBe("selected");
    expect(result.availableOffers[0]?.required_fields_total).toBe(1);
    expect(result.availableOffers[0]?.required_fields_mapped).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// §12.11 / §35.1 publish gate
// ---------------------------------------------------------------------------

describe("sectionValidationStatus — §12.11 publish gate", () => {
  const offerSchemas = new Map([[1, offerSchema()]]);

  it("ok + publishable when every required field is completely mapped", () => {
    const rebuilt = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [edge()], offerSchemas });
    const verdict = sectionValidationStatus(rebuilt);
    expect(verdict.status).toBe("ok");
    expect(verdict.publishable).toBe(true);
  });

  it("error + not publishable when an Offer has a type_mismatch row", () => {
    const rebuilt = rebuildDerivedIndexes({
      content: CONTENT,
      answerMaps: [edge({ provider_expected_type: "string" })],
      offerSchemas,
    });
    const verdict = sectionValidationStatus(rebuilt);
    expect(verdict.status).toBe("error");
    expect(verdict.publishable).toBe(false);
    expect(verdict.offers[0]?.reasons.length).toBeGreaterThan(0);
  });

  // #27: was "error when a selected Offer has an unmapped required field (§35.1)".
  // A required field may live on another card of the path; that is now checked
  // per funnel path (requiredFieldGaps), so the card itself is ok.
  it("#27: ok when a selected Offer maps none of its required fields on this card (checked per funnel path)", () => {
    const rebuilt = rebuildDerivedIndexes({
      content: CONTENT,
      answerMaps: [],
      offerSchemas,
      selectedOfferIds: new Set([1]),
    });
    const verdict = sectionValidationStatus(rebuilt);
    expect(verdict.status).toBe("ok");
    expect(verdict.publishable).toBe(true);
  });

  it("publishable when a selected Offer has 0 required fields (nothing to map)", () => {
    const noRequired = new Map([[1, offerSchema({ requiredFieldPaths: [] })]]);
    const rebuilt = rebuildDerivedIndexes({
      content: CONTENT,
      answerMaps: [],
      offerSchemas: noRequired,
      selectedOfferIds: new Set([1]),
    });
    const verdict = sectionValidationStatus(rebuilt);
    expect(verdict.status).toBe("ok");
    expect(verdict.publishable).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// #27: the card verdict counts only the card's own rows
// ---------------------------------------------------------------------------

describe("#27 — card verdict from the card's own rows only", () => {
  const offerSchemas = new Map([[1, offerSchema()]]);
  // A non-required field of the partner, complete; the required data.insured lives on another card.
  const otherField = edge({ offer_payload_field_path: "data.name", provider_expected_type: "string", required_for_offer: false });

  it("allow: maps 0 of 1 required fields, own rows complete → complete, ok, publishable (counts kept)", () => {
    const rebuilt = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [otherField], offerSchemas });
    expect(rebuilt.answerMaps[0]?.mapping_completeness).toBe("complete");
    expect(rebuilt.availableOffers[0]).toMatchObject({ mapping_state: "complete", required_fields_total: 1, required_fields_mapped: 0 });
    const verdict = sectionValidationStatus(rebuilt);
    expect(verdict.offers[0]?.validation_status).toBe("ok");
    expect(verdict.offers[0]?.reasons).toEqual([]);
    expect(verdict.publishable).toBe(true);
  });

  it("refuse: an own missing_required edge stays incomplete + error", () => {
    const rebuilt = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [edge({ internal_field: "" })], offerSchemas });
    expect(rebuilt.availableOffers[0]?.mapping_state).toBe("incomplete");
    const verdict = sectionValidationStatus(rebuilt);
    expect(verdict.offers[0]?.validation_status).toBe("error");
    expect(verdict.publishable).toBe(false);
  });

  it("refuse: an own orphaned or type-mismatch edge stays invalid + error", () => {
    for (const bad of [edge({ offer_payload_field_path: "data.ghost" }), edge({ provider_expected_type: "string" })]) {
      const rebuilt = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [otherField, bad], offerSchemas });
      expect(rebuilt.availableOffers[0]?.mapping_state).toBe("invalid");
      const verdict = sectionValidationStatus(rebuilt);
      expect(verdict.offers[0]?.validation_status).toBe("error");
      expect(verdict.publishable).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// #27: required partner fields per funnel path
// ---------------------------------------------------------------------------

describe("requiredFieldGaps", () => {
  const asked = new Map<number, ReadonlySet<string>>([
    [1, new Set(["7|lead.zip"])],
    [2, new Set(["7|lead.zip"])],
    [3, new Set(["7|lead.name"])],
  ]);
  const req = [{ offer_id: 7, paths: ["lead.zip"] }];

  it("allow: the field is on a fixed slot → no gap", () => {
    expect(requiredFieldGaps([[3], [1]], asked, req)).toEqual([]);
  });

  it("allow: the field is on both choices of an A/B slot → no gap", () => {
    expect(requiredFieldGaps([[3], [1, 2]], asked, req)).toEqual([]);
  });

  it("allow: the same partner listed twice in required (and a repeated path) → one result per path", () => {
    const dup = [
      { offer_id: 7, paths: ["lead.zip", "lead.phone", "lead.phone"] },
      { offer_id: 7, paths: ["lead.phone", "lead.email"] },
    ];
    expect(requiredFieldGaps([[1]], asked, dup)).toEqual([{ offer_id: 7, path: "lead.phone", severity: "error" }]);
  });

  it("refuse: the field is on no slot → error", () => {
    expect(requiredFieldGaps([[3]], asked, req)).toEqual([{ offer_id: 7, path: "lead.zip", severity: "error" }]);
  });

  it("refuse: the field is on one of two choices → warning", () => {
    expect(requiredFieldGaps([[1, 3]], asked, req)).toEqual([{ offer_id: 7, path: "lead.zip", severity: "warning" }]);
  });

  it("refuse: a slot with zero choices does not count as always asked", () => {
    expect(requiredFieldGaps([[]], asked, req)).toEqual([{ offer_id: 7, path: "lead.zip", severity: "error" }]);
    expect(requiredFieldGaps([[], [1, 3]], asked, req)).toEqual([{ offer_id: 7, path: "lead.zip", severity: "warning" }]);
  });

  it("refuse: a key for another partner does not count; output keeps required order then path order", () => {
    const two = [
      { offer_id: 9, paths: ["lead.zip", "lead.name"] },
      { offer_id: 7, paths: ["lead.email", "lead.zip"] },
    ];
    expect(requiredFieldGaps([[1], [3]], asked, two)).toEqual([
      { offer_id: 9, path: "lead.zip", severity: "error" },
      { offer_id: 9, path: "lead.name", severity: "error" },
      { offer_id: 7, path: "lead.email", severity: "error" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// §8.5 layout containers — the rebuild's mappable-question universe is the
// canonical flattened projection: an edge bound to a question NESTED inside a
// container survives; a container's own question_id is NOT mappable.
// ---------------------------------------------------------------------------

describe("rebuildDerivedIndexes — §8.5 nested content", () => {
  const offerSchemas = new Map([[1, offerSchema()]]);
  const NESTED_CONTENT: LeadgenSectionContent = {
    components: [
      {
        type: "CardPanel",
        question_id: "panel",
        children: [
          {
            type: "Stack",
            question_id: "stk",
            children: [
              {
                type: "TwoButtonYesNo",
                question_id: "q1",
                question_key: "insured_q",
                internal_field: "currently_insured",
                answer_type: "boolean",
              },
            ],
          },
        ],
      },
    ],
  } as LeadgenSectionContent;

  it("keeps an edge bound to a question nested inside containers (flat-equivalent rebuild)", () => {
    const nested = rebuildDerivedIndexes({ content: NESTED_CONTENT, answerMaps: [edge()], offerSchemas });
    const flat = rebuildDerivedIndexes({ content: CONTENT, answerMaps: [edge()], offerSchemas });
    expect(nested.answerMaps).toHaveLength(1);
    expect(nested.answerMaps[0]?.mapping_completeness).toBe("complete");
    expect(nested).toEqual(flat);
  });

  it("a container's own question_id is NOT a mappable question (edge dropped)", () => {
    const result = rebuildDerivedIndexes({
      content: NESTED_CONTENT,
      answerMaps: [edge({ question_id: "panel" })],
      offerSchemas,
    });
    expect(result.answerMaps).toHaveLength(0);
  });
});
