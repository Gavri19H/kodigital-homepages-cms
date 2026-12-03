import { describe, expect, it } from "vitest";
import {
  applyVisitorLookup,
  CONSENT_LABEL,
  deliveryProblems,
  describeSeconds,
  defaultDestination,
  isPulledSource,
  latestFlowRun,
  nextRunAt,
  parseDraftEvidence,
  publishChecklist,
  renameMappingSource,
  sameDraft,
  scheduleLine,
  stepFromSearch,
  usablePreview,
} from "../src/admin/conversions/app/flow-draft-helpers";

const ID = "0198f0aa-0000-7000-8000-000000000001";

function lookupDraft() {
  const draft = {
    mapping: { fields: [
      { canonical_field: "source_record_id", source_field: "id", fixed_value: null, required: true, transforms: [] },
      { canonical_field: "click_id", source_field: "sub1", fixed_value: null, required: false, transforms: [] },
      { canonical_field: "personal_data_consent", source_field: null, fixed_value: "true", required: false, transforms: [] },
    ] },
  };
  return applyVisitorLookup(draft, { key_source_field: "sub1", key_kind: "click_id", event_types: ["quiz_completed"], fill: ["fbc"] });
}

describe("Flow wizard: saving only real changes (FIXES #1, #2, #9)", () => {
  it("treats the same settings in another key order as no change", () => {
    expect(sameDraft({ a: 1, b: { c: [1, { d: 2, e: 3 }] } }, { b: { c: [1, { e: 3, d: 2 }] }, a: 1 })).toBe(true);
    expect(sameDraft({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameDraft({ list: [1, 2] }, { list: [2, 1] })).toBe(false);
  });

  it("reads the step to open from the address, 1-based, and ignores anything else", () => {
    expect(stepFromSearch("?step=2", 10)).toBe(1);
    expect(stepFromSearch("?step=10", 10)).toBe(9);
    expect(stepFromSearch("?step=11", 10)).toBeNull();
    expect(stepFromSearch("?step=0", 10)).toBeNull();
    expect(stepFromSearch("?step=2x", 10)).toBeNull();
    expect(stepFromSearch("", 10)).toBeNull();
  });
});

describe("Find our visitor (FIXES #7, #8)", () => {
  it("keeps the lookup on and follows a renamed visitor key column", () => {
    const next = renameMappingSource(lookupDraft(), 1, "subid");
    expect((next.visitor_lookup as Record<string, unknown>).key_source_field).toBe("subid");
    expect((next.mapping as { fields: Array<Record<string, unknown>> }).fields[1]?.source_field).toBe("subid");
  });

  it("leaves the lookup alone when another column is renamed or another entry still uses the key", () => {
    const draft = lookupDraft();
    expect((renameMappingSource(draft, 0, "record").visitor_lookup as Record<string, unknown>).key_source_field).toBe("sub1");
    const shared = { ...draft, mapping: { fields: [...(draft.mapping as { fields: unknown[] }).fields, { canonical_field: "session_id", source_field: "sub1", fixed_value: null, required: false, transforms: [] }] } };
    expect((renameMappingSource(shared, 1, "subid").visitor_lookup as Record<string, unknown>).key_source_field).toBe("sub1");
  });

  it("clearing the column keeps the lookup as it was (the screen asks to choose again)", () => {
    const next = renameMappingSource(lookupDraft(), 1, "");
    expect((next.visitor_lookup as Record<string, unknown>).key_source_field).toBe("sub1");
    expect((next.mapping as { fields: Array<Record<string, unknown>> }).fields[1]?.source_field).toBeNull();
  });

  it("words consent as a legal basis, not a visitor's agreement", () => {
    expect(CONSENT_LABEL).toBe("We have a legal basis to share visitor data with ad platforms (for example, a privacy notice)");
  });
});

describe("Delivery settings", () => {
  it("accepts the defaults of a new destination", () => {
    expect(deliveryProblems(defaultDestination(ID, true))).toEqual([]);
  });

  it("checks every limit from the contract", () => {
    const destination = defaultDestination(ID, false);
    const broken = {
      ...destination,
      delivery_policy: { batch_size: 1001, maximum_attempts: 13, maximum_age_seconds: 59, retry_profile: "x", unknown_outcome_policy: "x", dedupe_mode: "x" },
      event_filter: { qualification_statuses: [], required_fields: ["Bad Name", "Bad Name"] },
    };
    expect(deliveryProblems(broken)).toEqual([
      "Events per send must be a whole number from 1 to 1000.",
      "Tries must be a whole number from 1 to 12.",
      "Oldest event to send must be from 1 minute to 30 days.",
      "Choose how long to keep retrying.",
      "Choose what to do when we can't tell if a send worked.",
      "Choose how repeats are prevented.",
      "Choose at least one kind of event to send.",
      "Required fields can use only lowercase letters, numbers and _ . : -.",
      "A required field is listed twice.",
    ]);
    expect(deliveryProblems({ ...destination, delivery_policy: { ...(destination.delivery_policy as object), batch_size: 2.5 } }))
      .toContain("Events per send must be a whole number from 1 to 1000.");
  });

  it("describes seconds in plain words", () => {
    expect(describeSeconds(604800)).toBe("7 days");
    expect(describeSeconds(3600)).toBe("1 hour");
    expect(describeSeconds(90)).toBe("90 seconds");
    expect(describeSeconds(Number.NaN)).toBe("");
  });
});

describe("Previews kept on the server (FIXES #3)", () => {
  const preview = (kind: string, extra: Record<string, unknown> = {}) => ({ kind, preview_hash: "a".repeat(64), current: true, expired: false, preview_ready: true, expires_at: "2099-01-01T00:00:00.000Z", ...extra });

  it("reads the evidence answer and drops anything malformed", () => {
    const evidence = parseDraftEvidence({ result: { draft_row_version: 4, previews: {
      "source-preview": preview("source-preview"), "rule-preview": { kind: "other" }, "destination-preview": null,
    }, review: { decision: "blocked" } } });
    expect(evidence?.draftRowVersion).toBe(4);
    expect(evidence?.previews["source-preview"]?.kind).toBe("source-preview");
    expect(evidence?.previews["rule-preview"]).toBeNull();
    expect(evidence?.review).toEqual({ decision: "blocked" });
    expect(parseDraftEvidence({ result: { previews: {} } })).toBeNull();
    expect(parseDraftEvidence(null)).toBeNull();
  });

  it("uses only current, unexpired previews", () => {
    expect(usablePreview(preview("source-preview"))).toBe(true);
    expect(usablePreview(preview("source-preview", { current: false }))).toBe(false);
    expect(usablePreview(preview("source-preview", { expired: true }))).toBe(false);
    expect(usablePreview(null)).toBe(false);
  });

  it("builds the step-10 checklist with a plain state for each preview", () => {
    const now = Date.parse("2026-11-29T12:00:00.000Z");
    const items = publishChecklist({
      "source-preview": preview("source-preview"),
      "rule-preview": preview("rule-preview", { expires_at: "2026-11-29T11:59:00.000Z" }),
      "destination-preview": preview("destination-preview", { current: false }),
    }, now);
    expect(items.map((item) => [item.label, item.state])).toEqual([
      ["Pick a sample and preview the source", "done"],
      ["Preview the rules", "expired"],
      ["Preview the destinations", "outdated"],
    ]);
    expect(publishChecklist({ "source-preview": preview("source-preview", { preview_ready: false }) }, now).map((item) => item.state))
      .toEqual(["failed", "missing", "missing"]);
  });
});

describe("Run now and schedule", () => {
  it("knows which sources we fetch on a schedule", () => {
    expect(isPulledSource({ adapter_type: "generic_api" })).toBe(true);
    expect(isPulledSource({ adapter_type: "google_sheets" })).toBe(true);
    expect(isPulledSource({ adapter_type: "webhook" })).toBe(false);
    expect(isPulledSource({ adapter_type: "manual_upload" })).toBe(false);
    expect(isPulledSource(undefined)).toBe(false);
  });

  it("describes the schedule in one plain line", () => {
    expect(scheduleLine({ config: { schedule: { type: "daily", local_time: "06:00", timezone: "UTC" } } })).toBe("Runs every day at 06:00 (UTC).");
    expect(scheduleLine({ config: { schedule: { type: "interval", interval_minutes: 30, timezone: "UTC" } } })).toBe("Runs every 30 minutes (UTC).");
    expect(scheduleLine({})).toBe("Runs on the source's schedule.");
  });

  it("finds the newest run of this Flow and the next run when the service reports one", () => {
    const runs = [
      { flow_id: ID, started_at: "2026-11-28T00:00:00.000Z", status: "completed" },
      { flow_id: ID, started_at: "2026-11-29T00:00:00.000Z", status: "failed" },
      { flow_id: "other", started_at: "2026-11-30T00:00:00.000Z", status: "completed" },
    ];
    expect(latestFlowRun(runs, ID)?.status).toBe("failed");
    expect(latestFlowRun([], ID)).toBeNull();
    expect(nextRunAt(null, { next_run_at: "2026-11-30T06:00:00.000Z" })).toBe("2026-11-30T06:00:00.000Z");
    expect(nextRunAt({}, undefined)).toBeNull();
  });
});
