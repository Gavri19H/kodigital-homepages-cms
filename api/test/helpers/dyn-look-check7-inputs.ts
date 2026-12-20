import { ADD_PART_TYPES } from "../../src/admin/leadgen/studio/add-part";
import { componentSeedTemplates, studioTypeMeta } from "../../src/admin/leadgen/ui-section-studio";
import type { LeadgenChoice } from "../../src/public/leadgen/components/content-schema";
import { MEDIA_PENDING_REF } from "../../src/public/view-models/media-url";

type Obj = Record<string, unknown>;
const seeds = componentSeedTemplates();
const meta = studioTypeMeta();
const props = (node: Obj): Obj => (node.props ??= {}) as Obj;
const dyn = (node: Obj): Obj => (props(node).dyn ??= {}) as Obj;
const blank = (value: unknown) => typeof value !== "string" || !value.trim();

function seedNode(type: string, key: string): Obj {
  const question_id = `q_check7_${key}`;
  if (type === "QuestionHeadline") return { type, question_id, bind: "section_headline" };
  if (type === "Subheadline") return { type, question_id, bind: "section_subheadline" };

  const node: Obj = { ...structuredClone(seeds[type] ?? {}), type, question_id };
  const req = meta[type]?.required;
  const field = `field_check7_${key}`;
  if (req?.internal_field || type === "AddressAutocompleteQuestion") node.internal_field = field;
  // A standalone name and a contact's name would otherwise share the same two answer keys.
  if (type === "NameFieldsGroup") props(node).fields = [`${field}_first`, `${field}_last`];
  if (req?.choices) {
    if (!Array.isArray(node.choices) || node.choices.length < 2) {
      node.choices = [1, 2].map(i => ({
        label: `Option ${i}`, value: `option_${i}`, analytics_id: `option_${i}`,
        ...(req.choice_icon && { icon: "\u2605" }),
        ...(req.choice_image && { imageMediaId: MEDIA_PENDING_REF, image_alt: `Option ${i}` }),
      }));
    }
  } else if (Array.isArray(node.choices) && !node.choices.length) delete node.choices;
  for (const name of req?.text_props ?? []) {
    if (blank(props(node)[name])) {
      props(node)[name] = name === "html" || name === "panelHtml" ? `Copy for ${type}`
        : name === "logoMediaId" ? MEDIA_PENDING_REF : `New ${type} text`;
    }
  }
  for (const name of req?.numeric_props ?? []) {
    if (typeof props(node)[name] !== "number") props(node)[name] = name === "max" ? 100 : 0;
  }
  if (type === "TextBlock") {
    if (blank(props(node).role)) props(node).role = "heading";
    if (blank(props(node).text)) props(node).text = "New text";
  }
  return node;
}

/** Studio defaults for any addable tile. The caller then applies its group's parts[id] once. */
export function makePart(id: string, serial: number): Obj {
  const tile = ADD_PART_TYPES[id];
  if (!tile || !Object.hasOwn(ADD_PART_TYPES, id)) throw new Error(`Unknown Studio part: ${id}`);
  const node = seedNode(tile.type, String(serial));
  if (tile.childTypes?.length) {
    node.children = tile.childTypes.map((type, index) => seedNode(type, `${serial}_child_${index}`));
  }
  const defaults = tile.defaultProps;
  if (defaults) Object.assign(props(node), structuredClone(defaults));
  return node;
}

function keepDefaults(): void {}
function showMarks(node: Obj): void {
  props(node).selected_marker = "mark";
}

export const parts: Readonly<Record<string, (node: Obj) => void>> = {
  "part-button": node => { props(node).label = "Continue"; },
  "part-choice": node => {
    const labels: Record<string, string> = {};
    for (const [index, choice] of (node.choices as LeadgenChoice[]).entries()) {
      choice.label = `${index + 1} m`;
      labels[String(choice.value)] = `${(index + 1) * 100} cm`;
    }
    dyn(node).choice_units = { pair: "custom", start: "a", custom: { a: "m", b: "cm" }, labels };
  },
  "part-picture-answers": showMarks,
  "part-multi-select": node => {
    showMarks(node);
    // Right-hand media follows the card title in both the server preview and the client.
    dyn(node).answer_media = {
      place: "right", size: "m",
      items: Object.fromEntries((node.choices as LeadgenChoice[]).map(({ value, label }, index) =>
        [String(value), { kind: "picture", media: `check7/option-${index}.webp`, alt: label }])),
    };
  },
  "part-yes-no": showMarks,
  "part-dropdown": keepDefaults,
  "part-number": node => {
    // An explicit second label also draws the switch in the script-free Studio preview.
    dyn(node).units = { pair: "custom", start: "a", custom: { a: "m", b: "cm", factor: 100 }, switch_label_b: "cm" };
  },
  "part-slider": node => { Object.assign(props(node), { step: 1, default: 50 }); },
  "part-date": keepDefaults,
  "part-email": node => { node.required = true; },
  "part-phone": keepDefaults,
  "part-name": keepDefaults,
  "part-address": keepDefaults,
  "part-zip": keepDefaults,
  "part-free-text": keepDefaults,
  "part-amount": keepDefaults,
  "part-car": keepDefaults,
  // Keep the tile's must_tick rule satisfied so it doesn't disable Continue on entry.
  "part-tick-box": node => { props(node).defaultValue = true; },
  "part-question-group": keepDefaults,
  "part-contact": keepDefaults,
};
