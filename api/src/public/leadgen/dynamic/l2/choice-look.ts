import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import { MAP_ROWS } from "../../look/map/index";
import { validateLook } from "../../look/shape";
import { partLookRows, shownField } from "../../look/write-through";
import { escapeHtml } from "../../../../editor/sanitize";
import { readVehicleSource } from "../../../../leadgen/vehicles/props";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { isChoiceType, L2_LABEL_TYPES, L2_VALID_TICK_TYPES, type AnswerMotionSettings } from "./shared/answer-label";
import { ANSWER_MOTION_KEY, CHOICE_LOOK_KEY, choiceLookAttribute, choiceLookCss, type AnswerLook, type ChoiceLook as Layout } from "./shared/choice-look-css";
import { L2_KEYS } from "./shared/types";

// These options are applied by the page stylesheet, independently of the client layout pack.
export type ChoiceLook = Layout & { card_width?: number; card_height?: number; card_colour?: FunnelColour };

// Only plain answer buttons drop the subtitle; card answers already show it.
export const SUBTITLE_TYPES = ["ButtonAnswerGroup"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(path: string, message: string): DynIssue {
  return { path, code: "invalid_choice_look", message };
}

function isLookForPart(type: unknown, value: unknown): value is AnswerLook {
  if (type === "TwoButtonYesNo") {
    return value === "side_by_side" || value === "stacked" || value === "big_cards" || value === "pills";
  }
  return isChoiceType(type) && (value === "list_circles" || value === "picture_right" || value === "pills" ||
    (type === "MultiChoiceCardGroup" && value === "list_ticks"));
}

function readChoiceLook(value: unknown, node: Record<string, unknown>, issues: DynIssue[]): ChoiceLook | undefined {
  if (!isRecord(value)) {
    issues.push(invalid("", "Choose the answer layout settings or clear them."));
    return undefined;
  }
  // A mapped save moves only the look leaf. Keep any explicit value, even an invalid one.
  let raw = value;
  if (isRecord(node.look)) {
    for (const row of partLookRows(node, MAP_ROWS)) {
      if (row.binding.kind !== "widget" || row.binding.path !== "" || !Object.hasOwn(node.look, row.role)) continue;
      const field = shownField(row, node, node.look);
      if (!field || field.path !== "props.dyn.choice_look.look" || Object.hasOwn(raw, "look")) continue;
      if (validateLook({ [row.role]: field.look }, "part").length || !isLookForPart(node.type, field.stored)) continue;
      raw = { ...raw, look: field.stored };
      break;
    }
  }
  const look: ChoiceLook = {};
  const { label, phone_cols, subtitles, car_look } = raw;
  if (label === "hidden") look.label = label;
  else if (label !== undefined) issues.push(invalid("label", "Show the question label or hide it."));
  // Every answer part can hide its label; columns and subtitles are choice-only.
  const choice = isChoiceType(node.type);
  if (choice && (phone_cols === 1 || phone_cols === 2)) look.phone_cols = phone_cols;
  else if (phone_cols !== undefined) issues.push(invalid("phone_cols", choice
    ? "Choose 1 or 2 columns on phones, or the theme default."
    : "Columns on phones can be picked for answer choices only."));
  if (subtitles === true && (SUBTITLE_TYPES as readonly unknown[]).includes(node.type)) look.subtitles = true;
  else if (subtitles !== undefined) issues.push(invalid("subtitles", "Subtitles can be turned on for answer buttons only."));
  if (car_look !== undefined) {
    if (typeof node.type !== "string" || readVehicleSource(node.type, node.props) === null) {
      issues.push(invalid("car_look", "The car look is for car-database questions only."));
    } else if (car_look === "logo_tiles" || car_look === "buttons" || car_look === "dropdown" || car_look === "list_circles") {
      look.car_look = car_look;
    } else {
      issues.push(invalid("car_look", "Choose Logo tiles, Buttons, Dropdown or List with circles."));
    }
  }
  if (raw.look !== undefined) {
    if (typeof node.type === "string" && readVehicleSource(node.type, node.props) !== null) {
      issues.push(invalid("look", "Car-database questions use the car look."));
    } else if (isLookForPart(node.type, raw.look)) {
      look.look = raw.look;
    } else {
      issues.push(invalid("look", "Pick a look from the pictures for this part."));
    }
  }
  if (raw.order !== undefined) {
    const dyn = isRecord(node.props) ? node.props.dyn : undefined;
    if (node.type !== "TwoButtonYesNo") {
      issues.push(invalid("order", "Answer order here is for Yes / No buttons only."));
    } else if (isRecord(dyn) && Object.hasOwn(dyn, L2_KEYS.tickBox)) {
      issues.push(invalid("order", "A tick box has no answer buttons to reorder."));
    } else if (raw.order === "no_first" || raw.order === "yes_first") {
      look.order = raw.order;
    } else {
      issues.push(invalid("order", "Choose No first or Yes first."));
    }
  }
  const card = choice && typeof node.type === "string" && readVehicleSource(node.type, node.props) === null;
  // Outer answer boxes are common to photo grids, lists, vehicle cards and binary buttons.
  const buttons = choice || (node.type === "TwoButtonYesNo" && !hasTickBox(node));
  for (const key of ["card_width", "card_height"] as const) {
    const px = raw[key];
    if (px === undefined) continue;
    if (buttons && typeof px === "number" && Number.isInteger(px) && px >= 8 && px <= 640) look[key] = px;
    else issues.push(invalid(key, "Enter a whole answer card size from 8 to 640 pixels."));
  }
  if (raw.card_colour !== undefined) {
    if (buttons && isFunnelColour(raw.card_colour)) look.card_colour = raw.card_colour;
    else issues.push(invalid("card_colour", "Choose an answer card colour or clear it."));
  }
  if (raw.no_border !== undefined) {
    if (card && raw.no_border === true) look.no_border = true;
    else issues.push(invalid("no_border", "Choose None for the card border or clear it."));
  }
  if (raw.shadow !== undefined) {
    if (card && (raw.shadow === "none" || raw.shadow === "soft")) look.shadow = raw.shadow;
    else issues.push(invalid("shadow", "Choose None or Soft for the card shadow."));
  }
  for (const key of ["min_height", "picture_width", "picture_height"] as const) {
    const px = raw[key];
    if (px === undefined) continue;
    const min = key === "min_height" ? 24 : 8;
    if (card && typeof px === "number" && Number.isInteger(px) && px >= min && px <= 320) look[key] = px;
    else issues.push(invalid(key, `Enter a whole size from ${min} to 320 pixels.`));
  }
  if (raw.corner_radius !== undefined) {
    const px = raw.corner_radius;
    if (card && typeof px === "number" && Number.isInteger(px) && px >= 0 && px <= 48) look.corner_radius = px;
    else issues.push(invalid("corner_radius", "Enter a corner radius from 0 to 48 pixels."));
  }
  if (raw.circle_size !== undefined) {
    const px = raw.circle_size;
    if (card && typeof px === "number" && Number.isInteger(px) && px >= 12 && px <= 48) look.circle_size = px;
    else issues.push(invalid("circle_size", "Enter a circle size from 12 to 48 pixels."));
  }
  if (raw.circle_side !== undefined) {
    if ((look.look ?? look.car_look) !== "list_circles") {
      issues.push(invalid("circle_side", "Circle side is for List with circles only."));
    } else if (raw.circle_side === "right") {
      look.circle_side = raw.circle_side;
    } else {
      issues.push(invalid("circle_side", "Choose Right, or clear the setting for Left."));
    }
  }
  if (raw.dropdown_look !== undefined) {
    if (node.type !== "DropdownQuestion" && node.type !== "SearchableDropdownQuestion") {
      issues.push(invalid("dropdown_look", "The scroll wheel is for dropdown questions only."));
    } else if (readVehicleSource(node.type, node.props) !== null) {
      issues.push(invalid("dropdown_look", "Car-database questions use the car look."));
    } else if (raw.dropdown_look === "scroll_wheel") {
      look.dropdown_look = raw.dropdown_look;
    } else {
      issues.push(invalid("dropdown_look", "Choose Scroll wheel or clear the dropdown look."));
    }
  }
  if (!Object.keys(look).length) {
    if (!issues.length) issues.push(invalid("", "Choose at least one answer layout setting or clear them."));
    return undefined;
  }
  return look;
}

export const groups: DynOptionGroupDef[] = [
  {
    lane: "l2",
    key: CHOICE_LOOK_KEY,
    forTypes: L2_LABEL_TYPES,
    packs: ["l2-choice"],
    validate(value, node) {
      const issues: DynIssue[] = [];
      readChoiceLook(value, node, issues);
      return issues;
    },
    project: (value, node) => readChoiceLook(value, node, []),
    // The same attributes select the layout rules in a script-free preview.
    serverAttrs(value, node): Record<string, string> {
      const look = readChoiceLook(value, node, []);
      if (!look) return {};
      const layout = choiceLookAttribute(look);
      return {
        ...(look.label && { "data-l2-label": look.label }),
        ...(look.phone_cols && { "data-l2-phone-cols": String(look.phone_cols) }),
        ...(look.subtitles && { "data-l2-subtitles": "" }),
        ...(layout && { "data-l2-look": layout }),
        ...(look.order === "no_first" && { "data-l2-order": look.order }),
        ...(look.dropdown_look && { "data-l2-wheel": "" }),
        ...(look.circle_size && look.look === "list_circles" && { style: `--lg-circle-size:${look.circle_size}px` }),
        ...(look.circle_side && { "data-l2-circle": look.circle_side }),
      };
    },
    // The Studio canvas and preview pane run no client script, so draw each
    // answer's subtitle line where client/choice-look.ts appends it.
    previewMarkup(value, node, html) {
      const look = readChoiceLook(value, node, []);
      if (!look?.subtitles || !Array.isArray(node.choices)) return html;
      const subtitles = new Map<string, string>();
      for (const choice of node.choices) {
        if (isRecord(choice) && typeof choice.subtitle === "string" && choice.subtitle.trim()) {
          subtitles.set(escapeHtml(String(choice.value)), choice.subtitle);
        }
      }
      return html.replace(/(<button\b[^<>]*\sdata-lg-choice="([^"]*)"[^<>]*>)([\s\S]*?)(<\/button>)/g,
        (button, open: string, choice: string, inner: string, close: string) => {
          const text = subtitles.get(choice);
          // A card layout already draws its own subtitle box.
          if (text === undefined || /class="[^"]*\b(?:lg-tscard-subtitle|lg-card-subtitle|lg-card-desc|lg-l2-sub)\b/.test(inner)) return button;
          return open + inner + `<span class="lg-l2-sub">${escapeHtml(text)}</span>` + close;
        });
    },
  },
];

export function usesChoiceLook(node: Record<string, unknown>): boolean {
  const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
  return !!dyn && Object.hasOwn(dyn, CHOICE_LOOK_KEY) && (L2_LABEL_TYPES as readonly unknown[]).includes(node.type) &&
    readChoiceLook(dyn[CHOICE_LOOK_KEY], node, []) !== undefined;
}

function hasTickBox(node: Record<string, unknown>): boolean {
  const dyn = isRecord(node.props) ? node.props.dyn : undefined;
  return isRecord(dyn) && Object.hasOwn(dyn, L2_KEYS.tickBox);
}

const ANSWER_MOTION_TYPES = [...new Set([
  ...L2_LABEL_TYPES.filter(type => type !== "NumberRangeQuestion"), ...L2_VALID_TICK_TYPES, "QuestionGrid",
  // R6 M07 H1: Contact (part-contact) is a plain Stack: its "When the answer is wrong" shakes any box of the group.
  "Stack",
])];

function acceptsPicked(node: Record<string, unknown>, value: unknown): value is NonNullable<AnswerMotionSettings["picked"]> {
  if (node.type === "TwoButtonYesNo") {
    return !hasTickBox(node) && (value === "none" || value === "pop" || value === "glow");
  }
  if (!isChoiceType(node.type)) return false;
  if (value === "none" || value === "pop" || value === "tick_draws") return true;
  // Car logo tiles use the picture grid renderer but draw the Car motion picker.
  const picture = node.type === "ImageCardAnswerGrid" && readVehicleSource(node.type, node.props) === null;
  return value === (picture ? "zoom_the_photo" : "glow");
}

function readAnswerMotion(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): AnswerMotionSettings | undefined {
  const bad = (path: string, message: string) => issues.push({ path, code: "invalid_answer_motion", message });
  if (!isRecord(raw)) {
    bad("", "Choose the answer motion or clear it.");
    return undefined;
  }
  const motion: AnswerMotionSettings = {};
  const { picked, ticked, lookup_fills_boxes, wrong, list_opens, valid } = raw;
  if (picked !== undefined) {
    if (acceptsPicked(node, picked)) motion.picked = picked;
    else bad("picked", "Choose a picked-answer motion available on this part.");
  }
  if (ticked !== undefined) {
    if (node.type !== "TwoButtonYesNo" || !hasTickBox(node)) bad("ticked", "The ticked motion is for the tick box only.");
    else if (ticked === "none" || ticked === "tick_draws" || ticked === "pop") motion.ticked = ticked;
    else bad("ticked", "Choose None, Tick draws in or Pop.");
  }
  if (lookup_fills_boxes !== undefined) {
    if (node.type !== "AddressAutocompleteQuestion") bad("lookup_fills_boxes", "The box fill motion is for address lookup only.");
    else if (lookup_fills_boxes === "none" || lookup_fills_boxes === "one_by_one" || lookup_fills_boxes === "fade") {
      motion.lookup_fills_boxes = lookup_fills_boxes;
    }
    else bad("lookup_fills_boxes", "Choose None, One by one or Fade.");
  }
  if (wrong !== undefined) {
    if (typeof node.type !== "string" || !ANSWER_MOTION_TYPES.includes(node.type) ||
        (node.type === "TwoButtonYesNo" && !hasTickBox(node))) {
      bad("wrong", "This part has no wrong-answer motion.");
    } else if (wrong === "none" || wrong === "shake") motion.wrong = wrong;
    else bad("wrong", "Choose None or Shake.");
  }
  if (list_opens !== undefined) {
    if (node.type !== "DropdownQuestion" && node.type !== "SearchableDropdownQuestion") {
      bad("list_opens", "List opening motion is for dropdown questions only.");
    } else if (list_opens === "none" || list_opens === "slide_down" || list_opens === "fade") motion.list_opens = list_opens;
    else bad("list_opens", "Choose None, Slide down or Fade.");
  }
  if (valid !== undefined) {
    if (typeof node.type !== "string" || !L2_VALID_TICK_TYPES.includes(node.type)) {
      bad("valid", "The valid tick is for email, phone, name, ZIP, amount and free text only.");
    } else if (valid === "none" || valid === "tick_appears") motion.valid = valid;
    else bad("valid", "Choose None or Tick appears.");
  }
  for (const key of Object.keys(raw)) {
    if (!["picked", "ticked", "lookup_fills_boxes", "wrong", "list_opens", "valid"].includes(key)) {
      bad(key, "This answer motion setting does not exist.");
    }
  }
  if (!Object.keys(motion).length) {
    if (!issues.length) bad("", "Choose at least one answer motion or clear it.");
    return undefined;
  }
  return motion;
}

groups.push({
  lane: "l2",
  key: ANSWER_MOTION_KEY,
  forTypes: ANSWER_MOTION_TYPES,
  packs: ["l2-choice"],
  valuePacks: value => isRecord(value) && (value.lookup_fills_boxes === "one_by_one" || value.lookup_fills_boxes === "fade")
    ? ["l1-inputs"] : [],
  validate(value, node) {
    const issues: DynIssue[] = [];
    readAnswerMotion(value, node, issues);
    return issues;
  },
  project: (value, node) => readAnswerMotion(value, node, []),
  serverAttrs(value, node): Record<string, string> {
    const motion = readAnswerMotion(value, node, []);
    return {
      ...(motion?.picked && { "data-l2-picked": motion.picked }),
      ...(motion?.ticked && { "data-l2-ticked": motion.ticked }),
      ...(motion?.wrong === "shake" && { "data-l2-wrong": motion.wrong }),
      ...(motion?.list_opens && { "data-l2-list-opens": motion.list_opens }),
      ...(motion?.valid === "tick_appears" && { "data-l2-valid": motion.valid }),
    };
  },
});

export { choiceLookCss };
