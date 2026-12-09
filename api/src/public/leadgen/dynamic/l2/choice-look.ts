import { readVehicleSource } from "../../../../leadgen/vehicles/props";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { isChoiceType, L2_LABEL_TYPES } from "./shared/answer-label";
import { CHOICE_LOOK_KEY, choiceLookCss } from "./shared/choice-look-css";
import type { ChoiceLook } from "./shared/types";

// Only plain answer buttons drop the subtitle; card answers already show it.
export const SUBTITLE_TYPES = ["ButtonAnswerGroup"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(path: string, message: string): DynIssue {
  return { path, code: "invalid_choice_look", message };
}

function readChoiceLook(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): ChoiceLook | undefined {
  if (!isRecord(raw)) {
    issues.push(invalid("", "Choose the answer layout settings or clear them."));
    return undefined;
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
      return {
        ...(look.label && { "data-l2-label": look.label }),
        ...(look.phone_cols && { "data-l2-phone-cols": String(look.phone_cols) }),
        ...(look.subtitles && { "data-l2-subtitles": "" }),
        ...(look.car_look && { "data-l2-look": look.car_look }),
      };
    },
  },
];

export function usesChoiceLook(node: Record<string, unknown>): boolean {
  const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : undefined;
  return !!dyn && Object.hasOwn(dyn, CHOICE_LOOK_KEY) && (L2_LABEL_TYPES as readonly unknown[]).includes(node.type) &&
    readChoiceLook(dyn[CHOICE_LOOK_KEY], node, []) !== undefined;
}

export { choiceLookCss };
