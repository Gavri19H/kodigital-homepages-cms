import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeAnswers } from "../src/leadgen/answers";
import {
  buildPayload,
  FREE_TEXT_PRESET_RES,
  FREE_TEXT_RUNTIME_INPUT_HARD_CAP,
  validatePayloadSchema,
  type LeadgenPayloadNode,
  type LeadgenPayloadSchema,
} from "../src/leadgen/payload";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { validateValue } from "../src/public/leadgen/runtime/validation";

const preset = "letters_hyphen_apostrophe";
const widened = { free_text_pattern: preset, free_text_max_length: 64 } as const;
// W0 section 21, AmONE schema 225 (v40), answer-map rows 655 and 656.
const namePart: LeadgenComponentNode = { type: "NameFieldsGroup", question_id: "q_mrun7kvo_e12b" };
const surname: LeadgenPayloadNode = { path: "Lname", name: "Lname", type: "string", required: false, source: "answer" };
const bindings = { Fname: [{ internal_field: "first" }], Lname: [{ internal_field: "last" }] };
const nameOnPage = toPublicComponent({ ...namePart, required: true, props: { pattern_preset: preset, maxLength: 64 } });

function surnameSchema(constraints: Partial<LeadgenPayloadNode>): LeadgenPayloadSchema {
  return { version: 40, root: { type: "object", children: [{ ...surname, ...constraints }] } };
}

function buildSurname(value: string, constraints: Partial<LeadgenPayloadNode> = widened) {
  return buildPayload(surnameSchema(constraints), {
    answers: { last: value },
    answer_bindings: { Lname: [{ internal_field: "last", fallback: "unavailable" }] },
  });
}

it("accepts the widened preset at schema save and lists it for an unknown preset", () => {
  const schema = surnameSchema(widened);
  expect(validatePayloadSchema(schema)).toMatchObject({ ok: true, errors: [] });
  const invalid = { ...schema, root: { ...schema.root, children: [{ ...surname, free_text_pattern: "unknown" }] } };
  expect(validatePayloadSchema(invalid).errors).toEqual([{
    code: "free_text_constraint_invalid",
    path: "Lname",
    message: "Pattern must be one of: none, letters, letters_hyphen_apostrophe, digits, custom. Pick one from the Pattern dropdown.",
  }]);
});

it("projects the server preset's exact regex source onto the Name part", () => {
  expect(nameOnPage.client_validation?.pattern).toBe(FREE_TEXT_PRESET_RES[preset].source);
});

it.each(["Mary-Jane", "O'Brien-Smith", "O’Neil", "Anne Marie", "Anne-Marie O'Neil"])(
  "accepts %j on the page and sends it verbatim to the offer", value => {
    expect(validateValue(nameOnPage, value, true)).toEqual([]);
    expect(buildSurname(value)).toEqual({ Lname: value });
  },
);

it.each(["R2D2", "<b>", "--", "''", "Anne--Marie", "O’’Neil", "Anne-'Marie", "O’'Neil"])(
  "rejects %j on the page and sends the offer fallback", value => {
    expect.soft(validateValue(nameOnPage, value, true)).toMatchObject([{ code: "pattern" }]);
    expect(buildSurname(value)).toEqual({ Lname: "unavailable" });
  },
);

it("checks the sanitized value and applies both the configured and default length limits", () => {
  expect(buildSurname(" \u0000\t ")).toEqual({ Lname: "unavailable" });
  expect(buildSurname("  " + "a".repeat(64) + "\u0000 ")).toEqual({ Lname: "a".repeat(64) });
  expect(buildSurname("a".repeat(65))).toEqual({ Lname: "unavailable" });
  expect(buildSurname("a".repeat(FREE_TEXT_RUNTIME_INPUT_HARD_CAP + 1), { free_text_pattern: preset }))
    .toEqual({ Lname: "unavailable" });
});

it.each([
  [{ free_text_pattern: "letters" }, " Anne Marie ", "Anne Marie"],
  [{ free_text_pattern: "letters" }, "O'Brien-Smith", "unavailable"],
  [{ free_text_pattern: "digits" }, " 0012 ", "0012"],
  [{ free_text_pattern: "digits" }, "R2D2", "unavailable"],
  [{ free_text_pattern: "custom", free_text_pattern_custom: "^[A-Z]{2}[0-9]{4}$" }, " AB1234 ", "AB1234"],
  [{ free_text_pattern: "custom", free_text_pattern_custom: "^[A-Z]{2}[0-9]{4}$" }, "O’Neil", "unavailable"],
  [{ free_text_pattern: "none" }, " --\u0000 ", "--"],
  [{}, " --\u0000 ", " --\u0000 "],
] as const)("preserves legacy payload bytes for %j and %j", (constraints, value, expected) => {
  expect(JSON.stringify(buildSurname(value, constraints))).toBe(JSON.stringify({ Lname: expected }));
});

const schemaCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/leadgen_offer_payload_schemas.json", import.meta.url);

it.skipIf(!existsSync(schemaCopy))("preserves the complete serialized W0 AmONE business-loans payload", () => {
  const rows: { id: number; schema_json: string }[] = JSON.parse(readFileSync(schemaCopy, "utf8"));
  const schema: LeadgenPayloadSchema = JSON.parse(rows.find(row => row.id === 225)!.schema_json);
  expect(schema.root.children.filter(node => node.path === "Fname" || node.path === "Lname"))
    .toEqual([{ ...surname, path: "Fname", name: "Fname" }, surname]);
  const { answers } = normalizeAnswers({ components: [namePart] }, { first: " Mary-Jane ", last: "O’Neil" });
  const payload = buildPayload(schema, { answers, answer_bindings: bindings });
  // The snapshot supplies the provider's static values. Field order and the
  // serialized result here are those of the a1019481 builder on the full schema.
  const stored = Object.fromEntries(schema.root.children.map(node => [node.path, node.value]));
  expect(JSON.stringify(payload)).toBe(JSON.stringify({
    service: stored.service, LoanPurpose: stored.LoanPurpose, Industry: "Other", Fname: "Mary-Jane", Lname: "O’Neil",
    PhoneConsentLang: stored.PhoneConsentLang, AFN: stored.AFN, AF: stored.AF, getTYLink: stored.getTYLink,
    EmploymentStatus: stored.EmploymentStatus, LeadIdToken: stored.LeadIdToken, OwnHome: stored.OwnHome,
  }));
});
