import { LEADGEN_ADDRESS_FIELD_KINDS } from "../../components/content-schema";
import type { DynIssue, DynOptionGroupDef } from "../registry";

const typedParts = [
  "DropdownQuestion", "SearchableDropdownQuestion", "NumberInputQuestion", "DateQuestion",
  "EmailInputQuestion", "PhoneInputQuestion", "NameFieldsGroup", "AddressAutocompleteQuestion",
  "ZIPInputQuestion", "FreeTextQuestion", "CurrencyInputQuestion",
] as const;

type BoxLayout = "street_then_city_state" | "one_under_another" | "one_box_only";
type InputLook = { layout_boxes?: BoxLayout };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasSingleAddressBox(node: Record<string, unknown>): boolean {
  // presets.ts:4554 falls back to FOUR boxes for absent or malformed fields.
  const fields = isRecord(node.props) ? node.props.fields : undefined;
  return Array.isArray(fields) && fields.length === 1 && isRecord(fields[0]) &&
    LEADGEN_ADDRESS_FIELD_KINDS.some(kind => kind === fields[0].field);
}

function readInputLook(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): InputLook | undefined {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_input_look", message });
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    invalid("", "Choose settings for this input, or clear them.");
    return undefined;
  }
  for (const key of Object.keys(raw)) {
    if (key !== "layout_boxes") invalid(key, "This setting is unavailable for this input.");
  }
  const layout = raw.layout_boxes;
  if (layout === undefined) return undefined;
  if (node.type !== "AddressAutocompleteQuestion") {
    invalid("layout_boxes", "Layout of the boxes is for Address parts only.");
  } else if (layout !== "street_then_city_state" && layout !== "one_under_another" && layout !== "one_box_only") {
    invalid("layout_boxes", "Choose Street, then city · state · ZIP, One under another, or One box only.");
  } else if (layout === "one_box_only" && !hasSingleAddressBox(node)) {
    invalid("layout_boxes", "One box only needs a single address box. Use Plain text address, or pick another layout.");
  } else {
    return { layout_boxes: layout };
  }
  return undefined;
}

export const inputLook: DynOptionGroupDef = {
  lane: "l1",
  key: "input_look",
  forTypes: typedParts,
  packs: ["l1-inputs"],
  validate(value, node) {
    const issues: DynIssue[] = [];
    readInputLook(value, node, issues);
    return issues;
  },
  project: (value, node) => readInputLook(value, node, []),
  serverAttrs(value, node): Record<string, string> {
    const layout = readInputLook(value, node, [])?.layout_boxes;
    return layout ? { "data-l1-layout-boxes": layout } : {};
  },
};

export const L1_INPUT_GROUPS: DynOptionGroupDef[] = [inputLook];
